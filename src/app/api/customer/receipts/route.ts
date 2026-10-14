import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME, verifySessionToken, sessionFromPayload } from "@/lib/pawz-auth";
import { repo, ilikeLiteral } from "@/lib/repo";
import { resolveTenantId } from "@/lib/admin-api";
import { pgQuery } from "@/lib/pg";

// GET /api/customer/receipts
//
// Every receipt that belongs to the signed-in customer, from both places
// money is taken in person:
//   1. The register (POS) — commerce_payments attached to the customer
//      (directly, or via their commerce_sales row), with the sale's
//      receipt number from commerce_receipts.
//   2. Salon CRM checkout — acct_ar_receipts written by the profile
//      checkout flow.
//
// Identity: the session email resolves to crm_customers rows — the same
// salon identity the POS customer attach and CRM checkout write against.
// Real data only: customers with no payments get an honest empty list.

async function sessionUser() {
  const cookieStore = await cookies();
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (payload) return sessionFromPayload(payload);
  return null;
}

export async function GET(req: NextRequest) {
  try {
    const user = await sessionUser();
    if (!user || !user.email) {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    }
    const email = user.email.toLowerCase();
    const tenant = resolveTenantId(req);

    // Scoped at the QUERY (2026-10-14 security fix): tenant + this
    // customer's identity are WHERE predicates on every fetch — none of
    // these tables is listed whole and filtered in memory anymore. The
    // commerce_*/crm_* tables are fully tenant-stamped live, so the
    // tenant predicate is a strict eq; bookings (used only to enrich MY
    // deposits) keep the (active tenant OR unstamped) arm because most
    // live booking rows predate tenant stamping.
    const inList = (ids: string[]) => ids.map((id) => encodeURIComponent(String(id))).join(",");
    const crmCustomers = (await repo
      .listWhere("crm_customers", `tenant_id=eq.${tenant}&email=ilike.${ilikeLiteral(email)}`)
      .catch(() => [])) as any[];
    const myIds = new Set(
      crmCustomers
        .filter((c) => (c.email || "").toLowerCase() === email)
        .map((c) => c.id),
    );
    if (myIds.size === 0) return NextResponse.json({ receipts: [], deposits: [] });
    const myIdList = inList([...myIds]);

    const sales = (await repo
      .listWhere("commerce_sales", `tenant_id=eq.${tenant}&customer_id=in.(${myIdList})`)
      .catch(() => [])) as any[];
    const mySaleIds = sales.map((s) => String(s.id)).filter(Boolean);
    const salePart = mySaleIds.length ? `,sale_id.in.(${inList(mySaleIds)})` : "";

    const [payments, receiptRows, arReceipts, methods] = await Promise.all([
      repo
        .listWhere(
          "commerce_payments",
          `tenant_id=eq.${tenant}&or=(customer_id.in.(${myIdList})${salePart})`,
        )
        .catch(() => []),
      mySaleIds.length
        ? repo
            .listWhere("commerce_receipts", `tenant_id=eq.${tenant}&sale_id=in.(${inList(mySaleIds)})`)
            .catch(() => [])
        : Promise.resolve([]),
      repo
        .listWhere("acct_ar_receipts", `tenant_id=eq.${tenant}&customer_id=in.(${myIdList})`)
        .catch(() => []),
      repo.listWhere("commerce_payment_methods", `tenant_id=eq.${tenant}`).catch(() => []),
    ]) as any[][];

    const depositRows = await pgQuery<any>(
      `SELECT id::text AS id, deposit_number, amount::text AS amount, status, deposit_type,
              created_at::text AS created_at, notes, customer_id::text AS customer_id
         FROM public.commerce_deposits
        WHERE customer_id = ANY($1::uuid[])
        ORDER BY created_at DESC`,
      [[...myIds]],
    ).catch(() => [] as any[]);

    // Only the bookings MY deposits reference — fetched by id predicate.
    const depositBookingIds = [
      ...new Set(
        (depositRows as any[])
          .map((d) => {
            try {
              const n = d.notes ? JSON.parse(d.notes) : null;
              return n?.bookingId ? String(n.bookingId) : null;
            } catch {
              return null;
            }
          })
          .filter(Boolean) as string[],
      ),
    ];
    const bookingRows = depositBookingIds.length
      ? ((await repo
          .listWhere(
            "bookings",
            `id=in.(${inList(depositBookingIds)})&or=(tenant_id.eq.${tenant},tenant_id.is.null)`,
          )
          .catch(() => [])) as any[])
      : [];

    const saleById = new Map(sales.map((s) => [s.id, s]));
    const methodById = new Map(methods.map((m) => [m.id, m]));
    const receiptBySale = new Map<string, any>();
    for (const r of receiptRows) {
      if (r.sale_id && r.receipt_type === "sale" && !receiptBySale.has(r.sale_id)) {
        receiptBySale.set(r.sale_id, r);
      }
    }

    const receipts: any[] = [];

    // 1. Register (POS) payments — mine directly, or via my sale.
    for (const p of payments) {
      const sale = p.sale_id ? saleById.get(p.sale_id) : null;
      const mine = (p.customer_id && myIds.has(p.customer_id)) || (sale && sale.customer_id && myIds.has(sale.customer_id));
      if (!mine) continue;
      const receipt = p.sale_id ? receiptBySale.get(p.sale_id) : null;
      const method = p.payment_method_id ? methodById.get(p.payment_method_id) : null;
      receipts.push({
        id: `pos-${p.id}`,
        kind: "pos",
        receiptNumber: receipt?.receipt_number || p.payment_number,
        date: p.created_at || sale?.sale_at || null,
        amount: Number(p.amount) || 0,
        tipAmount: Number(p.tip_amount) || 0,
        methodLabel: method?.name || "In-store payment",
        status: p.status,
        saleNumber: sale?.sale_number || null,
        saleTotal: sale ? Number(sale.total) || 0 : null,
      });
    }

    // 2. Salon CRM checkout receipts.
    for (const r of arReceipts) {
      if (!r.customer_id || !myIds.has(r.customer_id)) continue;
      receipts.push({
        id: `crm-${r.id}`,
        kind: "salon",
        receiptNumber: r.receipt_number,
        date: r.receipt_date,
        amount: Number(r.amount) || 0,
        tipAmount: 0,
        methodLabel: r.payment_method ? String(r.payment_method).replace(/_/g, " ") : "Salon checkout",
        status: r.status,
        saleNumber: null,
        saleTotal: null,
        reference: r.reference || null,
      });
    }

    receipts.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

    // 3. Deposits held in my name — a held deposit is the customer's
    // money sitting with the salon; its owner must be able to SEE it
    // (amount, what it's held for, its state). Service/dog ride in the
    // deposit's notes JSON; the appointment date joins via the booking.
    const bookingById = new Map((bookingRows as any[]).map((b) => [String(b.id), b]));
    const deposits = (depositRows as any[])
      .filter((d) => d.customer_id && myIds.has(d.customer_id))
      .map((d) => {
        let notes: any = null;
        try { notes = d.notes ? JSON.parse(d.notes) : null; } catch { notes = null; }
        const booking = notes?.bookingId ? bookingById.get(String(notes.bookingId)) : null;
        return {
          id: d.id,
          depositNumber: d.deposit_number || null,
          amount: Number(d.amount) || 0,
          status: d.status,
          type: d.deposit_type,
          collectedAt: d.created_at || null,
          service: notes?.service || booking?.service || null,
          dogName: notes?.dogName || booking?.dogName || null,
          appointmentDate: booking?.date || null,
          appointmentTime: booking?.time || null,
        };
      })
      .sort((a, b) => String(b.collectedAt || "").localeCompare(String(a.collectedAt || "")));

    return NextResponse.json({ receipts, deposits });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load receipts." }, { status: 500 });
  }
}
