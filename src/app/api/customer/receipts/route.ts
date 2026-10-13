import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME, verifySessionToken, sessionFromPayload } from "@/lib/pawz-auth";
import { repo } from "@/lib/repo";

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

export async function GET() {
  try {
    const user = await sessionUser();
    if (!user || !user.email) {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    }
    const email = user.email.toLowerCase();

    const crmCustomers = (await repo.list("crm_customers").catch(() => [])) as any[];
    const myIds = new Set(
      crmCustomers
        .filter((c) => (c.email || "").toLowerCase() === email)
        .map((c) => c.id),
    );
    if (myIds.size === 0) return NextResponse.json({ receipts: [] });

    const [payments, sales, receiptRows, arReceipts, methods] = await Promise.all([
      repo.list("commerce_payments").catch(() => []),
      repo.list("commerce_sales").catch(() => []),
      repo.list("commerce_receipts").catch(() => []),
      repo.list("acct_ar_receipts").catch(() => []),
      repo.list("commerce_payment_methods").catch(() => []),
    ]) as any[][];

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
    return NextResponse.json({ receipts });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load receipts." }, { status: 500 });
  }
}
