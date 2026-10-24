import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import { sellerSectionGuard } from "@/lib/sellers/api-context"
import {
  existingOrderLabel,
  loadOrder,
  logOrderEvent,
  parseShipTo,
} from "@/lib/orders/lifecycle"
import { getShippingSettings } from "@/lib/shipping/settings"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

async function authedEmail(): Promise<string | null> {
  const store = await cookies()
  const payload = verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value)
  return payload ? ((payload as any).email || "") : null
}

async function getSellerId(c: any, tenant: string, email: string) {
  const r = await c.query(
    `SELECT id FROM public.sellers WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1`,
    [tenant, email],
  )
  return r.rows[0]?.id || null
}

// The seller-scoped twin of the admin label flow (Admin → Orders → label):
// same assembly — loadOrder, the double-buy guard, parseShipTo, the
// platform shipping settings, shippoBuyLabel / the USPS client, persist
// only a real label — scoped to the signed-in seller's own orders and
// writing BOTH label records: commerce_shipping_labels (the order's
// record, what Admin reads) and seller_shipping_labels (the seller's
// Shipping → Labels page). Before this route existed, label buying was
// admin-only even though the seller order page directed sellers to buy
// platform labels; a seller could only record a shipment made with
// their own carrier.

// GET /api/seller/orders/[id]/label?weight_lb=2 — rate estimates for the
// order's ship-to (the Shipping estimate step of the fulfillment chain).
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await sellerSectionGuard("orders")
  if (denied) return denied
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const { id } = await params
    if (!id) return NextResponse.json({ error: "Missing order id" }, { status: 400 })
    const tenant = TENANT_ID()
    const weightLb = Math.max(0.1, Number(req.nextUrl.searchParams.get("weight_lb")) || 2)

    // DB work first (ownership + the order's ship-to); the provider call
    // runs OUTSIDE withPg on purpose — a provider refusal (return
    // address unset, carrier validation) must surface as itself, not
    // be swallowed by the pg wrapper into "Database unavailable".
    const scoped = await withPg(async (c) => {
      const sellerId = await getSellerId(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 as const }
      const { rows } = await c.query(
        `SELECT id FROM public.commerce_orders
          WHERE id::text = $1 AND metadata->>'seller_id' = $2 LIMIT 1`,
        [id, String(sellerId)],
      )
      if (!rows.length) return { error: "Order not found", status: 404 as const }
      const order = await loadOrder(c, tenant, id)
      const fallbackName = order?.customer_name || order?.customer_email_resolved || "Customer"
      const to = parseShipTo(order?.shipping_address, fallbackName)
      if (!to || !to.zip) {
        return {
          error: "no_shipping_address",
          message: "This order has no usable shipping address (a ZIP is required) — cannot estimate rates.",
          status: 400 as const,
        }
      }
      return { sellerId: String(sellerId), to }
    })
    if (!scoped) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((scoped as any).error)
      return NextResponse.json(
        { error: (scoped as any).error, message: (scoped as any).message },
        { status: (scoped as any).status || 500 },
      )
    const { sellerId, to } = scoped as any
    const { shippoRates } = await import("@/lib/shippo")
    const rates = await shippoRates({ toZip: to.zip, weightLb, tenantId: tenant, sellerId })
    return NextResponse.json({
      ok: true,
      orderId: id,
      weightLb,
      shipTo: { city: to.city, state: to.state, zip: to.zip },
      rates,
    })
  } catch (e: any) {
    const msg = String(e?.message || "")
    if (msg === "shippo_not_configured") {
      return NextResponse.json(
        { error: "shippo_not_configured", message: "Shipping is not configured — set a Shippo API key in Admin → Settings → Shipping." },
        { status: 503 },
      )
    }
    if (e?.name === "ReturnAddressError" || msg.startsWith("Return address")) {
      return NextResponse.json({ error: "return_address_not_set", message: msg }, { status: 422 })
    }
    return NextResponse.json({ error: "Rates are unavailable for this order right now." }, { status: 502 })
  }
}

