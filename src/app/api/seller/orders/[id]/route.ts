import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { randomUUID } from "crypto"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import { logOrderEvent, loadOrder, loadOrderItems, trackingUrlFor } from "@/lib/orders/lifecycle"
import { sendEmail } from "@/lib/email"
import { orderShippedHtml, orderPackedHtml, orderDeliveredHtml } from "@/lib/email/templates/commerce"
import { operationsPaused, PAUSED_ERROR } from "@/app/api/seller/orders/paused"
import { sellerSectionGuard } from "@/lib/sellers/api-context";
import {
  rollupSplitParentFulfillmentSafe,
  sellerQueryFnForPgClient,
} from "@/lib/sellers/order-split";

export const dynamic = "force-dynamic"

async function authedEmail(): Promise<string | null> {
  const store = await cookies()
  const payload = verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value)
  return payload ? ((payload as any).email || "") : null
}

async function getSellerId(c: any, tenant: string, email: string) {
  const r = await c.query(
    `SELECT id FROM public.sellers WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1`,
    [tenant, email]
  )
  return r.rows[0]?.id || null
}



// GET /api/seller/orders/[id] — order detail for the signed-in seller:
// the order row, its line items, and a timeline built only from real fields.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await sellerSectionGuard("orders");
  if (denied) return denied;
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const { id } = await params
    if (!id) return NextResponse.json({ error: "Missing order id" }, { status: 400 })
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sellerId = await getSellerId(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }

      const { rows } = await c.query(
        `SELECT o.id, o.email, o.customer_email, o.customer_id, o.status,
                o.payment_status, o.fulfillment_status, o.fulfillment_method,
                o.subtotal, o.total_amount, o.shipping_address, o.notes,
                o.tracking_number, o.carrier, o.tracking_status, o.created_at,
                o.metadata,
                (ROUND((regexp_match(COALESCE(NULLIF(o.total_amount, ''), o.subtotal, ''), '[0-9]+(?:\\.[0-9]+)?'))[1]::numeric * 100))::int AS total_cents
           FROM public.commerce_orders o
          WHERE o.id::text = $1 AND o.metadata->>'seller_id' = $2
          LIMIT 1`,
        [id, String(sellerId)]
      )
      const order = rows[0]
      if (!order) return { error: "Order not found", status: 404 }

      let items: any[] = []
      try {
        const ir = await c.query(
          `SELECT id, product_id, name, quantity, unit_price, created_at
             FROM public.commerce_order_items
            WHERE order_id::text = $1
            ORDER BY created_at ASC`,
          [String(order.id)]
        )
        items = ir.rows
      } catch {
        items = []
      }

      // Timeline derived only from fields that actually exist on the row.
      const timeline: { at: string; title: string; detail?: string }[] = []
      if (order.created_at)
        timeline.push({ at: order.created_at, title: "Order placed" })
      if (order.payment_status)
        timeline.push({
          at: order.created_at,
          title: `Payment ${String(order.payment_status).replace(/_/g, " ")}`,
        })
      if (order.tracking_number || order.carrier)
        timeline.push({
          at: order.created_at,
          title: "Shipped",
          detail: [order.carrier, order.tracking_number].filter(Boolean).join(" · "),
        })
      if (order.tracking_status && order.tracking_status !== order.fulfillment_status)
        timeline.push({
          at: order.created_at,
          title: "Tracking update",
          detail: String(order.tracking_status).replace(/_/g, " "),
        })
      if (String(order.status).toLowerCase() === "cancelled")
        timeline.push({ at: order.created_at, title: "Order cancelled" })

      // Contract step 8: this seller's fulfillment packages for the
      // order (persisted on the customer/parent order at payment
      // finalization; readPackagesForSellerOrder resolves the parent
      // for a checkout-split child and scopes to this seller).
      // Failure-isolated: a plan-store failure must not break the
      // detail surface. Null pre-cutover → field omitted.
      let packages: unknown = undefined
      let fulfillment: unknown = undefined
      try {
        const q = sellerQueryFnForPgClient(c as any)
        const { readPackagesForSellerOrder } = await import("@/lib/fulfillment/plan")
        packages =
          (await readPackagesForSellerOrder(q, tenant, String(sellerId), String(order.id))) ??
          undefined
        if (Array.isArray(packages) && packages.length > 0) {
          // Step 10: same one derivation as the customer surface,
          // over this seller's own packages only.
          const { deriveOrderFulfillment } = await import("@/lib/fulfillment/tracking-core")
          fulfillment = deriveOrderFulfillment(packages as { state: string }[]) ?? undefined
        }
      } catch (e) {
        console.error(
          "[seller/orders/detail] fulfillment packages read failed:",
          e instanceof Error ? e.message : e,
        )
      }

      return {
        order,
        items,
        timeline,
        ...(packages !== undefined ? { packages } : {}),
        ...(fulfillment !== undefined ? { fulfillment } : {}),
      }
    })

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error)
      return NextResponse.json({ error: (out as any).error }, { status: (out as any).status || 500 })
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: "Failed to load this order — please try again." },
      { status: 500 }
    )
  }
}

