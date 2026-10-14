import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { pgExec, pgQuery } from '@/lib/pg';
import { sessionForPortal } from '@/lib/portal-session-scope';
import { getCustomerByEmail } from '@/lib/enterprise/customer';

// ============================================================================
// CUSTOMER — START A RETURN (Customer Portal Tree node 2.9) + MY RETURNS.
//
// Customers had no return surface; returns land in the canonical store the
// admin works — public.erp_return_authorizations (+ erp_return_lines) —
// exactly where the admin returns console reads them.
//
// Scoping is at the QUERY level, never list-then-filter: every statement
// predicates tenant_id AND the customer identity (the CRM customer id, or
// the shop customer id resolved from the session's email/auth id). A
// customer can only start a return against their own delivered order, and
// only one open return per order.
// ============================================================================

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const REASON_LABELS: Record<string, string> = {
  change_of_mind: 'Changed my mind',
  defective: 'Item is defective',
  damaged: 'Arrived damaged',
  wrong_item: 'Wrong item received',
  late_delivery: 'Arrived too late',
  other: 'Something else',
};

const STATUS_LABELS: Record<string, string> = {
  requested: 'Requested',
  approved: 'Approved',
  awaiting_package: 'Waiting for your package',
  in_transit: 'In transit',
  received: 'Received',
  inspection: 'Being inspected',
  approved_for_refund: 'Approved for refund',
  rejected: 'Not approved',
  restocked: 'Restocked',
  refunded: 'Refunded',
  exchanged: 'Exchanged',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

// An order is returnable once it has actually reached the customer.
const RETURNABLE_SQL = `(
  lower(coalesce(o.fulfillment_status, '')) IN ('shipped', 'delivered', 'fulfilled')
  OR lower(coalesce(o.status, '')) IN ('shipped', 'delivered', 'completed')
  OR o.metadata->>'deliveredAt' IS NOT NULL
  OR o.metadata->>'delivered_at' IS NOT NULL
)`;

// Statuses where a return is still open (a second one must not start).
const OPEN_STATUSES = [
  'requested',
  'approved',
  'awaiting_package',
  'in_transit',
  'received',
  'inspection',
  'approved_for_refund',
  'restocked',
];

interface ResolvedCustomer {
  crmId: string;
  crmTenantId: string;
  shopCustomerId: string | null;
  email: string;
}

async function resolveCustomer(): Promise<ResolvedCustomer | null> {
  const session = await sessionForPortal('customer');
  const user = session?.user as { email?: string | null; authUserId?: string } | undefined;
  const email = (user?.email ?? '').trim().toLowerCase();
  if (!email) return null;
  const crm = await getCustomerByEmail(email);
  if (!crm?.id || !crm.tenantId) return null;
  const shop = await pgQuery<{ id: string }>(
    `SELECT id FROM public.customers
      WHERE lower(email) = lower($1) OR "userId" = $2::text
      LIMIT 1`,
    [email, user?.authUserId ?? ''],
  );
  return {
    crmId: crm.id,
    crmTenantId: crm.tenantId,
    shopCustomerId: shop[0]?.id ?? null,
    email,
  };
}

// My-order predicate for a single-order lookup: $1 tenant, $3 email,
// $4 shop customer id ('' when the account has no shop row — the empty
// case must never match, so the id arm is guarded).
const MY_ORDER_PREDICATE = `(
  o.tenant_id = $1
  AND (
    lower(coalesce(o.customer_email, '')) = lower($3)
    OR lower(coalesce(o.email, '')) = lower($3)
    OR ($4 <> '' AND o.customer_id = $4)
  )
)`;

export async function GET() {
  const me = await resolveCustomer();
  if (!me) {
    return NextResponse.json({ error: 'Sign in to see your returns.' }, { status: 401 });
  }
  const shopId = me.shopCustomerId ?? '';

  const orders = await pgQuery<{
    id: string;
    status: string | null;
    fulfillment_status: string | null;
    total_amount: string | null;
    created_at: string;
    items: unknown;
    returnable: boolean;
  }>(
    `SELECT o.id, o.status, o.fulfillment_status, o.total_amount, o.created_at,
            o.metadata->'items' AS items,
            ${RETURNABLE_SQL} AS returnable
       FROM public.commerce_orders o
      WHERE o.tenant_id = $1 AND (
              lower(coalesce(o.customer_email, '')) = lower($2)
              OR lower(coalesce(o.email, '')) = lower($2)
              OR ($3 <> '' AND o.customer_id = $3)
            )
      ORDER BY o.created_at DESC
      LIMIT 100`,
    [me.crmTenantId, me.email, shopId],
  );

  const returns = await pgQuery<{
    id: string;
    rma_number: string;
    order_id: string;
    status: string;
    reason_code: string | null;
    tracking_number: string | null;
    requested_at: string;
    notes: string | null;
  }>(
    `SELECT id::text AS id, rma_number, order_id::text AS order_id, status::text AS status,
            reason_code, tracking_number, requested_at::text AS requested_at, notes
       FROM public.erp_return_authorizations
      WHERE tenant_id = $1 AND crm_customer_id = $2::uuid
      ORDER BY requested_at DESC
      LIMIT 100`,
    [me.crmTenantId, me.crmId],
  );

  const openOrderIds = new Set(
    returns.filter((r) => OPEN_STATUSES.includes(r.status)).map((r) => r.order_id),
  );

  return NextResponse.json({
    orders: orders.map((o) => ({
      id: o.id,
      status: o.status,
      fulfillmentStatus: o.fulfillment_status,
      total: o.total_amount != null ? Number(o.total_amount) : null,
      createdAt: o.created_at,
      itemCount: Array.isArray(o.items) ? o.items.length : 0,
      returnable: Boolean(o.returnable) && !openOrderIds.has(o.id),
      returnStarted: openOrderIds.has(o.id),
    })),
    returns: returns.map((r) => ({
      id: r.id,
      rmaNumber: r.rma_number,
      orderId: r.order_id,
      status: r.status,
      statusLabel: STATUS_LABELS[r.status] ?? r.status,
      reasonCode: r.reason_code,
      reasonLabel: r.reason_code ? (REASON_LABELS[r.reason_code] ?? r.reason_code) : null,
      trackingNumber: r.tracking_number,
      requestedAt: r.requested_at,
      notes: r.notes,
    })),
    reasons: Object.entries(REASON_LABELS).map(([code, label]) => ({ code, label })),
  });
}

export async function POST(req: Request) {
  const me = await resolveCustomer();
  if (!me) {
    return NextResponse.json({ error: 'Sign in to start a return.' }, { status: 401 });
  }
  const shopId = me.shopCustomerId ?? '';

  let body: { orderId?: unknown; reason?: unknown; notes?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 1000) : '';
  if (!orderId) {
    return NextResponse.json({ error: 'Choose an order to return.' }, { status: 400 });
  }
  if (!reason || !REASON_LABELS[reason]) {
    return NextResponse.json({ error: 'Tell us why you are returning it.' }, { status: 400 });
  }
  // erp_return_authorizations.order_id is a uuid column; the shop's order
  // ids are mixed (uuid and short ids). A return can only land in the
  // canonical store for a uuid-shaped order id — say so honestly.
  if (!UUID_RE.test(orderId)) {
    return NextResponse.json(
      { error: 'This order predates online returns. Please contact support and we will start the return for you.' },
      { status: 422 },
    );
  }

  // The order must be mine, in my tenant, and already delivered — all in
  // the query, not checked after the fact.
  const mine = await pgQuery<{
    id: string;
    returnable: boolean;
    status: string | null;
    fulfillment_status: string | null;
    payment_status: string | null;
    subtotal: string | null;
    total_amount: string | null;
    customer_email: string | null;
    email: string | null;
    created_at: string;
  }>(
    `SELECT o.id, ${RETURNABLE_SQL} AS returnable, o.status,
            o.fulfillment_status, o.payment_status, o.subtotal,
            o.total_amount, o.customer_email, o.email, o.created_at
       FROM public.commerce_orders o
      WHERE o.id = $2 AND ${MY_ORDER_PREDICATE.replaceAll('$1', '$1')}
      LIMIT 1`,
    [me.crmTenantId, orderId, me.email, shopId],
  );
  if (mine.length === 0) {
    return NextResponse.json({ error: 'That order was not found on your account.' }, { status: 404 });
  }
  if (!mine[0].returnable) {
    return NextResponse.json(
      { error: 'Only orders that have been delivered can be returned. This order has not shipped yet.' },
      { status: 422 },
    );
  }
  const order = mine[0];

  const open = await pgQuery<{ id: string }>(
    `SELECT id::text AS id FROM public.erp_return_authorizations
      WHERE tenant_id = $1 AND order_id = $2::uuid AND status::text = ANY($3::text[])
      LIMIT 1`,
    [me.crmTenantId, orderId, OPEN_STATUSES],
  );
  if (open.length > 0) {
    return NextResponse.json(
      { error: 'A return is already open for this order.' },
      { status: 409 },
    );
  }

  // The canonical store keys a return to an ERP order: the composite FK
  // is (tenant_id, order_id) → erp_orders, and the admin returns console
  // joins the return's order_id to both stores. A shop order gets its ERP
  // bridge row here — same id, source_order_id pointing back at the shop
  // order — the row the returns design expects to exist. Idempotent.
  const moneyOf = (v: string | null): number => {
    const n = Number(String(v ?? '').replace(/[^0-9.]/g, ''));
    return Number.isFinite(n) ? n : 0;
  };
  const fulfillment = (order.fulfillment_status ?? '').toLowerCase();
  const orderStatus = (order.status ?? '').toLowerCase();
  const erpStatus =
    fulfillment === 'delivered' || orderStatus === 'delivered'
      ? 'delivered'
      : fulfillment === 'shipped' || orderStatus === 'shipped'
        ? 'shipped'
        : 'completed';
  const total = moneyOf(order.total_amount);
  await pgExec(
    `INSERT INTO public.erp_orders
       (id, tenant_id, order_number, source_order_id, crm_customer_id,
        customer_email, status, subtotal, total, amount_paid, order_date, metadata)
     VALUES ($1::uuid, $2::uuid, $3, $4, $5::uuid, $6, $7::erp_order_status,
             $8, $9, $10, $11::timestamptz,
             jsonb_build_object('source', 'shop_order', 'commerceOrderId', $4))
     ON CONFLICT (id) DO NOTHING`,
    [
      orderId,
      me.crmTenantId,
      `SHOP-${orderId}`,
      orderId,
      me.crmId,
      order.customer_email ?? order.email ?? me.email,
      erpStatus,
      moneyOf(order.subtotal) || total,
      total,
      (order.payment_status ?? '').toLowerCase() === 'paid' ? total : 0,
      order.created_at,
    ],
  );

  const id = randomUUID();
  const rmaNumber = `RMA-${id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
  await pgExec(
    `INSERT INTO public.erp_return_authorizations
       (id, tenant_id, order_id, crm_customer_id, rma_number, status, reason_code, notes, requested_at)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, 'requested', $6, $7, now())`,
    [id, me.crmTenantId, orderId, me.crmId, rmaNumber, reason, notes || null],
  );

  // Per-item lines (erp_return_lines) key off erp order lines
  // (order_line_id NOT NULL) — the shop order's items live in its metadata
  // and have no erp line ids, so the customer return carries the reason
  // and the customer's note; the admin adds the inspected lines during
  // review, which is where the console's line flow already works.

  return NextResponse.json({ ok: true, id, rmaNumber, status: 'requested' }, { status: 201 });
}
