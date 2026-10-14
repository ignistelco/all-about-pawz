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
// POST /api/employee/modules/invoices/[id]/payments — record a payment
// against an invoice from the §7.4 scoped surface: the reception desk
// taking money in, the M1↔M3 Customer AR contract's front-desk act
// (reception / accountant — billing — ledger tied to customer).
//   { amount: number, method: 'cash'|'card'|'check'|'venmo'|'other',
//     reference? }
//
// THE SPINE IS THE PLATFORM'S OWN — the admin record-payment route
// (src/app/api/admin/invoices/[id]/payments, the B.3 build) statement
// for statement, with the gate and the tenant resolved on the employee
// side instead:
//   1. Lock the invoice row (SELECT … FOR UPDATE, tenant-predicated)
//      and re-read the balance — never trust a client-computed balance.
//   2. Validate amount (0 < amount ≤ canonical balance due + half-cent
//      slack). The balance is derived: total − amount_paid −
//      amount_credited − deposit_paid.
//   3. Update amount_paid / status / paid_at on acct_ar_invoices (the
//      single invoice record).
//   4. Record the ledger row in commerce_payments in the platform
//      writer's own shape (deterministic PAY-<invoice>-<n> number,
//      manual payment method, crm customer resolved from the invoice's
//      identity set when one exists — NULL otherwise; the column is
//      nullable).
//   5. Post the journal entry through postBalancedJournalEntry —
//      Dr 1000 (cash/check) or 1010 / Cr 1200 AR — best-effort after
//      commit, exactly as the admin route posts it: a GL failure never
//      un-takes a payment the ledger already recorded.
//
// NAMED DEVIATIONS from the admin route, both forced by the scoped
// model: (a) the ledger row and the method are written in the RESOLVED
// tenant — the platform's writeCommercePayment / platformAudit helpers
// bind the env tenant (TENANT_ID()) and would mis-tenant a franchise
// employee's money, so the same row shapes are written here with the
// resolved tenant as a predicate, and the env-bound audit call is not
// replicated; (b) the gate is the employee module gate ('invoices' at
// write or above; 'owner' staff = full) instead of requireModuleApi —
// employees never hold an admin session.
//
// Nothing else is invented: no parallel money path, no new tables, no
// status vocabulary beyond the admin route's own recompute.
// ============================================================================

const MODULE_CODE = "invoices";

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Invoices area is not assigned to you. Management sets the areas in each person's role.",
      granted: false,
    },
    { status: 403 },
  );

function money(n: number): string {
  return (Math.round(n * 100) / 100).toFixed(2);
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(id)) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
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
        // 1 — lock + re-read (the admin route's lock statement, with the
        // tenant as a predicate and the AR customer's email alongside).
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

        // 3 — the invoice update (the admin route's statement verbatim).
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

        // 4 — the ledger row. Payment number keyed to the invoice's
        // unique id, counted within the resolved tenant: PAY-<id8>-<n>.
        const count = await client.query(
          `SELECT count(*)::int AS n FROM public.commerce_payments
            WHERE tenant_id = $1 AND external_reference = $2`,
          [tenant, id],
        );
        const paymentNumber = `PAY-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}-${(count.rows[0]?.n || 0) + 1}`;

        // The crm customer, from the invoice's own identity set first
        // (the Customers surface's tie), then by the AR email.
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

        // The manual method in the resolved tenant — the platform
        // helper's find-or-create shape (manual_<method> code).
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

        // 5 — GL posting, best-effort after commit (the admin route's
        // entry: Dr cash/checking, Cr AR, for this payment's amount).
        let journalEntryId: string | null = null;
        try {
          const pgClient = await getPg();
          try {
            journalEntryId = await postBalancedJournalEntry(clientQuery(pgClient), tenant, {
              source: "invoice_paid",
              sourceId: id,
              reference: paymentNumber,
              memo: `Payment recorded on invoice ${inv.number} — $${money(amount)} via ${method} (front desk)`,
              lines: [
                { accountCode: method === "cash" || method === "check" ? "1000" : "1010", debit: amount, credit: 0, memo: `Payment (${method})` },
                { accountCode: "1200", debit: 0, credit: amount, memo: "Accounts receivable" },
              ],
            });
          } finally {
            pgClient.release();
          }
        } catch (e) {
          console.error("[employee/modules/invoices/[id]/payments] GL post failed (non-blocking):", e);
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
    console.error("[employee/modules/invoices/[id]/payments POST]", e.message);
    return NextResponse.json({ error: e.message || "Failed to record payment" }, { status: 500 });
  }
}