// POST /api/seller/orders/[id] — the single-order actions the detail
// surface carries (tree quick actions E.1 acknowledge, E.3 ship,
// E.5 split, E.6 cancel, E.7 update tracking). The bulk route covers the
// same transitions for lists; this is their per-order form, with the same
// scoping (the seller's own orders only, via metadata seller_id) and
// the same field vocabulary the label flow writes (fulfillment_status,
// carrier, tracking_number). Ship here records a shipment the seller
// made with their own carrier — it never invents a label or tracking
// number; buying a platform label lives in bulk ship / shipping labels.
// While operations are paused (E.8), acknowledge and ship are refused;
// cancel and update-tracking stay available.
// Body: { action: "acknowledge" | "pack" | "ship" | "deliver" | "cancel" | "update_tracking" | "split",
//         carrier?, tracking_number?, reason?,
//         items?: { item_id: string, quantity: number }[]  (split only) }
// The stage actions (pack / ship / deliver) email the customer through
// notifyCustomerStage — the customer hears about every stage, not just
// the order placement.
const SHIPPED_LIKE = ["shipped", "delivered", "fulfilled", "complete", "completed"]

// Customer stage emails for the fulfillment chain (packed / shipped /
// delivered). The admin transition route has always emailed the customer
// on ship; the seller desk — where sellers actually work their orders —
// sent nothing, so a seller-shipped order went silent. This mirrors the
// admin send exactly (same templates, same tracking URL builder, the
// sendEmail pipeline writes the communications history + the customer's
// in-app notification copy). Failure-isolated: a failed send never
// un-advances the order; the caller reports it in the response.
async function notifyCustomerStage(
  c: any,
  tenant: string,
  id: string,
  stage: "packed" | "shipped" | "delivered",
): Promise<boolean> {
  try {
    const order = await loadOrder(c, tenant, id)
    const toEmail = order?.customer_email_resolved
    if (!order || !toEmail) return false
    const items = await loadOrderItems(c, id)
    const itemNames = items.map((i: any) => String(i.product_name || i.name || "Item"))
    const firstName =
      (order.customer_name || "").split(" ")[0] || String(toEmail).split("@")[0]
    const orderNumber = id.slice(0, 8)
    const carrier = order.carrier ? String(order.carrier) : undefined
    const trackingNumber = order.tracking_number ? String(order.tracking_number) : undefined
    const common = { to: toEmail, relatedOrderId: id, tenantId: tenant }
    const res =
      stage === "packed"
        ? await sendEmail({
            ...common,
            template: "order_packed",
            subject: `Your All About Pawz order #${orderNumber} is being prepared`,
            html: orderPackedHtml({ firstName, orderNumber, itemNames }),
          })
        : stage === "shipped"
          ? await sendEmail({
              ...common,
              template: "order_shipped",
              subject: `Your All About Pawz order #${orderNumber} has shipped`,
              html: orderShippedHtml({
                firstName,
                orderNumber,
                carrier,
                trackingNumber,
                trackingUrl: trackingUrlFor(carrier, trackingNumber || ""),
                itemNames,
              }),
            })
          : await sendEmail({
              ...common,
              template: "order_delivered",
              subject: `Your All About Pawz order #${orderNumber} has been delivered`,
              html: orderDeliveredHtml({ firstName, orderNumber, carrier, trackingNumber, itemNames }),
            })
    return !!(res as any)?.ok
  } catch {
    return false
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await sellerSectionGuard("orders");
  if (denied) return denied;
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const { id } = await params
    if (!id) return NextResponse.json({ error: "Missing order id" }, { status: 400 })

    const body = await req.json().catch(() => ({}))
    const action = typeof body?.action === "string" ? body.action : ""
    if (!["acknowledge", "pack", "ship", "deliver", "cancel", "update_tracking", "split"].includes(action)) {
      return NextResponse.json({ error: "Unknown action" }, { status: 400 })
    }
    const splitItems: { item_id: string; quantity: number }[] = Array.isArray(body?.items)
      ? body.items
          .filter(
            (x: any) =>
              x && typeof x.item_id === "string" && x.item_id && Number.isFinite(Number(x.quantity)),
          )
          .map((x: any) => ({ item_id: String(x.item_id), quantity: Math.trunc(Number(x.quantity)) }))
      : []
    if (action === "split" && !splitItems.length) {
      return NextResponse.json(
        { error: "Choose at least one line item (and how many units) to move into the new order." },
        { status: 400 },
      )
    }
    const carrier = typeof body?.carrier === "string" ? body.carrier.trim().slice(0, 80) : ""
    const trackingNumber = typeof body?.tracking_number === "string" ? body.tracking_number.trim().slice(0, 120) : ""
    const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 500) : ""
    if ((action === "ship" || action === "update_tracking") && (!carrier || !trackingNumber)) {
      return NextResponse.json(
        { error: "Add the carrier and the tracking number from the shipment — both are required." },
        { status: 400 },
      )
    }
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sellerId = await getSellerId(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }

      const { rows } = await c.query(
        `SELECT id, status, fulfillment_status, carrier, tracking_number
           FROM public.commerce_orders
          WHERE id::text = $1 AND metadata->>'seller_id' = $2
          LIMIT 1`,
        [id, String(sellerId)],
      )
      const order = rows[0]
      if (!order) return { error: "Order not found", status: 404 }

      const status = String(order.status || "").toLowerCase()
      const fulfillment = String(order.fulfillment_status || "pending").toLowerCase()
      const cancelled = status === "cancelled" || fulfillment === "cancelled"
      const shipped = SHIPPED_LIKE.includes(fulfillment)

      if (action === "split") {
        return splitOrder(c, { id, sellerId: String(sellerId), tenant, cancelled, shipped, splitItems })
      }

      if (
        (action === "acknowledge" || action === "pack" || action === "ship") &&
        (await operationsPaused(c, String(sellerId)))
      ) {
        return { error: PAUSED_ERROR, status: 409 }
      }

      if (action === "acknowledge") {
        if (cancelled) return { error: "This order is cancelled — it can't be acknowledged.", status: 409 }
        if (shipped) return { error: "This order has already shipped.", status: 409 }
        if (fulfillment === "acknowledged") return { error: "This order is already acknowledged.", status: 409 }
        if (fulfillment === "packed") return { error: "This order is already packed — it's past acknowledgement.", status: 409 }
        await c.query(
          `UPDATE public.commerce_orders
              SET fulfillment_status = 'acknowledged', updated_at = now()
            WHERE id::text = $1 AND metadata->>'seller_id' = $2`,
          [id, String(sellerId)],
        )
        // Checkout-split child? Refresh the customer's parent roll-up.
        await rollupSplitParentFulfillmentSafe(sellerQueryFnForPgClient(c), id)
        return { ok: true, action, fulfillment_status: "acknowledged" }
      }

      if (action === "pack") {
        if (cancelled) return { error: "This order is cancelled — it can't be packed.", status: 409 }
        if (shipped) return { error: "This order has already shipped.", status: 409 }
        if (fulfillment === "packed") return { error: "This order is already packed.", status: 409 }
        await c.query(
          `UPDATE public.commerce_orders
              SET fulfillment_status = 'packed',
                  metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
                    'packed_at', now()::text,
                    'packed_by', 'seller'),
                  updated_at = now()
            WHERE id::text = $1 AND metadata->>'seller_id' = $2`,
          [id, String(sellerId)],
        )
        await rollupSplitParentFulfillmentSafe(sellerQueryFnForPgClient(c), id)
        const emailed = await notifyCustomerStage(c, tenant, id, "packed")
        return { ok: true, action, fulfillment_status: "packed", emailed }
      }

      if (action === "ship") {
        if (cancelled) return { error: "This order is cancelled — it can't be shipped.", status: 409 }
        if (shipped) return { error: "This order has already shipped — use Update tracking to change its details.", status: 409 }
        await c.query(
          `UPDATE public.commerce_orders
              SET fulfillment_status = 'shipped', carrier = $3, tracking_number = $4,
                  metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
                    'shipped_at', now()::text,
                    'shipped_by', 'seller'),
                  updated_at = now()
            WHERE id::text = $1 AND metadata->>'seller_id' = $2`,
          [id, String(sellerId), carrier, trackingNumber],
        )
        // Checkout-split child? Refresh the customer's parent roll-up.
        await rollupSplitParentFulfillmentSafe(sellerQueryFnForPgClient(c), id)
        const emailed = await notifyCustomerStage(c, tenant, id, "shipped")
        return { ok: true, action, fulfillment_status: "shipped", carrier, tracking_number: trackingNumber, emailed }
      }

      if (action === "deliver") {
        if (cancelled) return { error: "This order is cancelled — it can't be delivered.", status: 409 }
        if (fulfillment === "delivered") return { error: "This order is already delivered.", status: 409 }
        if (!shipped) return { error: "This order hasn't shipped yet — ship it first, then it can be marked delivered.", status: 409 }
        await c.query(
          `UPDATE public.commerce_orders
              SET fulfillment_status = 'delivered',
                  metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
                    'delivered_at', now()::text,
                    'delivered_by', 'seller'),
                  updated_at = now()
            WHERE id::text = $1 AND metadata->>'seller_id' = $2`,
          [id, String(sellerId)],
        )
        await rollupSplitParentFulfillmentSafe(sellerQueryFnForPgClient(c), id)
        const emailed = await notifyCustomerStage(c, tenant, id, "delivered")
        return { ok: true, action, fulfillment_status: "delivered", emailed }
      }

      if (action === "update_tracking") {
        if (cancelled) return { error: "This order is cancelled.", status: 409 }
        if (!shipped) return { error: "This order hasn't shipped yet — ship it first, then tracking can be updated.", status: 409 }
        await c.query(
          `UPDATE public.commerce_orders
              SET carrier = $3, tracking_number = $4, updated_at = now()
            WHERE id::text = $1 AND metadata->>'seller_id' = $2`,
          [id, String(sellerId), carrier, trackingNumber],
        )
        return { ok: true, action, carrier, tracking_number: trackingNumber }
      }

      // cancel
      if (cancelled) return { error: "This order is already cancelled.", status: 409 }
      if (shipped) return { error: "This order has already shipped — it can no longer be cancelled here.", status: 409 }
      await c.query(
        `UPDATE public.commerce_orders
            SET status = 'cancelled', fulfillment_status = 'cancelled',
                metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
                  'cancelled_by', 'seller',
                  'cancel_reason', $3::text,
                  'cancelled_at', now()::text),
                updated_at = now()
          WHERE id::text = $1 AND metadata->>'seller_id' = $2`,
        [id, String(sellerId), reason || null],
      )
      // Checkout-split child? Refresh the customer's parent roll-up.
      await rollupSplitParentFulfillmentSafe(sellerQueryFnForPgClient(c), id)
      return { ok: true, action, status: "cancelled", fulfillment_status: "cancelled" }
    })

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error)
      return NextResponse.json({ error: (out as any).error }, { status: (out as any).status || 500 })
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: "That update didn't go through — please try again." },
      { status: 500 },
    )
  }
}

