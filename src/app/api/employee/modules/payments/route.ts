import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import {
  levelAtLeast,
  resolveEmployeeModule,
} from "@/lib/employee/module-gate";
import { getPg } from "@/lib/pg";
import { clientQuery, postBalancedJournalEntry } from "@/lib/accounting/journal";
import { acctStatusToLegacy } from "@/lib/accounting/invoice-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/employee/modules/payments — §7.3 Payments, the EMPLOYEE scoped
// surface's payment ledger (Sunny, 2026-10-14: employees get scoped
// surfaces in their own portal — they never enter the admin doors, so this
// route never calls an admin route; it applies the platform gate's
// semantics on the employee side via src/lib/employee/module-gate.ts).
//
// WHO IT IS FOR: reception / accounts staff holding the 'payments'
// assignment, answering the desk's everyday questions — what came in,
// when, how, from whom, against what. The ledger is commerce_payments,
// the same rows the admin faces read.
//
// GATE: identity = a crm_staff row in the resolved tenant; entitlement =
// a 'payments' grant at read or above ('owner' staff = full, as in
// requireModuleApi). No staff row or no grant → 403 and NO ledger data.
//
// WRITE LEG (BL-12): POST is the desk's take-payment act — record a
// payment against an open invoice from this surface, gated at write or
// above. It runs the SAME B.3 record-payment spine the Invoices surface
// runs (lock the invoice, validate against the canonical balance, update
// acct_ar_invoices, write the commerce_payments ledger row, post the
// journal entry), statement for statement, with the 'payments' gate and
// the resolved tenant — the payments desk and the invoices desk settle
// an invoice identically, so the two doors can never disagree about
// the same invoice. Payments are still never free-standing rows: every
// take-payment names the invoice it settles. The GET additionally
// carries the open-invoice picker (id, number, balance due) for callers
// at write or above, so the form selects a real invoice and its real
// balance instead of accepting a typed reference.
//
// FIELD SET (employee-appropriate): payment number, when, customer name,
// method label, amount, status, and the reference it settled (the
// invoice it paid, resolved to its number). Deliberately NOT carried:
// processor transaction ids, authorization codes, sale internals, and
// every audit internal — processor refs are the admin's substance.
//
// TENANT SCOPING: the resolved tenant is a WHERE predicate in every
// statement — the ledger is never listed whole and filtered in memory.
// Status vocabulary is the live CHECK (commerce_payments_status_allowed).
// ============================================================================

const MODULE_CODE = "payments";

