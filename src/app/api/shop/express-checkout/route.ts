import { NextRequest, NextResponse } from "next/server"
import Stripe from "stripe"
import { repo } from "@/lib/repo"
import { AFFILIATE_COOKIE } from "@/lib/affiliate"
import { callbackBase } from "@/lib/site-url"
import { pgQuery, pgQueryStrict } from "@/lib/pg"
import { sessionForSiteFlow } from "@/lib/portal-session-scope"
import { attributeCommerceOrder } from "@/lib/sellers/attribution"
import { buildDestinationChargeIntentPayload } from "@/lib/stripe-connect-payloads"
import {
  resolveSellerDestinationCharge,
  stampDestinationChargeOnOrder,
  type SellerDestinationCharge,
} from "@/lib/sellers/connect"

// POST /api/shop/express-checkout
// Body: { productId, quantity?, plan?: "once" | "reship" }
//
// Creates a Stripe PaymentIntent for a SINGLE product purchase via the
// Express Checkout Element (Apple Pay / Google Pay / Link wallet buttons).
//
// Flow:
//   1. Auth gate — same owner ruling as /api/shop/checkout: no anonymous
//      checkout. 401 when signed out; the client redirects to sign-in.
//   2. Server-side product + price verification (client prices are NEVER
//      trusted). Same enterprise query as the checkout route.
//   3. Writes commerce_orders + commerce_order_items as pending/unpaid
//      (defense in depth — the order exists even if the webhook is delayed).
//   4. Creates a PaymentIntent with metadata.flow_type='shop' so the
//      payment_intent.succeeded webhook routes it through the SAME mark-paid
//      path as checkout.session.completed (ledger, inventory, receipt, GL).
//   5. Returns { clientSecret, orderId }.
//
// The client confirms the PaymentIntent via stripe.confirmPayment() after
// the wallet sheet's onConfirm event.

let _stripe: Stripe | null = null
function getStripe(): Stripe {
  if (!_stripe) _stripe = new Stripe(process.env.STRIPE_SECRET_KEY!)
  return _stripe
}

const TENANT_ID = process.env.SUPABASE_TENANT_ID || "b2a3b20c-9816-5518-92db-f9395c063acd"
const MAX_QTY = 10

// Site-wide Reship program config (mirrors src/lib/shop/taxonomy-db.ts RESHIP).
const RESHIP = { firstOrderPct: 35, firstOrderCapCents: 2000 }