// ---------------------------------------------------------------------------
// E.5 Split order — move whole line items (or part of a line's quantity)
// from this order into a NEW child order in the house order model
// (commerce_orders + commerce_order_items), so each part can be
// acknowledged, shipped, and tracked separately. The child copies the
// parent's customer / address / attribution (metadata seller_id — the
// house scoping), is linked both ways in metadata (parent.split_into,
// child.split_from), and carries NO payment identifiers: the payment
// stays on the parent, the child is a fulfillment split of it. Money is
// dollar TEXT on both tables: subtotals are recomputed exactly from the
// line items, and the parent's total drops by the child's subtotal.
// Guards: the parent must be the seller's own, unshipped and
// uncancelled, and at least one unit must stay on the parent. The whole
// split runs in one transaction on the route's client.
// ---------------------------------------------------------------------------
const moneyOf = (v: unknown): number => {
  const m = String(v ?? "").match(/[0-9]+(?:\.[0-9]+)?/)
  return m ? Number(m[0]) : 0
}
const moneyText = (template: unknown, n: number): string =>
  String(template ?? "").includes("$") ? `$${n.toFixed(2)}` : n.toFixed(2)
const round2 = (n: number) => Math.round(n * 100) / 100

async function splitOrder(
  c: any,
  args: {
    id: string
    sellerId: string
    tenant: string
    cancelled: boolean
    shipped: boolean
    splitItems: { item_id: string; quantity: number }[]
  },
): Promise<any> {
  const { id, sellerId, tenant, cancelled, shipped, splitItems } = args
  if (cancelled) return { error: "This order is cancelled — it can't be split.", status: 409 }
  if (shipped) {
    return { error: "This order has already shipped — it can no longer be split.", status: 409 }
  }
  await c.query("BEGIN")
  const rollback = async (error: string, status: number) => {
    await c.query("ROLLBACK").catch(() => {})
    return { error, status }
  }
  try {
    const or = await c.query(
      `SELECT id, tenant_id, email, customer_email, customer_id, status,
              payment_status, fulfillment_method, subtotal, total_amount,
              shipping_address, notes, metadata
         FROM public.commerce_orders
        WHERE id::text = $1 AND metadata->>'seller_id' = $2
        FOR UPDATE`,
      [id, sellerId],
    )
    const parent = or.rows[0]
    if (!parent) {
      await c.query("ROLLBACK").catch(() => {})
      return { error: "Order not found", status: 404 }
    }
    const ir = await c.query(
      `SELECT id, product_id, name, quantity, unit_price, supplier, supplier_product_id
         FROM public.commerce_order_items
        WHERE order_id::text = $1
        ORDER BY created_at ASC
        FOR UPDATE`,
      [id],
    )
    const items: any[] = ir.rows
    if (!items.length) {
      return rollback("This order has no line items recorded — there is nothing to split.", 409)
    }
    const byId = new Map<string, any>(items.map((it) => [String(it.id), it]))
    const moves: { item: any; quantity: number }[] = []
    for (const want of splitItems) {
      const item = byId.get(want.item_id)
      if (!item) return rollback("One of the chosen items isn't on this order.", 400)
      if (want.quantity < 1) return rollback("Each moved item needs a quantity of at least 1.", 400)
      if (want.quantity > Number(item.quantity || 0)) {
        return rollback(
          `You can't move more units of “${item.name || "an item"}” than the order holds.`,
          400,
        )
      }
      if (moves.some((m) => String(m.item.id) === want.item_id)) {
        return rollback("Each line item can only be chosen once.", 400)
      }
      moves.push({ item, quantity: want.quantity })
    }
    const totalUnits = items.reduce((s, it) => s + (Number(it.quantity) || 0), 0)
    const movedUnits = moves.reduce((s, m) => s + m.quantity, 0)
    if (movedUnits >= totalUnits) {
      return rollback(
        "A split has to leave at least one unit on this order — move fewer items, or keep the order whole.",
        400,
      )
    }

    const childSubtotal = round2(
      moves.reduce((s, m) => s + moneyOf(m.item.unit_price) * m.quantity, 0),
    )
    const parentSubtotal = round2(
      items.reduce((s, it) => {
        const mv = moves.find((m) => String(m.item.id) === String(it.id))
        const remaining = (Number(it.quantity) || 0) - (mv ? mv.quantity : 0)
        return s + moneyOf(it.unit_price) * remaining
      }, 0),
    )
    const parentTotalBefore = moneyOf(parent.total_amount) || moneyOf(parent.subtotal)
    const parentTotal = round2(Math.max(0, parentTotalBefore - childSubtotal))

    const childId = randomUUID()
    const parentMeta =
      parent.metadata && typeof parent.metadata === "object" ? parent.metadata : {}
    const priorSplits = Array.isArray((parentMeta as any).split_into)
      ? [...(parentMeta as any).split_into]
      : []
    const childMeta = {
      ...parentMeta,
      split_from: id,
      split_at: new Date().toISOString(),
      split_by: "seller",
    }
    delete (childMeta as any).split_into
    delete (childMeta as any).shipped_at
    delete (childMeta as any).label_purchased_at

    await c.query(
      `INSERT INTO public.commerce_orders
         (id, tenant_id, email, customer_email, customer_id, status,
          payment_status, fulfillment_status, fulfillment_method,
          subtotal, total_amount, shipping_address, notes, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', $8, $9, $10, $11, $12, $13::jsonb)`,
      [
        childId,
        parent.tenant_id || tenant,
        parent.email,
        parent.customer_email,
        parent.customer_id,
        parent.status,
        parent.payment_status,
        parent.fulfillment_method,
        moneyText(parent.subtotal ?? parent.total_amount, childSubtotal),
        moneyText(parent.total_amount ?? parent.subtotal, childSubtotal),
        parent.shipping_address,
        parent.notes,
        JSON.stringify(childMeta),
      ],
    )

    for (const m of moves) {
      await c.query(
        `INSERT INTO public.commerce_order_items
           (id, tenant_id, order_id, product_id, name, quantity, unit_price, supplier, supplier_product_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          randomUUID(),
          parent.tenant_id || tenant,
          childId,
          m.item.product_id,
          m.item.name,
          m.quantity,
          m.item.unit_price,
          m.item.supplier,
          m.item.supplier_product_id,
        ],
      )
      const remaining = (Number(m.item.quantity) || 0) - m.quantity
      if (remaining <= 0) {
        await c.query(`DELETE FROM public.commerce_order_items WHERE id::text = $1`, [
          String(m.item.id),
        ])
      } else {
        await c.query(
          `UPDATE public.commerce_order_items SET quantity = $2 WHERE id::text = $1`,
          [String(m.item.id), remaining],
        )
      }
    }

    const parentMetaNext = {
      ...parentMeta,
      split_into: [...priorSplits, childId],
      split_at: new Date().toISOString(),
    }
    await c.query(
      `UPDATE public.commerce_orders
          SET subtotal = $3, total_amount = $4, metadata = $5::jsonb, updated_at = now()
        WHERE id::text = $1 AND metadata->>'seller_id' = $2`,
      [
        id,
        sellerId,
        moneyText(parent.subtotal ?? parent.total_amount, parentSubtotal),
        moneyText(parent.total_amount ?? parent.subtotal, parentTotal),
        JSON.stringify(parentMetaNext),
      ],
    )

    // The seller_orders bridge (the platform's per-seller fulfillment
    // record) follows the split when the parent has one, so lateness and
    // the returns refund path keep working for the child.
    const br = await c.query(
      `SELECT id, order_number, customer_id, customer_name, customer_email, status
         FROM public.seller_orders
        WHERE order_id::text = $1 AND seller_id = $2::uuid AND tenant_id = $3
        LIMIT 1`,
      [id, sellerId, tenant],
    )
    if (br.rows[0]) {
      const b = br.rows[0]
      await c
        .query(
          `INSERT INTO public.seller_orders
             (tenant_id, seller_id, order_id, order_number, customer_id,
              customer_name, customer_email, status, subtotal, total)
           VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $9)`,
          [
            tenant,
            sellerId,
            childId,
            `${String(b.order_number)}-S${childId.slice(0, 4).toUpperCase()}`,
            b.customer_id,
            b.customer_name,
            b.customer_email,
            b.status,
            childSubtotal,
          ],
        )
        .catch((e: Error) =>
          console.error("[seller/orders split] bridge insert failed (non-fatal):", e.message),
        )
    }

    await logOrderEvent(c, tenant, id, "order_split", String(parent.status || ""), String(parent.status || ""), {
      child_order_id: childId,
      moved_items: moves.map((m) => ({
        item_id: String(m.item.id),
        name: m.item.name,
        quantity: m.quantity,
      })),
      child_subtotal: childSubtotal,
      via: "seller_portal",
    })
    await c.query("COMMIT")
    return {
      ok: true,
      action: "split",
      child_order_id: childId,
      child_subtotal: childSubtotal,
      parent_subtotal: parentSubtotal,
    }
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {})
    throw e
  }
}