// ILIKE pattern for a literal substring search — user input never becomes
// pattern syntax.
const ilikeLiteral = (s: string) => `%${s.replace(/[%_\\]/g, "\\$&")}%`;

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Payments area is not assigned to you. Management sets the areas in each person's role.",
      granted: false,
    },
    { status: 403 },
  );

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const q = (searchParams.get("q") || "").trim();
  const status = (searchParams.get("status") || "").trim();

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      const params: unknown[] = [tenant];
      let where = "p.tenant_id = $1";
      if (status) {
        params.push(status);
        where += ` AND p.status = $${params.length}`;
      }
      if (q) {
        params.push(ilikeLiteral(q));
        const p = `$${params.length}`;
        where += ` AND (p.payment_number ILIKE ${p}
                    OR EXISTS (SELECT 1 FROM public.crm_customers c
                                WHERE c.id = p.customer_id AND c.tenant_id = p.tenant_id
                                  AND (c.first_name ILIKE ${p} OR c.last_name ILIKE ${p} OR c.email ILIKE ${p}))
                    OR EXISTS (SELECT 1 FROM public.acct_ar_invoices i
                                WHERE i.tenant_id = p.tenant_id AND i.id::text = p.external_reference
                                  AND i.invoice_number ILIKE ${p}))`;
      }

      const summary = await client.query(
        `SELECT COUNT(*)::int AS total_rows,
                COALESCE(SUM(p.amount) FILTER (WHERE p.status IN ('succeeded','captured')), 0)::float8 AS received_total,
                COUNT(*) FILTER (WHERE p.status IN ('succeeded','captured'))::int AS received_count,
                COUNT(*) FILTER (WHERE p.status = 'pending')::int AS pending_count,
                COUNT(*) FILTER (WHERE p.status = 'refunded')::int AS refunded_count
           FROM public.commerce_payments p
          WHERE p.tenant_id = $1`,
        [tenant],
      );

      const r = await client.query(
        `SELECT p.id::text AS id, p.payment_number, p.amount::float8 AS amount,
                p.status, p.created_at,
                m.name AS method_name, m.method_type AS method_type,
                NULLIF(trim(COALESCE(c.first_name,'') || ' ' || COALESCE(c.last_name,'')), '') AS customer_name,
                c.email AS customer_email,
                (SELECT i.invoice_number FROM public.acct_ar_invoices i
                  WHERE i.tenant_id = p.tenant_id AND i.id::text = p.external_reference) AS invoice_number
           FROM public.commerce_payments p
           LEFT JOIN public.commerce_payment_methods m
             ON m.id = p.payment_method_id AND m.tenant_id = p.tenant_id
           LEFT JOIN public.crm_customers c
             ON c.id = p.customer_id AND c.tenant_id = p.tenant_id
          WHERE ${where}
          ORDER BY p.created_at DESC
          LIMIT 200`,
        params,
      );

      // The take-payment form's picker: open invoices with a balance
      // still due (the canonical balance: total − paid − credited −
      // deposits), carried only for callers who may take a payment.
      let openInvoices: unknown[] = [];
      if (levelAtLeast(gate.level, "write")) {
        const oi = await client.query(
          `SELECT i.id::text AS id, i.invoice_number,
                  i.total::float8 AS total,
                  (i.total - i.amount_paid - i.amount_credited - i.deposit_paid)::float8 AS balance_due,
                  i.status::text AS status
             FROM public.acct_ar_invoices i
            WHERE i.tenant_id = $1
              AND i.status IN ('posted','partially_paid','approved')
              AND (i.total - i.amount_paid - i.amount_credited - i.deposit_paid) > 0.005
            ORDER BY i.created_at DESC
            LIMIT 200`,
          [tenant],
        );
        openInvoices = oi.rows;
      }

      return NextResponse.json({
        payments: r.rows,
        total: r.rows.length,
        summary: summary.rows[0],
        accessLevel: gate.level,
        openInvoices,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/payments GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load payments" }, { status: 500 });
  }
}

// ============================================================================
// POST /api/employee/modules/payments — TAKE PAYMENT (§7.3 write leg,
// BL-12). { invoice_id, amount, method, reference? }
//
// The B.3 record-payment spine, statement for statement with the
// Invoices surface's POST /api/employee/modules/invoices/[id]/payments
// (which itself mirrors the admin B.3 route): lock the invoice row in
// the resolved tenant, re-derive the canonical balance, validate,
// update acct_ar_invoices, write the commerce_payments ledger row in
// the platform writer's shape (PAY-<invoice>-<n>), then post the
// journal entry (Dr 1000 cash/check or 1010 / Cr 1200 AR) best-effort
// after commit. The only deviations are the door's own: the gate is
// the 'payments' module at write or above, and the invoice arrives in
// the body (this surface's form picked it from the GET's open-invoice
// list) instead of the path.
// ============================================================================

