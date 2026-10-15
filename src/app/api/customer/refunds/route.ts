import { NextResponse } from 'next/server';
import { pgQuery } from '@/lib/pg';
import { sessionForPortal } from '@/lib/portal-session-scope';
import { getCustomerByEmail } from '@/lib/enterprise/customer';

// ============================================================================
// CUSTOMER — REFUNDS & DISPUTES (Admin Data Graph legs C3 + D2).
//
// The customer-facing read over the real payment records:
//   - commerce_refunds  — refund state (D2)
//   - commerce_disputes  — payment disputes (C3)
// Neither table carries a customer column; the customer linkage is the
// designed one: a refund hangs off the return authorization it settled
// (rma_id → erp_return_authorizations.crm_customer_id) or off a sale
// (sale_id → commerce_sales.customer_id), and a dispute hangs off a sale
// or a refund. Every arm is predicated on tenant + the caller's own ids
// IN THE QUERY — nothing outside the customer's own records can return.
// ============================================================================

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const REFUND_STATUS_LABELS: Record<string, string> = {
  pending: 'Processing',
  processing: 'Processing',
  approved: 'Approved',
  succeeded: 'Refunded',
  completed: 'Refunded',
  failed: 'Failed',
  rejected: 'Not approved',
  cancelled: 'Cancelled',
  canceled: 'Cancelled',
};

const humanize = (s: string) => s.replaceAll('_', ' ');

export async function GET() {
  const session = await sessionForPortal('customer');
  const user = session?.user as { email?: string | null } | undefined;
  const email = (user?.email ?? '').trim().toLowerCase();
  if (!email) {
    return NextResponse.json({ error: 'Sign in to see your refunds.' }, { status: 401 });
  }
  const crm = await getCustomerByEmail(email);
  if (!crm?.id || !crm.tenantId) {
    return NextResponse.json({ refunds: [], disputes: [] });
  }
  const tenantId = crm.tenantId;
  const crmId = crm.id;

  const refunds = await pgQuery<{
    id: string;
    refund_number: string | null;
    amount: unknown;
    status: string | null;
    reason: string | null;
    refund_method: string | null;
    created_at: string;
    processed_at: string | null;
    rma_number: string | null;
    sale_number: string | null;
  }>(
    `SELECT r.id::text AS id, r.refund_number, r.amount, r.status, r.reason,
            r.refund_method, r.created_at::text AS created_at,
            r.processed_at::text AS processed_at,
            ra.rma_number AS rma_number, s.sale_number AS sale_number
       FROM public.commerce_refunds r
       LEFT JOIN public.erp_return_authorizations ra ON ra.id = r.rma_id
       LEFT JOIN public.commerce_sales s ON s.id = r.sale_id
      WHERE r.tenant_id = $1
        AND (
          ra.crm_customer_id = $2::uuid
          OR s.customer_id = $2::uuid
        )
      ORDER BY r.created_at DESC
      LIMIT 100`,
    [tenantId, crmId],
  );

  const disputes = await pgQuery<{
    id: string;
    dispute_number: string | null;
    amount: unknown;
    status: string | null;
    reason: string | null;
    opened_at: string | null;
    resolved_at: string | null;
    sale_number: string | null;
  }>(
    `SELECT d.id::text AS id, d.dispute_number, d.amount, d.status, d.reason,
            d.opened_at::text AS opened_at, d.resolved_at::text AS resolved_at,
            s.sale_number AS sale_number
       FROM public.commerce_disputes d
       LEFT JOIN public.commerce_sales s ON s.id = d.sale_id
      WHERE d.tenant_id = $1
        AND (
          s.customer_id = $2::uuid
          OR d.refund_id IN (
               SELECT r.id FROM public.commerce_refunds r
               LEFT JOIN public.erp_return_authorizations ra ON ra.id = r.rma_id
               LEFT JOIN public.commerce_sales rs ON rs.id = r.sale_id
              WHERE r.tenant_id = $1
                AND (ra.crm_customer_id = $2::uuid OR rs.customer_id = $2::uuid)
             )
        )
      ORDER BY d.created_at DESC
      LIMIT 100`,
    [tenantId, crmId],
  );

  const amount = (v: unknown): number | null => {
    if (v == null) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  return NextResponse.json({
    refunds: refunds.map((r) => ({
      id: r.id,
      refundNumber: r.refund_number,
      amount: amount(r.amount),
      status: r.status,
      statusLabel: r.status
        ? (REFUND_STATUS_LABELS[r.status.toLowerCase()] ?? humanize(r.status))
        : null,
      reason: r.reason,
      refundMethod: r.refund_method,
      rmaNumber: r.rma_number,
      saleNumber: r.sale_number,
      createdAt: r.created_at,
      processedAt: r.processed_at,
    })),
    disputes: disputes.map((d) => ({
      id: d.id,
      disputeNumber: d.dispute_number,
      amount: amount(d.amount),
      status: d.status,
      statusLabel: d.status ? humanize(d.status) : null,
      reason: d.reason,
      openedAt: d.opened_at,
      resolvedAt: d.resolved_at,
      saleNumber: d.sale_number,
      createdAt: d.opened_at,
    })),
  });
}
