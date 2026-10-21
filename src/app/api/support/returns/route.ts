import { randomUUID } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { pgExec, pgQuery } from "@/lib/pg"
import { getCustomerByEmail } from "@/lib/enterprise/customer"
import { ADMIN_TENANT_ID } from "@/lib/admin-api"
import { withPg } from "@/lib/crm/enterprise"
import { appendTicketMessage, createTicket } from "@/lib/support/tickets"

// Public Start a Return (Jaizon's support templates, 2026-10-21).
// The customer-portal returns API (api/customer/returns) is session-
// scoped; this is the same flow keyed the way the public page works:
// order id + the email on the order, verified against commerce_orders
// in the query itself. Writes land in the SAME canonical store the
// portal uses — public.erp_return_authorizations — with the same
// delivered-only rule, the same one-open-return rule, and the same
// erp_orders bridge row.

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

const RETURNABLE_SQL = `(
  lower(coalesce(o.fulfillment_status, '')) IN ('shipped', 'delivered', 'fulfilled')
  OR lower(coalesce(o.status, '')) IN ('shipped', 'delivered', 'completed')
  OR o.metadata->>'deliveredAt' IS NOT NULL
  OR o.metadata->>'delivered_at' IS NOT NULL
)`

const OPEN_STATUSES = [
  "requested", "approved", "awaiting_package", "in_transit",
  "received", "inspection", "approved_for_refund", "restocked",
]

// The form's reasons → the canonical reason codes.
const REASON_MAP: Record<string, { code: string; label: string }> = {
  changed_mind: { code: "change_of_mind", label: "Changed my mind" },
  damaged: { code: "damaged", label: "Item arrived damaged" },
  wrong_item: { code: "wrong_item", label: "Wrong item received" },
  doesnt_fit: { code: "other", label: "Item doesn't fit" },
  not_as_expected: { code: "other", label: "Item wasn't as expected" },
  other: { code: "other", label: "Other" },
}

const RESOLUTION_LABEL: Record<string, string> = {
  refund: "Refund to original payment",
  exchange: "Exchange",
  store_credit: "Store credit",
}

type OrderRow = {
  id: string
  tenant_id: string
  returnable: boolean
  status: string | null
  fulfillment_status: string | null
  payment_status: string | null
  subtotal: string | null
  total_amount: string | null
  customer_email: string | null
  email: string | null
  created_at: string
}

async function findOrder(orderId: string, email: string): Promise<OrderRow | null> {
  const rows = await pgQuery<OrderRow>(
    `SELECT o.id, o.tenant_id::text AS tenant_id, ${RETURNABLE_SQL} AS returnable,
            o.status, o.fulfillment_status, o.payment_status, o.subtotal,
            o.total_amount, o.customer_email, o.email, o.created_at
       FROM public.commerce_orders o
      WHERE o.id = $1::uuid
        AND (lower(coalesce(o.customer_email, '')) = lower($2)
             OR lower(coalesce(o.email, '')) = lower($2))
      LIMIT 1`,
    [orderId, email],
  )
  return rows[0] ?? null
}

