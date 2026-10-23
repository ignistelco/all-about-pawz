import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { pgQuery } from "@/lib/pg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/accounting/customers
//
// §3.2 Accounting → Customers: the AR customer ledger as its own
// surface. One row per acct_customers record (the AR twin that
// ensureAcctCustomer maintains for every invoiced CRM customer), with
// the customer's live receivables position aggregated from
// acct_ar_invoices: open balance, open invoice count, lifetime
// invoiced, and last invoice date. Balance arithmetic matches the
// invoices list: total − amount_paid − amount_credited − deposit_paid.

export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("accounting", "read");
  if (gate) return gate;
  try {
    const tenant = resolveTenantId(req);
    const rows = await pgQuery<{
      id: string; customer_number: string; legal_name: string | null; email: string | null;
      currency: string; payment_terms_days: number | null; external_customer_id: string | null;
      open_balance: string; open_invoices: number; total_invoiced: string; last_invoice_date: string | null;
    }>(
      `SELECT c.id::text AS id, c.customer_number, c.legal_name, c.email,
              c.currency, c.payment_terms_days, c.external_customer_id,
              COALESCE(SUM(i.total - i.amount_paid - i.amount_credited - i.deposit_paid)
                FILTER (WHERE i.status IN ('posted','partially_paid','approved')
                          AND (i.total - i.amount_paid - i.amount_credited - i.deposit_paid) > 0), 0)::text AS open_balance,
              COUNT(i.id) FILTER (WHERE i.status IN ('posted','partially_paid','approved')
                          AND (i.total - i.amount_paid - i.amount_credited - i.deposit_paid) > 0)::int AS open_invoices,
              COALESCE(SUM(i.total) FILTER (WHERE i.status <> 'void'), 0)::text AS total_invoiced,
              MAX(i.invoice_date)::text AS last_invoice_date
         FROM public.acct_customers c
         LEFT JOIN public.acct_ar_invoices i
           ON i.customer_id = c.id AND i.tenant_id = c.tenant_id
        WHERE c.tenant_id = $1
        GROUP BY c.id
        ORDER BY open_balance DESC, c.legal_name ASC`,
      [tenant],
    );
    return NextResponse.json({
      customers: rows.map((r) => ({
        id: r.id,
        customerNumber: r.customer_number,
        name: r.legal_name || "Customer",
        email: r.email,
        currency: r.currency || "USD",
        paymentTermsDays: r.payment_terms_days,
        sourceCustomerId: r.external_customer_id,
        openBalance: Number(r.open_balance || 0),
        openInvoices: Number(r.open_invoices || 0),
        totalInvoiced: Number(r.total_invoiced || 0),
        lastInvoiceDate: r.last_invoice_date,
      })),
      total: rows.length,
    });
  } catch (e: any) {
    console.error("[GET /api/admin/accounting/customers]", e);
    return NextResponse.json({ error: e?.message || "Failed to load AR customers" }, { status: 500 });
  }
}