// POST /api/seller/orders/[id]/label — buy a REAL carrier label from the
// seller's order screen. Body: { provider?: "shippo" | "usps", weight_lb?, replace? }
// Same rules as the admin flow: an already-labeled order is refused with
// 409 unless replace: true; a simulated/failed purchase saves NOTHING.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await sellerSectionGuard("orders")
  if (denied) return denied
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const { id } = await params
    if (!id) return NextResponse.json({ error: "Missing order id" }, { status: 400 })
    const tenant = TENANT_ID()
    const body = await req.json().catch(() => ({}))
    const weightLb = Math.max(0.1, Number(body?.weight_lb) || 2)

    const scoped = await withPg(async (c) => {
      const sellerId = await getSellerId(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 as const }
      const { rows } = await c.query(
        `SELECT id FROM public.commerce_orders
          WHERE id::text = $1 AND metadata->>'seller_id' = $2 LIMIT 1`,
        [id, String(sellerId)],
      )
      if (!rows.length) return { error: "Order not found", status: 404 as const }
      const order = await loadOrder(c, tenant, id)
      return { sellerId: String(sellerId), order }
    })
    if (!scoped) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((scoped as any).error)
      return NextResponse.json({ error: (scoped as any).error }, { status: (scoped as any).status || 500 })
    const { sellerId, order } = scoped as any
    if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 })

    const replace = body?.replace === true
    const existingLabel = existingOrderLabel(order)
    if (existingLabel && !replace) {
      return NextResponse.json(
        {
          error: "order_already_labeled",
          message: `This order already has a ${existingLabel.carrier || "carrier"} label (tracking ${existingLabel.trackingNumber}). Buying another label would replace it — pass replace: true to buy a replacement label deliberately.`,
          carrier: existingLabel.carrier,
          trackingNumber: existingLabel.trackingNumber,
        },
        { status: 409 },
      )
    }

    const fallbackName = order.customer_name || order.customer_email_resolved || "Customer"
    const to = parseShipTo(order.shipping_address, fallbackName)
    if (!to || !to.zip) {
      return NextResponse.json(
        {
          error: "no_shipping_address",
          message: "This order has no usable shipping address (a ZIP is required) — cannot purchase a label.",
        },
        { status: 400 },
      )
    }

    const settings = await getShippingSettings()
    const requested = String(body?.provider || "").toLowerCase()
    const provider: "shippo" | "usps" =
      requested === "usps" || requested === "shippo" ? requested : settings.defaultProvider

    let label: {
      labelUrl: string
      trackingNumber: string
      trackingUrl?: string
      provider: string
      service: string
      rateCents: number
      testMode?: boolean
    }
    try {
      if (provider === "usps") {
        const { createShippingLabel } = await import("@/lib/shipping/usps-client")
        const usps = await createShippingLabel({
          toName: to.name,
          toAddress1: to.street1,
          toCity: to.city,
          toState: to.state,
          toZIP: to.zip,
          weight: Math.round(weightLb * 16),
          orderId: id,
        })
        if (!usps) {
          return NextResponse.json(
            { error: "usps_not_configured", message: "USPS is not configured — add USPS API credentials in Admin → Settings → Shipping." },
            { status: 503 },
          )
        }
        if ((usps as any).simulated) {
          return NextResponse.json(
            { error: "label_unavailable", message: "USPS could not issue a real label for this order. Nothing was saved." },
            { status: 422 },
          )
        }
        label = {
          labelUrl: usps.labelUrl,
          trackingNumber: usps.trackingNumber,
          provider: "USPS",
          service: usps.mailClass,
          rateCents: Math.round(Number(usps.postage || 0) * 100),
        }
      } else {
        const { shippoBuyLabel } = await import("@/lib/shippo")
        const s = await shippoBuyLabel({
          to: { ...to, email: order.customer_email_resolved || undefined },
          weightLb,
          orderId: id,
        })
        label = {
          labelUrl: s.labelUrl,
          trackingNumber: s.trackingNumber,
          trackingUrl: s.trackingUrl,
          provider: s.provider,
          service: s.service,
          rateCents: s.rateCents,
          testMode: s.testMode,
        }
      }
    } catch (e: any) {
      const msg = String(e?.message || "")
      if (msg === "shippo_not_configured") {
        return NextResponse.json(
          { error: "shippo_not_configured", message: "Shipping is not configured — set a Shippo API key in Admin → Settings → Shipping." },
          { status: 503 },
        )
      }
      if (e?.name === "ReturnAddressError" || msg.startsWith("Return address")) {
        return NextResponse.json({ error: "return_address_not_set", message: msg }, { status: 422 })
      }
      return NextResponse.json({ error: msg || "label purchase failed" }, { status: 502 })
    }

    // Persist ONLY the real label: tracking + carrier on the order, both
    // label records, and the fulfillment event.
    await withPg(async (c) => {
      await c.query(
        `UPDATE public.commerce_orders
            SET tracking_number = $2, carrier = $3,
                metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
                  'label_purchased_at', now()::text,
                  'label_provider', $4::text,
                  'label_test_mode', $5::boolean,
                  'label_by', 'seller'),
                updated_at = now()
          WHERE id::text = $1 AND metadata->>'seller_id' = $6`,
        [id, label.trackingNumber, label.provider, label.provider, !!label.testMode, sellerId],
      )
      await c
        .query(
          `INSERT INTO public.commerce_shipping_labels
             (tenant_id, carrier, tracking_number, label_type, label_uri, postage_amount, created_at)
           VALUES ($1, $2, $3, 'shipping', $4, $5, now())`,
          [tenant, label.provider, label.trackingNumber, label.labelUrl || null, label.rateCents / 100],
        )
        .catch((e: any) => console.error("[seller/label] commerce label row insert failed (non-fatal):", e?.message || e))
      await logOrderEvent(c, tenant, id, "label_purchased",
        String(order.fulfillment_status || "pending"), String(order.fulfillment_status || "pending"),
        {
          carrier: label.provider, trackingNumber: label.trackingNumber,
          service: label.service, rateCents: label.rateCents, testMode: !!label.testMode,
          boughtBy: "seller",
          ...(existingLabel
            ? { replaced: true, replacedCarrier: existingLabel.carrier, replacedTrackingNumber: existingLabel.trackingNumber }
            : {}),
        })
    })

    // The seller's own label record, in its OWN transaction: its
    // order_id FKs to the seller_orders BRIDGE row (not the commerce
    // order), and a failure here must never roll back the order stamp
    // above — inside one transaction a caught JS error still leaves
    // Postgres in an aborted state that discards the whole commit
    // (the first live purchase proved exactly that).
    await withPg(async (c) => {
      const bridge = await c.query(
        `SELECT id::text AS id FROM public.seller_orders
          WHERE order_id::text = $1 AND seller_id = $2::uuid AND tenant_id = $3
          LIMIT 1`,
        [id, sellerId, tenant],
      )
      const bridgeId = bridge.rows[0]?.id
      if (!bridgeId) return
      await c.query(
        `INSERT INTO public.seller_shipping_labels
           (tenant_id, seller_id, order_id, tracking_number, carrier, provider, label_url, cost, status)
         VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, 'active')`,
        [tenant, sellerId, bridgeId, label.trackingNumber, label.provider, label.provider, label.labelUrl || null, label.rateCents / 100],
      )
    }).catch((e: any) => console.error("[seller/label] seller label row insert failed (non-fatal):", e?.message || e))

    return NextResponse.json({ ok: true, orderId: id, label })
  } catch (e) {
    return NextResponse.json({ error: "That label purchase didn't go through — please try again." }, { status: 500 })
  }
}