function money(n: number): string {
  return (Math.round(n * 100) / 100).toFixed(2);
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const id = String(body.invoice_id || "");
  if (!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(id)) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }
  const userId = await employeeUserId(
    typeof body.user_id === "string" ? body.user_id : new URL(req.url).searchParams.get("user_id"),
  );
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }

  const amount = Math.round((parseFloat(String(body.amount ?? 0)) || 0) * 100) / 100;
  const method = String(body.method || "cash").trim().toLowerCase();
  const reference = String(body.reference || "").trim() || null;

  if (!(amount > 0)) {
    return NextResponse.json({ error: "Payment amount must be greater than $0." }, { status: 400 });
  }
  if (!["cash", "card", "check", "venmo", "other"].includes(method)) {
    return NextResponse.json(
      { error: "Method must be one of: cash, card, check, venmo, other." },
      { status: 400 },
    );
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "write")) return notAssigned();

      await client.query("BEGIN");
      try {
        // 1 — lock + re-read (tenant-predicated, AR email alongside).
        const locked = await client.query(
          `SELECT i.id::text AS id, i.invoice_number AS number, i.total, i.amount_paid,
                  i.amount_credited, i.deposit_paid, i.paid_at, i.source_customer_id,
                  ac.email AS ar_email
             FROM public.acct_ar_invoices i
             LEFT JOIN public.acct_customers ac ON ac.id = i.customer_id AND ac.tenant_id = i.tenant_id
            WHERE i.id = $1::uuid AND i.tenant_id = $2
            FOR UPDATE OF i`,
          [id, tenant],
        );
        const inv = locked.rows[0];
        if (!inv) {
          await client.query("ROLLBACK").catch(() => {});
          return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
        }

        // 2 — validate against the canonical balance.
        const total = parseFloat(String(inv.total ?? "0")) || 0;
        const depositPaid = parseFloat(String(inv.deposit_paid ?? "0")) || 0;
        const amountPaid = parseFloat(String(inv.amount_paid ?? "0")) || 0;
        const amountCredited = parseFloat(String(inv.amount_credited ?? "0")) || 0;
        const balanceDue = Math.max(0, Math.round((total - amountPaid - amountCredited - depositPaid) * 100) / 100);
        if (amount > balanceDue + 0.005) {
          await client.query("ROLLBACK").catch(() => {});
          return NextResponse.json(
            { error: `Payment of $${money(amount)} exceeds the outstanding balance of $${money(balanceDue)}.` },
            { status: 400 },
          );
        }

        // 3 — the invoice update.
        const newPaid = Math.round((amountPaid + amount) * 100) / 100;
        const settled = newPaid + amountCredited + depositPaid;
        const fullyPaid = settled >= total - 0.005;
        const newStatus = fullyPaid ? "paid" : settled > 0 ? "partially_paid" : "posted";
        const updated = await client.query(
          `UPDATE public.acct_ar_invoices SET
             amount_paid = $2,
             status = $3::public.acct_document_status,
             paid_at = CASE WHEN $3 = 'paid' THEN now() ELSE paid_at END,
             updated_at = now()
           WHERE id = $1::uuid
           RETURNING id::text AS id, invoice_number AS number, total, amount_paid,
                     amount_credited, deposit_paid, status::text AS status, paid_at`,
          [id, money(newPaid), newStatus],
        );
        const invoiceRow = updated.rows[0];

        // 4 — the ledger row: PAY-<invoice id8>-<n> within the tenant.
        const count = await client.query(
          `SELECT count(*)::int AS n FROM public.commerce_payments
            WHERE tenant_id = $1 AND external_reference = $2`,
          [tenant, id],
        );
        const paymentNumber = `PAY-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}-${(count.rows[0]?.n || 0) + 1}`;

        // The crm customer, from the invoice's identity set, then AR email.
        let crmCustomerId: string | null = null;
        if (inv.source_customer_id) {
          const crm = await client.query(
            `SELECT id::text AS id FROM public.crm_customers
              WHERE tenant_id = $1
                AND (id::text = $2 OR source_customer_id::text = $2)
              LIMIT 1`,
            [tenant, String(inv.source_customer_id)],
          );
          crmCustomerId = crm.rows[0]?.id || null;
        }
        if (!crmCustomerId && inv.ar_email) {
          const crm = await client.query(
            `SELECT id::text AS id FROM public.crm_customers
              WHERE tenant_id = $1 AND lower(email) = lower($2) LIMIT 1`,
            [tenant, String(inv.ar_email)],
          );
          crmCustomerId = crm.rows[0]?.id || null;
        }

        // The manual method in the resolved tenant (find-or-create).
        const code = `manual_${method.replace(/[^a-z0-9]+/g, "_")}`.slice(0, 40);
        let methodId: string | null = null;
        const foundMethod = await client.query(
          `SELECT id::text AS id FROM public.commerce_payment_methods
            WHERE tenant_id = $1 AND code = $2 LIMIT 1`,
          [tenant, code],
        );
        methodId = foundMethod.rows[0]?.id || null;
        if (!methodId) {
          const type = method === "cash" ? "cash" : method.includes("check") ? "check" : "other";
          const label = method.charAt(0).toUpperCase() + method.slice(1);
          const createdMethod = await client.query(
            `INSERT INTO public.commerce_payment_methods (tenant_id, code, name, method_type, processor, active)
             VALUES ($1, $2, $3, $4, NULL, true)
             RETURNING id::text AS id`,
            [tenant, code, label, type],
          );
          methodId = createdMethod.rows[0]?.id || null;
        }
        if (!methodId) {
          await client.query("ROLLBACK").catch(() => {});
          return NextResponse.json({ error: "No payment method available" }, { status: 500 });
        }

        await client.query(
          `INSERT INTO public.commerce_payments
             (tenant_id, payment_number, customer_id, payment_method_id, amount, currency, status,
              processor_transaction_id, external_reference)
           VALUES ($1, $2, $3::uuid, $4::uuid, $5, 'USD', 'succeeded', NULLIF($6, ''), NULLIF($7, ''))`,
          [tenant, paymentNumber, crmCustomerId, methodId, amount, reference || "", id],
        );

        await client.query("COMMIT");

        // 5 — GL posting, best-effort after commit (Dr cash/checking,
        // Cr AR), exactly as the Invoices surface posts it.
        let journalEntryId: string | null = null;
        try {
          const pgClient = await getPg();
          try {
            journalEntryId = await postBalancedJournalEntry(clientQuery(pgClient), tenant, {
              source: "invoice_paid",
              sourceId: id,
              reference: paymentNumber,
              memo: `Payment recorded on invoice ${inv.number} — $${money(amount)} via ${method} (payments desk)`,
              lines: [
                { accountCode: method === "cash" || method === "check" ? "1000" : "1010", debit: amount, credit: 0, memo: `Payment (${method})` },
                { accountCode: "1200", debit: 0, credit: amount, memo: "Accounts receivable" },
              ],
            });
          } finally {
            pgClient.release();
          }
        } catch (e) {
          console.error("[employee/modules/payments] GL post failed (non-blocking):", e);
        }

        return NextResponse.json({
          ok: true,
          paymentNumber,
          journalEntryId,
          invoice: {
            dbId: String(invoiceRow.id),
            id: invoiceRow.number,
            total: parseFloat(String(invoiceRow.total ?? "0")) || 0,
            amountPaid: parseFloat(String(invoiceRow.amount_paid ?? "0")) || 0,
            depositPaid: parseFloat(String(invoiceRow.deposit_paid ?? "0")) || 0,
            balanceDue: Math.max(0, Math.round(((parseFloat(String(invoiceRow.total ?? "0")) || 0) - (parseFloat(String(invoiceRow.amount_paid ?? "0")) || 0) - (parseFloat(String(invoiceRow.amount_credited ?? "0")) || 0) - (parseFloat(String(invoiceRow.deposit_paid ?? "0")) || 0)) * 100) / 100),
            status: acctStatusToLegacy(invoiceRow.status || "posted"),
            paidAt: invoiceRow.paid_at,
          },
        });
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      }
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/payments POST]", e.message);
    return NextResponse.json({ error: e.message || "Failed to record payment" }, { status: 500 });
  }
}
