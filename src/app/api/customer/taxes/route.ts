import { NextResponse } from 'next/server';
import { pgQuery } from '@/lib/pg';
import { sessionForPortal } from '@/lib/portal-session-scope';
import { getCustomerByEmail } from '@/lib/enterprise/customer';

// ============================================================================
// CUSTOMER — TAX READ (Admin Data Graph leg E3).
//
// There is no customer tax-documents table in the schema (seller tax
// documents are the sellers' own compliance files, not the customer's).
// The customer's tax record is the tax charged on their own invoices, so
// this read serves exactly that: every invoice linked to the customer
// with its subtotal, tax, and total, plus the year's tax total. The link
// is the same one the invoices surface uses — acct_ar_invoices rows whose
// source_customer_id is the customer's CRM id, or whose customer account
// resolves to it. Tenant + identity are predicated in the query.
// ============================================================================

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const num = (v: unknown): number | null => {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export async function GET() {
  const session = await sessionForPortal('customer');
  const user = session?.user as { email?: string | null } | undefined;
  const email = (user?.email ?? '').trim().toLowerCase();
  if (!email) {
    return NextResponse.json({ error: 'Sign in to see your tax summary.' }, { status: 401 });
  }
  const crm = await getCustomerByEmail(email);
  if (!crm?.id || !crm.tenantId) {
    return NextResponse.json({ invoices: [], years: [] });
  }

  const rows = await pgQuery<{
    id: string;
    invoice_number: string | null;
    status: string | null;
    issue_date: string | null;
    subtotal: unknown;
    tax_total: unknown;
    discount_total: unknown;
    total: unknown;
    amount_paid: unknown;
    tax_year: number;
  }>(
    `SELECT i.id::text AS id, i.invoice_number, i.status::text AS status,
            i.invoice_date::text AS issue_date, i.subtotal, i.tax_total,
            i.discount_total, i.total, i.amount_paid,
            EXTRACT(YEAR FROM coalesce(i.invoice_date, i.created_at::date))::int AS tax_year
       FROM public.acct_ar_invoices i
      WHERE i.tenant_id = $1
        AND (
          i.source_customer_id = $2
          OR i.customer_id IN (
               SELECT id FROM public.acct_customers
                WHERE external_customer_id = $2
              )
        )
      ORDER BY i.invoice_date DESC NULLS LAST, i.created_at DESC
      LIMIT 200`,
    [crm.tenantId, crm.id],
  );

  const byYear = new Map<number, { year: number; invoiceCount: number; taxTotal: number; taxableSubtotal: number }>();
  for (const r of rows) {
    const year = byYear.get(r.tax_year) ?? {
      year: r.tax_year,
      invoiceCount: 0,
      taxTotal: 0,
      taxableSubtotal: 0,
    };
    year.invoiceCount += 1;
    year.taxTotal += num(r.tax_total) ?? 0;
    year.taxableSubtotal += num(r.subtotal) ?? 0;
    byYear.set(r.tax_year, year);
  }

  return NextResponse.json({
    invoices: rows.map((r) => ({
      id: r.id,
      invoiceNumber: r.invoice_number,
      status: r.status,
      issueDate: r.issue_date,
      subtotal: num(r.subtotal),
      taxTotal: num(r.tax_total),
      discountTotal: num(r.discount_total),
      total: num(r.total),
      amountPaid: num(r.amount_paid),
      taxYear: r.tax_year,
    })),
    years: [...byYear.values()]
      .sort((a, b) => b.year - a.year)
      .map((y) => ({
        year: y.year,
        invoiceCount: y.invoiceCount,
        taxTotal: Math.round(y.taxTotal * 100) / 100,
        taxableSubtotal: Math.round(y.taxableSubtotal * 100) / 100,
      })),
  });
}