const fmt = (cents: number) => `$${(cents / 100).toFixed(2)}`

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))

  // ---- 0. Identity — session OR guest email (Jaizon 2026-10-21:
  //    quick checkout is guest checkout; the modal's design promises it.
  //    The bag checkout route keeps its sign-in gate; this single-item
  //    quick surface takes the email the buyer types (or the wallet
  //    provides) when there is no session.) ----
  const { user } = await sessionForSiteFlow()
  const guestEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : ""
  if (!user && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail)) {
    return NextResponse.json({ error: "An email is required to check out." }, { status: 401 })
  }

  const productId = String(body.productId || "")
  const quantity = Math.max(1, Math.min(MAX_QTY, Number(body.quantity) || 1))
  const plan = body.plan === "reship" ? "reship" : "once"

  if (!productId) {
    return NextResponse.json({ error: "productId is required." }, { status: 400 })
  }
  if (!process.env.STRIPE_SECRET_KEY) {
    return NextResponse.json(
      { error: "Payments are not configured yet. Set STRIPE_SECRET_KEY to enable express checkout." },
      { status: 503 },
    )
  }

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (!isUuid.test(productId)) {
    return NextResponse.json({ error: "Invalid product id." }, { status: 400 })
  }

  try {
    // ---- 1. Server-side price verification (feed catalog first) ----
    const rows = await pgQueryStrict<Record<string, unknown>>(
      `SELECT ep.id::text AS id, ci.name AS name,
              COALESCE(cp.price, es.unit_price) AS price,
              COALESCE((ep.metadata->>'autoship_eligible')::bool, false) AS reship_eligible
         FROM erp_products ep
         JOIN erp_product_skus es ON es.product_id = ep.id AND es.is_active = true
         JOIN commerce_catalog_items ci ON ci.sku_id = es.id
           AND ci.active = true AND ci.ecommerce_enabled = true AND ci.sellable = true
         LEFT JOIN commerce_prices cp ON cp.catalog_item_id = ci.id
           AND cp.price_list_id = (SELECT id FROM commerce_price_lists WHERE tenant_id = ci.tenant_id AND code = 'RETAIL' AND active LIMIT 1)
           AND (cp.valid_to IS NULL OR cp.valid_to >= now())
        WHERE ep.id = $1::uuid AND ep.is_active = true
        ORDER BY COALESCE(cp.price, es.unit_price) ASC
        LIMIT 1`,
      [productId],
    )
    // Ci-space fallback: the legacy PDP's buy box identifies products by
    // commerce_catalog_items id, not erp_products id — the canonical
    // listing record itself, or one of its CJ variant records (inactive
    // as standalone listings by design; resolvable at its own price only
    // while the family has a live canonical listing — the same rule as
    // the family-variant bridge in lib/shop/checkout-lines).
    const ciRows = rows.length
      ? []
      : await pgQueryStrict<Record<string, unknown>>(
          `SELECT ci.id::text AS id, ci.name AS name,
                  COALESCE(cp.price, es.unit_price) AS price,
                  COALESCE((epx.metadata->>'autoship_eligible')::bool, false) AS reship_eligible
             FROM commerce_catalog_items ci
             JOIN erp_product_skus es ON es.id = ci.sku_id AND es.is_active = true
             LEFT JOIN erp_products epx ON epx.id = es.product_id
             LEFT JOIN commerce_prices cp ON cp.catalog_item_id = ci.id
               AND cp.price_list_id = (SELECT id FROM commerce_price_lists WHERE tenant_id = ci.tenant_id AND code = 'RETAIL' AND active LIMIT 1)
               AND (cp.valid_to IS NULL OR cp.valid_to >= now())
            WHERE ci.id = $1::uuid
              AND ( (ci.active = true AND ci.ecommerce_enabled = true AND ci.sellable = true)
                    OR ( ci.metadata->>'cj_pid' IS NOT NULL
                         AND EXISTS (SELECT 1 FROM commerce_catalog_items sib
                                      WHERE sib.tenant_id = ci.tenant_id
                                        AND sib.metadata->>'cj_pid' = ci.metadata->>'cj_pid'
                                        AND sib.active = true AND sib.ecommerce_enabled = true AND sib.sellable = true) ) )
            LIMIT 1`,
          [productId],
        )
    const row = rows[0] ?? ciRows[0]
    if (!row) {
      return NextResponse.json({ error: "This product is no longer available." }, { status: 404 })
    }
    const fp = Number(row.price)
    const baseCents = Number.isFinite(fp) && fp > 0 ? Math.round(fp * 100) : null
    if (baseCents == null) {
      return NextResponse.json({ error: "This product is not available for online purchase yet." }, { status: 400 })
    }
    const name = String(row.name ?? "Item")
    const reshipEligible = row.reship_eligible === true

    // ---- 2. Apply Reship first-order discount server-side ----
    let unitCents = baseCents
    if (plan === "reship" && reshipEligible) {
      const discount = Math.min(Math.round((baseCents * RESHIP.firstOrderPct) / 100), RESHIP.firstOrderCapCents)
      unitCents = Math.max(0, baseCents - discount)
    }
    const amountCents = unitCents * quantity
    if (amountCents <= 0) {
      return NextResponse.json({ error: "Invalid amount." }, { status: 400 })
    }

    // ---- 3. Resolve customer + write pending order (defense in depth) ----
    const sessionEmail = String(user?.email || guestEmail || "").toLowerCase()
    const all = (await repo.list("customers").catch(() => [])) as any[]
    const customer =
      all.find(
        (c: any) =>
          String(c.email || "").toLowerCase() === sessionEmail ||
          (user?.authUserId ? c.userId === user.authUserId : false),
      ) || null
    const email = sessionEmail

    const orderItems = [
      { productId, name, quantity, unitPrice: fmt(unitCents) },
    ]
    const commerceOrderId = crypto.randomUUID()
    const commerceOrder = (await repo.create("commerce_orders", {
      id: commerceOrderId,
      tenant_id: TENANT_ID,
      customer_id: customer?.id || null,
      customer_email: email.toLowerCase(),
      email: email.toLowerCase(),
      subtotal: fmt(amountCents),
      total_amount: fmt(amountCents),
      status: "pending",
      payment_status: "unpaid",
      fulfillment_status: "pending",
      fulfillment_method: "ship",
      metadata: {
        flow_type: "shop",
        source: "express_checkout",
        plan,
        cart_items: orderItems,
      },
    } as any)) as any

    if (commerceOrder?.id) {
      for (const oi of orderItems) {
        try {
          await repo.create("commerce_order_items", {
            id: crypto.randomUUID(),
            tenant_id: TENANT_ID,
            order_id: commerceOrder.id,
            product_id: oi.productId,
            name: oi.name,
            quantity: oi.quantity,
            unit_price: oi.unitPrice,
          } as any)
        } catch (e: any) {
          console.error("[shop/express-checkout] commerce_order_items insert failed:", e?.message)
        }
      }
    }

    // ---- 3b. Seller attribution (tree §5) — same writer as the shop
    // checkout: stamp the order (metadata.seller_id + seller_orders
    // bridge row) when the product belongs to exactly one seller.
    // Failure-isolated: attribution never breaks express checkout.
    // pgQueryStrict (not pgQuery — see the shop checkout note): the
    // writer must never fail silently into a "no seller" result. ----
    let attributedSellerId: string | null = null
    if (commerceOrder?.id) {
      try {
        const attr = await attributeCommerceOrder(
          (sql, params) => pgQueryStrict<Record<string, unknown>>(sql, params),
          {
            tenantId: TENANT_ID,
            orderId: String(commerceOrder.id),
            productIds: [productId],
            customerName:
              [customer?.firstName, customer?.lastName].filter(Boolean).join(" ").trim() || null,
          },
        )
        if (attr.attributed) attributedSellerId = attr.sellerId
      } catch (e: any) {
        console.error("[shop/express-checkout] seller attribution failed:", e?.message)
      }
    }

    // ---- 3c. DESTINATION CHARGE (BL-1 — the decided money model): ----
    // ---- when this single product belongs to ONE third-party seller
    // ---- with a charges-enabled Connect account, the PaymentIntent is
    // ---- a destination charge built by the payload library (fee =
    // ---- the payments layer's referral fee, resolved the accrual
    // ---- engine's own way; net transfers to the seller at charge
    // ---- time, locked by its payout-delay window). Otherwise today's
    // ---- direct charge stands and the collect-then-transfer leg
    // ---- carries the money. Failure-isolated, like attribution.  ----
    let destinationCharge: SellerDestinationCharge | null = null
    if (commerceOrder?.id && attributedSellerId && amountCents > 0) {
      try {
        const pgc = {
          query: async (sql: string, params?: unknown[]) => ({
            rows: await pgQueryStrict<Record<string, unknown>>(sql, params ?? []),
          }),
        }
        destinationCharge = await resolveSellerDestinationCharge(pgc as any, {
          tenantId: TENANT_ID,
          sellerId: attributedSellerId,
          amountCents,
        })
      } catch (e: any) {
        console.error("[shop/express-checkout] destination charge resolution failed:", e?.message)
        destinationCharge = null
      }
    }
    const destIntent = destinationCharge
      ? buildDestinationChargeIntentPayload({
          amountCents,
          applicationFeeCents: destinationCharge.applicationFeeCents,
          destinationAccountId: destinationCharge.destinationAccountId,
          tenantId: TENANT_ID,
          sellerId: destinationCharge.sellerId,
          orderId: String(commerceOrder?.id || commerceOrderId),
          description: `${name} × ${quantity} — All About Pawz`,
        })
      : null

    // ---- 4. PaymentIntent (automatic payment methods; wallets handled ----
    // ----     client-side by the Express Checkout Element)             ----
    const origin = callbackBase(req)
    const paymentIntent = await getStripe().paymentIntents.create({
      amount: amountCents,
      currency: "usd",
      // Prices are tax-inclusive on this account (same as checkout route).
      automatic_payment_methods: { enabled: true, allow_redirects: "never" },
      ...(customer?.stripeCustomerId
        ? { customer: customer.stripeCustomerId }
        : { receipt_email: email || undefined }),
      ...(destIntent
        ? {
            application_fee_amount: destIntent.application_fee_amount,
            transfer_data: destIntent.transfer_data,
          }
        : {}),
      description: destIntent?.description || `${name} × ${quantity} — All About Pawz`,
      metadata: {
        flow_type: "shop",
        source: "express_checkout",
        commerceOrderId: commerceOrder?.id || commerceOrderId,
        orderId: commerceOrder?.id || commerceOrderId,
        customerId: customer?.id || "",
        customer_email: email.toLowerCase(),
        customer_name: [customer?.firstName, customer?.lastName].filter(Boolean).join(" ").trim(),
        deliveryMethod: "ship",
        plan,
        cart_items: JSON.stringify(orderItems),
        // Affiliate attribution (BL-4): /r/[code] cookie → metadata;
        // the webhook's conversion writer resolves it when paid.
        affiliate_code: req.cookies.get(AFFILIATE_COOKIE)?.value || "",
        // The payload library's PI metadata contract — the webhook's
        // destination-stamp backfill keys on it.
        ...(destIntent ? destIntent.metadata : {}),
      },
    })

    // Persist the PaymentIntent id back onto the order row.
    if (commerceOrder?.id) {
      await repo.update("commerce_orders", commerceOrder.id, {
        stripe_payment_intent_id: paymentIntent.id,
      } as any).catch(() => {})
    }

    // Record the destination charge on the order (BL-1): the accrual
    // engine's contract — a stamped order's net already moved at
    // charge time, so accrual records it without creating a payout.
    // Failure-isolated: the webhook backfill re-derives it from the
    // PaymentIntent at paid time if this write didn't land.
    if (commerceOrder?.id && destinationCharge) {
      try {
        const pgc = {
          query: async (sql: string, params?: unknown[]) => ({
            rows: await pgQueryStrict<Record<string, unknown>>(sql, params ?? []),
          }),
        }
        await stampDestinationChargeOnOrder(pgc as any, {
          tenantId: TENANT_ID,
          orderId: String(commerceOrder.id),
          sellerId: destinationCharge.sellerId,
          stripeAccountId: destinationCharge.destinationAccountId,
          applicationFeeCents: destinationCharge.applicationFeeCents,
        })
      } catch (e: any) {
        console.error("[shop/express-checkout] destination charge stamp failed:", e?.message)
      }
    }

    return NextResponse.json({
      clientSecret: paymentIntent.client_secret,
      orderId: commerceOrder?.id || commerceOrderId,
      amountCents,
      successUrl: `${origin}/shop?checkout=success&order_id=${commerceOrder?.id || commerceOrderId}`,
    })
  } catch (e: any) {
    console.error("[shop/express-checkout] failed:", e?.message)
    return NextResponse.json(
      { error: "Could not start express checkout. Please try again." },
      { status: 500 },
    )
  }
}
