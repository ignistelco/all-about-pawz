import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import {
  levelAtLeast,
  resolveEmployeeModule,
} from "@/lib/employee/module-gate";
import { CUSTOMER_EMAIL_SQL, CUSTOMER_NAME_SQL, OPEN_SQL } from "../route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/employee/modules/invoices/[id] — one invoice on the §7.4
// scoped surface: the invoice itself (canonical balance, as the list),
// its lines, the payments recorded against it, and any deposits applied
// to it. The record-payment action lives at ./payments (POST) — the B.3
// spine; this route is read-only.
//
// GATE: the same 'invoices' grant as the list — read to view ('owner'
// staff = full). The invoice is read with the tenant as a predicate;
// another location's invoice is a 404, not a leak. Field discipline as
// the list: no bookkeeping internals, no processor refs, no audit
// internals.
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

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  if (!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(id)) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      const head = await client.query(
        `SELECT i.id::text AS id, i.invoice_number, i.invoice_date, i.due_date,
                i.status::text AS status, i.currency, i.terms, i.notes,
                i.subtotal::float8 AS subtotal, i.tax_total::float8 AS tax_total,
                i.discount_total::float8 AS discount_total,
                i.total::float8 AS total, i.amount_paid::float8 AS amount_paid,
                i.amount_credited::float8 AS amount_credited,
                i.deposit_paid::float8 AS deposit_paid,
                (i.total - i.amount_paid - i.amount_credited - i.deposit_paid)::float8 AS balance,
                (${OPEN_SQL} AND i.due_date < (now() AT TIME ZONE 'America/Chicago')::date) AS past_due,
                i.paid_at, i.sent_at,
                (${CUSTOMER_NAME_SQL}) AS customer_name,
                (${CUSTOMER_EMAIL_SQL}) AS customer_email
           FROM public.acct_ar_invoices i
          WHERE i.id = $1::uuid AND i.tenant_id = $2`,
        [id, tenant],
      );
      const invoice = head.rows[0];
      if (!invoice) {
        return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
      }

      const [lines, payments, deposits] = await Promise.all([
        client.query(
          `SELECT l.description, l.quantity::float8 AS quantity,
                  l.unit_price::float8 AS unit_price,
                  l.discount_amount::float8 AS discount_amount,
                  l.line_subtotal::float8 AS line_subtotal,
                  l.tax_amount::float8 AS tax_amount
             FROM public.acct_ar_invoice_lines l
             JOIN public.acct_ar_invoices i ON i.id = l.invoice_id
            WHERE l.invoice_id = $1::uuid AND i.tenant_id = $2
            ORDER BY l.line_no`,
          [id, tenant],
        ),
        client.query(
          `SELECT p.payment_number, p.amount::float8 AS amount, p.status, p.created_at,
                  m.name AS method_name
             FROM public.commerce_payments p
             LEFT JOIN public.commerce_payment_methods m
               ON m.id = p.payment_method_id AND m.tenant_id = p.tenant_id
            WHERE p.tenant_id = $1 AND p.external_reference = $2
            ORDER BY p.created_at ASC`,
          [tenant, id],
        ),
        client.query(
          `SELECT d.deposit_number, d.amount::float8 AS amount, d.status, d.collected_at
             FROM public.commerce_deposits d
            WHERE d.tenant_id = $1 AND d.applied_invoice_id = $2::uuid
            ORDER BY d.collected_at ASC`,
          [tenant, id],
        ),
      ]);

      return NextResponse.json({
        invoice,
        lines: lines.rows,
        payments: payments.rows,
        deposits: deposits.rows,
        accessLevel: gate.level,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/invoices/[id] GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load invoice" }, { status: 500 });
  }
}