// POST {action:"lookup", orderId, email} → order + its items + state.
// POST {orderId, email, itemName?, reason, resolution, notes?} → starts
// the return and returns the RMA number.
export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null)
  const orderId = typeof b?.orderId === "string" ? b.orderId.trim() : ""
  const email = typeof b?.email === "string" ? b.email.trim().toLowerCase() : ""

  if (!UUID_RE.test(orderId)) {
    return NextResponse.json({ error: "Enter the order number from your confirmation email." }, { status: 400 })
  }
  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "Enter the email used for the order." }, { status: 400 })
  }

  const order = await findOrder(orderId, email).catch(() => null)
  if (!order) {
    return NextResponse.json(
      { error: "We couldn't find an order matching that number and email." },
      { status: 404 },
    )
  }

  if (b?.action === "lookup") {
    const items = await pgQuery<{ id: string; name: string; quantity: number; unit_price: string }>(
      `SELECT id::text AS id, name, quantity, unit_price
         FROM public.commerce_order_items WHERE order_id = $1::uuid ORDER BY name`,
      [orderId],
    ).catch(() => [])
    const open = await pgQuery<{ id: string }>(
      `SELECT id::text AS id FROM public.erp_return_authorizations
        WHERE order_id = $1::uuid AND status::text = ANY($2::text[]) LIMIT 1`,
      [orderId, OPEN_STATUSES],
    ).catch(() => [])
    return NextResponse.json({
      ok: true,
      order: { id: order.id, created_at: order.created_at, total: order.total_amount, returnable: order.returnable },
      items,
      alreadyOpen: open.length > 0,
    })
  }

  // ---- start the return ----
  const reasonKey = typeof b?.reason === "string" ? b.reason : ""
  const reason = REASON_MAP[reasonKey]
  if (!reason) return NextResponse.json({ error: "Tell us why you're returning it." }, { status: 400 })
  const resolutionKey = typeof b?.resolution === "string" ? b.resolution : ""
  const resolution = RESOLUTION_LABEL[resolutionKey]
  if (!resolution) return NextResponse.json({ error: "Choose how you'd like us to resolve it." }, { status: 400 })
  const itemName = typeof b?.itemName === "string" ? b.itemName.trim().slice(0, 200) : ""
  const notesIn = typeof b?.notes === "string" ? b.notes.trim().slice(0, 1000) : ""

  if (!order.returnable) {
    return NextResponse.json(
      { error: "Only orders that have been delivered can be returned. This order has not shipped yet." },
      { status: 422 },
    )
  }

  const crm = await getCustomerByEmail(email).catch(() => null)
  if (!crm?.id || !crm.tenantId) {
    return NextResponse.json(
      { error: "We matched your order, but returns need an account on file. Sign in to your customer portal to finish, or open a ticket and we'll start it for you." },
      { status: 422 },
    )
  }

  const open = await pgQuery<{ id: string }>(
    `SELECT id::text AS id FROM public.erp_return_authorizations
      WHERE tenant_id = $1 AND order_id = $2::uuid AND status::text = ANY($3::text[]) LIMIT 1`,
    [crm.tenantId, orderId, OPEN_STATUSES],
  )
  if (open.length > 0) {
    return NextResponse.json({ error: "A return is already open for this order." }, { status: 409 })
  }

  const moneyOf = (v: string | null): number => {
    const n = Number(String(v ?? "").replace(/[^0-9.]/g, ""))
    return Number.isFinite(n) ? n : 0
  }
  const fulfillment = (order.fulfillment_status ?? "").toLowerCase()
  const orderStatus = (order.status ?? "").toLowerCase()
  const erpStatus =
    fulfillment === "delivered" || orderStatus === "delivered" ? "delivered"
    : fulfillment === "shipped" || orderStatus === "shipped" ? "shipped"
    : "completed"
  const total = moneyOf(order.total_amount)
  await pgExec(
    `INSERT INTO public.erp_orders
       (id, tenant_id, order_number, source_order_id, crm_customer_id,
        customer_email, status, subtotal, total, amount_paid, order_date, metadata)
     VALUES ($1::uuid, $2::uuid, $3, $4, $5::uuid, $6, $7::erp_order_status,
             $8, $9, $10, $11::timestamptz,
             jsonb_build_object('source', 'shop_order', 'commerceOrderId', $4))
     ON CONFLICT (id) DO NOTHING`,
    [
      orderId, crm.tenantId, `SHOP-${orderId}`, orderId, crm.id,
      order.customer_email ?? order.email ?? email, erpStatus,
      moneyOf(order.subtotal) || total, total,
      (order.payment_status ?? "").toLowerCase() === "paid" ? total : 0,
      order.created_at,
    ],
  )

  const id = randomUUID()
  const rmaNumber = `RMA-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`
  const notes = [
    `Resolution: ${resolution}.`,
    itemName ? `Item: ${itemName}.` : null,
    reason.code === "other" && reasonKey !== "other" ? `Reason detail: ${reason.label}.` : null,
    notesIn || null,
  ].filter(Boolean).join(" ")
  await pgExec(
    `INSERT INTO public.erp_return_authorizations
       (id, tenant_id, order_id, crm_customer_id, rma_number, status, reason_code, notes, requested_at)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, 'requested', $6, $7, now())`,
    [id, crm.tenantId, orderId, crm.id, rmaNumber, reason.code, notes || null],
  )

  // File into the Support Desk as well (Jaizon 2026-10-21: Open a
  // Ticket, Start a Return, and Leave Feedback all hit the support
  // module in the global admin). The authorization above is the
  // operational record; this ticket is the case the support team works,
  // in the master desk (house tenant). Fail-soft by the desk intake
  // contract — a filing failure never loses the return.
  let ticketRef: string | null = null
  try {
    const filed = await withPg(async (client) => {
      const t = await createTicket(client, ADMIN_TENANT_ID(), {
        requesterType: "external",
        requesterName: null,
        requesterEmail: email,
        subject: `Return started — ${rmaNumber}`,
        category: "general",
        priority: "normal",
        channel: "chat",
        metadata: {
          source: "start-a-return-page",
          returnId: id,
          rmaNumber,
          orderId,
          resolution: resolutionKey,
          reason: reasonKey,
        },
      })
      await appendTicketMessage(client, ADMIN_TENANT_ID(), t, {
        channel: "web_form",
        direction: "inbound",
        status: "received",
        body: [
          `Return ${rmaNumber} started from the Start a Return page.`,
          `Order: ${orderId}`,
          itemName ? `Item: ${itemName}` : null,
          `Reason: ${reason.label}`,
          `Preferred resolution: ${resolution}`,
          notesIn ? `Customer notes: ${notesIn}` : null,
        ].filter(Boolean).join("\n"),
        fromAddress: email,
      })
      return t
    })
    ticketRef = filed?.ticketRef ?? null
  } catch (e) {
    console.error("[support/returns] desk filing failed (return stands):", (e as Error).message)
  }

  return NextResponse.json(
    { ok: true, id, rmaNumber, status: "requested", ticketRef },
    { status: 201 },
  )
}
