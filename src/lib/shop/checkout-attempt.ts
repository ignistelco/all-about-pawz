import "server-only"

// ---------------------------------------------------------------------------
// shop/checkout-attempt.ts — the payment-attempt pipeline for the
// custom checkout page (Marketplace Closed-Loop Contract, addendum
// steps 3 + 6).
//
// An ATTEMPT is one commerce_orders row + one Stripe PaymentIntent,
// locked to one server-canonical quote revision:
//
//   SECURE INIT (step 3): the client presents only an opaque flow —
//   its cart inputs + the quote revision it was shown. The server
//   recomputes the quote from those inputs; a revision mismatch is a
//   409 with the fresh quote attached (the refresh path). Ownership
//   is the session user when signed in, else a guest scope token —
//   a random value held ONLY in an httpOnly cookie, stored on the
//   order as its SHA-256 hash. The client secret is returned ONLY in
//   this route's JSON body to the verified owner; it never appears
//   in a URL, a log line, or an analytics payload.
//
//   IDEMPOTENCY (step 6): init for (owner scope, quote revision)
//   RETRIEVES the open attempt instead of minting a second order /
//   PaymentIntent — a second tab, a retry, or a double-click can
//   never create a parallel charge path. When the shopper's inputs
//   change, the new revision creates a new attempt and the previous
//   one is superseded (its PaymentIntent cancelled, best-effort).
//
//   FULFILLMENT SNAPSHOTS: the accepted quote — per-line seller,
//   per-group origin + parcel + chosen service level — is persisted
//   into the order's metadata at creation (fulfillment_snapshot), so
//   fulfillment (contract step 7's worker) reads the snapshot, never
//   mutable product records. The canonical payment-attempt↔order
//   association is the persisted commerce_orders
//   .stripe_payment_intent_id column (plus the flow metadata the
//   existing webhook resolves by — that handler is NOT changed by
//   this build).
//
// The order-writing pipeline mirrors /api/shop/checkout/intent (the
// unified route that keeps serving the PDP buy box + quick-checkout
// modal, untouched): same line resolution, discount + gift-card
// semantics, attribution/split writers, destination-charge rule,
// redemption counting, and alerts — with rated shipping from the
// quote in place of the baked-in $0, and the PaymentIntent's method
// set pinned to card + Link (owner ruling; wallets ride the card
// rails — see the create call below).
// ---------------------------------------------------------------------------

import { createHash, randomBytes } from "node:crypto"
import type { NextRequest } from "next/server"
import Stripe from "stripe"
import { repo } from "@/lib/repo"
import { AFFILIATE_COOKIE } from "@/lib/affiliate"
import { cartItemsMetadata } from "@/lib/checkout/cart-metadata"
import { pgQueryStrict } from "@/lib/pg"
import { buildCheckoutQuote, type CheckoutQuoteInput } from "@/lib/shop/checkout-quote"
import type { CheckoutQuote } from "@/lib/shop/checkout-quote-core"
import { attemptDecisionFor } from "@/lib/shop/checkout-quote-core"
import { destinationTaxHoldbackCents } from "@/lib/shop/checkout-tax-core"
import { ATTEMPT_TTL_MS, stateFromPaymentIntentStatus, type CheckoutState } from "@/lib/shop/checkout-state"
import { recordShopRedemption } from "@/lib/shop/promo"
import { sendOrderReceipt } from "@/lib/email"
import { redeemGiftCardForOrder } from "@/lib/gift-cards"
import { finalizeQuickOrderPaid } from "@/lib/shop/quick-order"
import { attributeCommerceOrder } from "@/lib/sellers/attribution"
import { splitCommerceOrderBySeller } from "@/lib/sellers/order-split"
import { buildDestinationChargeIntentPayload } from "@/lib/stripe-connect-payloads"
import {
  resolveSellerDestinationCharge,
  stampDestinationChargeOnOrder,
  type SellerDestinationCharge,
} from "@/lib/sellers/connect"
import { sessionForSiteFlow } from "@/lib/portal-session-scope"
import { ensureStripeCustomerForRecord } from "@/lib/stripe-customer"
import { resolveTenantId } from "@/lib/tenant-id"

const TENANT_ID = resolveTenantId()
export const CHECKOUT_SCOPE_COOKIE = "aapawz_checkout_scope"

let _stripe: Stripe | null = null
function getStripe(): Stripe {
  if (!_stripe) _stripe = new Stripe(process.env.STRIPE_SECRET_KEY!)
  return _stripe
}

const fmt = (cents: number) => `$${(cents / 100).toFixed(2)}`

// --- Ownership scope ---------------------------------------------------------

/** The guest scope token is random; only its hash is ever stored. */
export function hashScopeToken(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

export type OwnerScope = {
  /** "user:<authUserId>" or "guest:<sha256(token)>" — stored on the
   *  order and compared verbatim on every later read. */
  scope: string
  /** Set when this request minted a fresh guest token — the route
   *  must set it as an httpOnly cookie on the response. */
  mintedToken: string | null
  user: { authUserId?: string; email?: string } | null
}

/** Resolve who owns this checkout flow. GUEST CHECKOUT WORKS: no
 *  session is required (the sign-in gate on /api/shop/checkout is a
 *  property of that hosted-session route and is deliberately NOT
 *  carried into this payment path). A signed-in session wins when
 *  present. */
export async function resolveOwnerScope(req: NextRequest): Promise<OwnerScope> {
  const { user } = await sessionForSiteFlow().catch(() => ({ user: null }))
  if (user?.authUserId) {
    return { scope: `user:${user.authUserId}`, mintedToken: null, user }
  }
  if (user?.email) {
    return { scope: `user:email:${String(user.email).toLowerCase()}`, mintedToken: null, user }
  }
  const existing = req.cookies.get(CHECKOUT_SCOPE_COOKIE)?.value
  if (existing && existing.length >= 32) {
    return { scope: `guest:${hashScopeToken(existing)}`, mintedToken: null, user: null }
  }
  const token = randomBytes(32).toString("base64url")
  return { scope: `guest:${hashScopeToken(token)}`, mintedToken: token, user: null }
}

/** Does this scope own this order? Exact scope match — the cookie
 *  token (hashed) or the session identity that created the attempt. */
export function scopeOwnsOrder(orderMetadata: unknown, scope: string): boolean {
  const m = (orderMetadata || {}) as { checkout?: { owner_scope?: string } }
  return !!m.checkout?.owner_scope && m.checkout.owner_scope === scope
}

// --- Attempt lookup ----------------------------------------------------------

type AttemptRow = {
  id: string
  stripe_payment_intent_id: string | null
  metadata: Record<string, unknown> | null
  payment_status: string | null
}

async function findAttempts(scope: string): Promise<AttemptRow[]> {
  return pgQueryStrict<AttemptRow>(
    `SELECT id::text AS id, stripe_payment_intent_id, metadata, payment_status
       FROM public.commerce_orders
      WHERE tenant_id = $1
        AND metadata->'checkout'->>'owner_scope' = $2
        AND payment_status = 'unpaid'
      ORDER BY created_at DESC
      LIMIT 5`,
    [TENANT_ID, scope],
  ).catch(() => [])
}

async function loadOrder(orderId: string): Promise<AttemptRow | null> {
  const rows = await pgQueryStrict<AttemptRow>(
    `SELECT id::text AS id, stripe_payment_intent_id, metadata, payment_status,
            customer_email, total_amount
       FROM public.commerce_orders WHERE id = $1 LIMIT 1`,
    [orderId],
  ).catch(() => [])
  return rows[0] ?? null
}

/** The order email for a request: a valid body email wins; the
 *  session's email is the fallback (the intent route's rule). */
function sessionEmailFor(body: Record<string, unknown>, owner: OwnerScope): string {
  return (
    (typeof body?.email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())
      ? body.email.trim()
      : "") || String(owner.user?.email || "")
  ).toLowerCase()
}

/** Contract step 8 on the no-Stripe path: persist the fulfillment
 *  plan for a paid gift-card-only order. No Stripe event ever fires
 *  for these orders, so the webhook's finalization step (handlers.ts
 *  2d) never sees them — this finalize is their finalization. Seller
 *  attribution/split ran at order creation here, so the seller
 *  orders the plan names already exist. Idempotent (plan creation
 *  keys on order + group identity) and failure-isolated: a plan
 *  failure must not strand a completed gift-card payment, and a
 *  later finalize call re-converges it. */
async function ensurePlanForGiftCardOrder(orderId: string): Promise<void> {
  try {
    const { ensureFulfillmentPlan } = await import("@/lib/fulfillment/plan")
    const { pgQuery } = await import("@/lib/pg")
    await ensureFulfillmentPlan(
      async (sql, params) =>
        (await pgQuery(sql, params as any[])) as Record<string, unknown>[],
      { tenantId: TENANT_ID, orderId },
    )
  } catch (e: any) {
    console.error("[shop/checkout] fulfillment plan failed:", e?.message)
  }
}

/** Contract step 11 on the no-Stripe path: record the order's
 *  per-seller settlements (and execute any that are due immediately)
 *  for a paid gift-card-only order — the sellers are owed their
 *  shares even though no card payment exists; the platform pays
 *  from the gift-card liability it already holds. Same idempotency
 *  and failure isolation as the plan convergence above; the
 *  webhook's step 2e is the twin of this call. */
async function ensureSettlementsForGiftCardOrder(orderId: string): Promise<void> {
  try {
    const { recordOrderSettlements, executeDueSettlements } = await import(
      "@/lib/settlement/settlement"
    )
    const { pgQuery } = await import("@/lib/pg")
    const client = {
      query: async (text: string, params?: unknown[]) => ({
        rows: await pgQuery(text, params as any[]),
      }),
    }
    const rec = await recordOrderSettlements(client as any, {
      tenantId: TENANT_ID,
      orderId,
    })
    if (rec.available && !rec.destination && (rec.recorded > 0 || rec.existing > 0)) {
      await executeDueSettlements(client as any, { tenantId: TENANT_ID, orderId })
    }
  } catch (e: any) {
    console.error("[shop/checkout] seller settlements failed:", e?.message)
  }
}

/** The tax twin of the two convergence helpers above: create the
 *  order's Stripe Tax transaction from its persisted calculation —
 *  a gift-card-paid order owes filing records exactly like a
 *  card-paid one. Idempotent (ensureOrderTaxTransaction checks the
 *  persisted transaction stamp first) and failure-isolated. */
async function ensureTaxTransactionForGiftCardOrder(orderId: string): Promise<void> {
  try {
    const { ensureOrderTaxTransaction } = await import("@/lib/shop/checkout-tax")
    const { pgQuery } = await import("@/lib/pg")
    const res = await ensureOrderTaxTransaction(
      async (sql, params) =>
        (await pgQuery(sql, params as any[])) as Record<string, unknown>[],
      { tenantId: TENANT_ID, orderId },
    )
    if (res.recorded) {
      console.log(`[shop/checkout] tax transaction recorded: order=${orderId} txn=${res.transactionId || res.reason || ""}`)
    }
  } catch (e: any) {
    console.error("[shop/checkout] tax transaction failed:", e?.message)
  }
}

/** Finalize a gift-card-only order (the card covers the whole total,
 *  so there is no Stripe payment): the same paid-flip + debit +
 *  receipt the unified intent route runs, driven entirely from the
 *  persisted order so the create path and the explicit-finalize path
 *  share one definition. Idempotent at the debit (redeemGiftCard
 *  ForOrder flips its debited flag under row locks). */
async function finalizeGiftCardOnlyOrder(
  orderId: string,
  ctx: { email: string; customerId: string | null },
): Promise<{ ok: boolean; error?: string }> {
  try {
    const row = await loadOrder(orderId)
    if (!row) return { ok: false, error: "We couldn't record your order. You have not been charged — try again." }
    if (row.payment_status === "paid") {
      // Already finalized by an earlier call — still converge the
      // step-8 fulfillment plan, so a plan failure on the first pass
      // is retried by any later finalize.
      await ensurePlanForGiftCardOrder(orderId)
      await ensureSettlementsForGiftCardOrder(orderId)
      await ensureTaxTransactionForGiftCardOrder(orderId)
      return { ok: true }
    }
    const meta = (row.metadata || {}) as any
    const items = Array.isArray(meta.cart_items) ? meta.cart_items : []
    await finalizeQuickOrderPaid({
      orderId,
      provider: "gift_card",
      providerRef: `giftcard_${orderId}`,
    })
    await redeemGiftCardForOrder(orderId)
    await ensurePlanForGiftCardOrder(orderId)
    await ensureSettlementsForGiftCardOrder(orderId)
    await ensureTaxTransactionForGiftCardOrder(orderId)
    try {
      const { enrollCustomer } = await import("@/lib/auth/enroll-customer")
      await enrollCustomer({ email: ctx.email, source: "purchase" })
    } catch { /* best-effort, same as the webhook */ }
    const snapTax = (meta.fulfillment_snapshot?.tax || {}) as {
      behavior?: string
      tax_cents?: number | null
    }
    await sendOrderReceipt({
      customerId: ctx.customerId || undefined,
      email: ctx.email,
      firstName: ctx.email.split("@")[0],
      orderNumber: `ORD-${orderId.replace(/-/g, "").slice(0, 8).toUpperCase()}`,
      items: items.map((oi: any) => ({ name: oi.name, qty: oi.quantity, price: oi.unitPrice })),
      subtotal: fmt(Math.round(parseFloat(String((row as any).total_amount || "0").replace(/[^0-9.]/g, "")) * 100) || 0),
      shipping: "See order details",
      tax:
        snapTax.behavior === "exclusive" && snapTax.tax_cents != null
          ? fmt(snapTax.tax_cents)
          : "Included",
      total: String((row as any).total_amount || ""),
      orderId,
    }).catch((e: any) => console.error("[shop/checkout] gift-card receipt failed:", e?.message))
    return { ok: true }
  } catch (e: any) {
    console.error("[shop/checkout] gift-card-only finalize failed:", e?.message)
    return { ok: false, error: "Your gift card covers this order, but we couldn't complete it. You have not been charged — try again." }
  }
}

export async function loadOrderForStatus(orderId: string): Promise<AttemptRow | null> {
  return loadOrder(orderId)
}

// --- Shared order creation ---------------------------------------------------

export type CheckoutOrderRecord = {
  orderId: string
  commerceOrder: any
  customer: any
  stripeCustomerId: string | null
  attributedSellerId: string | null
  orderItems: { productId: string; name: string; quantity: number; unitPrice: string }[]
  shippingAddress: string | null
  sessionEmail: string
}

/** Create the commerce order for an accepted quote — the order-
 *  writing half shared by EVERY payment method on the custom
 *  checkout (the Stripe attempt init below and the PayPal custom
 *  method in checkout-paypal.ts): customer resolution, the order
 *  row + items, the persisted fulfillment snapshot, seller
 *  attribution + split, and the redemption count. Method-specific
 *  money (the PaymentIntent, the PayPal order) is created by the
 *  caller and stamped onto the returned order. One definition: an
 *  order from any method is the same order, so finalization —
 *  fulfillment plan, settlements, receipts — never forks by tender. */
export async function createCheckoutOrderRecord(input: {
  body: Record<string, unknown>
  owner: OwnerScope
  quote: CheckoutQuote
  discount: any
  giftCardRow: any
  email: string
  deliveryMethod: "ship" | "pickup"
  isPickup: boolean
  address: { address: string; addressLine2: string; city: string; state: string; postalCode: string } | null
}): Promise<CheckoutOrderRecord> {
  const { body, owner, quote, discount, giftCardRow, email, deliveryMethod, isPickup, address } = input
  const subtotalCents = quote.subtotalCents
  const totalCents = quote.totalCents
  const discountCents = quote.discountCents
  const giftCardAppliedCents = quote.giftCardAppliedCents

  // -- Customer resolution (session/email attribution, never a
  //    client-sent customerId — the intent route's rule).
  const sessionEmail = email.toLowerCase()
  const all = (await repo.list("customers")) as any[]
  const customer =
    all.find(
      (c: any) =>
        String(c.email || "").toLowerCase() === sessionEmail ||
        (owner.user?.authUserId ? c.userId === owner.user.authUserId : false),
    ) || null
  const stripeCustomerId = customer?.id
    ? await ensureStripeCustomerForRecord({
        id: customer.id,
        email: customer.email || sessionEmail,
        firstName: customer.firstName,
        lastName: customer.lastName,
        stripeCustomerId: customer.stripeCustomerId || null,
      }).catch(() => null)
    : null

  const shippingAddress = isPickup || !address
    ? null
    : [address.address, address.addressLine2, `${address.city || ""}, ${address.state || ""} ${address.postalCode || ""}`.trim().replace(/^,\s*/, "")]
        .filter(Boolean)
        .join(" · ")

  const orderItems = quote.lines.map((l) => ({
    productId: l.productId,
    name: l.name,
    quantity: l.quantity,
    unitPrice: fmt(l.unitCents),
  }))

  const now = new Date()
  const commerceOrderId = crypto.randomUUID()

  // -- Fulfillment snapshot: the accepted quote's per-line seller and
  //    per-group origin/parcel/service — fulfillment reads THIS,
  //    never mutable product records.
  const fulfillmentSnapshot = {
    quote_revision: quote.revision,
    delivery_method: deliveryMethod,
    groups: quote.groups.map((g) => ({
      group_key: g.groupKey,
      seller_id: g.sellerId,
      seller_name: g.sellerName,
      origin: g.origin,
      parcel: g.parcel,
      packaging_plan: "single_parcel",
      service: g.selectedRateKey
        ? {
            rate_key: g.selectedRateKey,
            provider: g.options.find((o) => o.rateKey === g.selectedRateKey)?.provider || null,
            service: g.options.find((o) => o.rateKey === g.selectedRateKey)?.service || null,
            tier: g.options.find((o) => o.rateKey === g.selectedRateKey)?.tier || null,
            rated_cents: g.ratedCents,
            charged_cents: g.shippingCents,
          }
        : null,
      line_product_ids: g.lineProductIds,
    })),
    lines: quote.lines.map((l) => ({
      product_id: l.productId,
      quantity: l.quantity,
      unit_cents: l.unitCents,
      seller_id: l.sellerId,
      group_key: l.groupKey,
    })),
    // The order's TAX RECORD (Stripe Tax): the calculation id
    // finalization turns into the tax transaction filing reports
    // from, plus the per-line jurisdiction breakdown reporting
    // attributes per seller. Persisted from the ACCEPTED quote —
    // never recomputed from mutable records. transaction_id /
    // transaction_reference are stamped at finalization by
    // ensureOrderTaxTransaction (lib/shop/checkout-tax.ts).
    tax: {
      tax_cents: quote.taxCents,
      behavior: quote.taxBehavior,
      source: quote.taxSource,
      basis_zip: quote.taxBasisZip,
      calculation_id: quote.taxCalculationId,
      transaction_id: null,
      shipping_tax_cents: quote.shippingTaxCents,
      shipping_jurisdictions: quote.shippingTaxJurisdictions,
      lines: quote.taxLines.map((l) => ({
        product_id: l.productId,
        seller_id: l.sellerId,
        amount_cents: l.amountCents,
        tax_cents: l.taxCents,
        tax_code: l.taxCode,
        jurisdictions: l.jurisdictions,
      })),
    },
  }

  const commerceOrder = (await repo.create("commerce_orders", {
    id: commerceOrderId,
    tenant_id: TENANT_ID,
    customer_id: customer?.id || null,
    customer_email: sessionEmail,
    email: sessionEmail,
    subtotal: fmt(subtotalCents),
    total_amount: fmt(totalCents),
    ...(discount.applied && discount.couponId ? { coupon_id: discount.couponId } : {}),
    status: "pending",
    payment_status: "unpaid",
    fulfillment_status: "pending",
    fulfillment_method: isPickup ? "pickup" : "ship",
    ...(shippingAddress ? { shipping_address: shippingAddress } : {}),
    ...(typeof body?.notes === "string" && body.notes ? { notes: String(body.notes).slice(0, 500) } : {}),
    metadata: {
      flow_type: "shop",
      source: "custom_checkout",
      cart_items: orderItems,
      ...(discount.applied
        ? {
            discount: fmt(discountCents),
            discount_cents: discountCents,
            offer_kind: discount.kind,
            coupon_code: discount.couponCode,
            promotion_id: discount.promotionId,
            promotion_name: discount.promotionName,
          }
        : {}),
      ...(giftCardRow
        ? {
            gift_card: {
              card_id: giftCardRow.id,
              last4: giftCardRow.cardNumber.slice(-4),
              applied_cents: giftCardAppliedCents,
              debited: false,
            },
          }
        : {}),
      shipping: {
        cents: quote.shippingCents,
        waived_by_club: quote.shippingWaivedByClub,
        selections: quote.groups
          .filter((g) => g.selectedRateKey)
          .map((g) => ({ group_key: g.groupKey, rate_key: g.selectedRateKey, rated_cents: g.ratedCents })),
      },
      checkout: {
        version: 1,
        quote_revision: quote.revision,
        owner_scope: owner.scope,
        state: "collecting",
        created_at: now.toISOString(),
        expires_at: new Date(now.getTime() + ATTEMPT_TTL_MS).toISOString(),
      },
      fulfillment_snapshot: fulfillmentSnapshot,
    },
  } as any)) as any

  const orderId = String(commerceOrder?.id || commerceOrderId)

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
        console.error("[shop/checkout] commerce_order_items insert failed:", e?.message)
      }
    }
  }

  // -- Seller attribution + split (same writers, same failure
  //    isolation as the unified intent route).
  let attributedSellerId: string | null = null
  if (commerceOrder?.id) {
    try {
      const strictQ = (sql: string, params: unknown[]) => pgQueryStrict<Record<string, unknown>>(sql, params)
      const customerName = [customer?.firstName, customer?.lastName].filter(Boolean).join(" ").trim() || null
      const split = await splitCommerceOrderBySeller(strictQ, {
        tenantId: TENANT_ID,
        orderId: String(commerceOrder.id),
        customerName,
      })
      if (!split.split) {
        const attr = await attributeCommerceOrder(strictQ, {
          tenantId: TENANT_ID,
          orderId: String(commerceOrder.id),
          productIds: orderItems.map((i) => i.productId),
          customerName,
        })
        if (attr.attributed) attributedSellerId = attr.sellerId
      }
    } catch (e: any) {
      console.error("[shop/checkout] seller attribution failed:", e?.message)
    }
  }

  if (discount.applied && commerceOrder?.id) {
    try {
      await recordShopRedemption(discount)
    } catch (e: any) {
      console.error("[shop/checkout] redemption count failed:", e?.message)
    }
  }

  return {
    orderId,
    commerceOrder,
    customer,
    stripeCustomerId,
    attributedSellerId,
    orderItems,
    shippingAddress,
    sessionEmail,
  }
}

// --- Init --------------------------------------------------------------------

export type AttemptInitResult =
  | {
      ok: true
      checkoutId: string
      clientSecret: string | null
      giftCardOnly: boolean
      state: CheckoutState
      quote: CheckoutQuote
      retrieved: boolean
      /** Salon alert payload when a NEW order was created (the route
       *  sends it via after(), like the intent route). */
      alert: Record<string, unknown> | null
    }
  | { ok: false; status: number; error: string; quote?: CheckoutQuote }

export async function initCheckoutAttempt(
  req: NextRequest,
  body: Record<string, unknown>,
  owner: OwnerScope,
): Promise<AttemptInitResult> {
  const items = body?.items
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, status: 400, error: "Your bag is empty." }
  }
  const deliveryMethod = body?.deliveryMethod === "pickup" ? "pickup" : "ship"
  const isPickup = deliveryMethod === "pickup"

  const email =
    (typeof body?.email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())
      ? body.email.trim()
      : "") || String(owner.user?.email || "")
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, status: 400, error: "A valid email is required." }
  }
  if (!process.env.STRIPE_SECRET_KEY) {
    return { ok: false, status: 503, error: "Payments are not configured yet." }
  }

  const address =
    !isPickup && typeof body?.address === "string" && body.address.trim()
      ? {
          address: String(body.address),
          addressLine2: typeof body.addressLine2 === "string" ? body.addressLine2 : "",
          city: String(body.city || ""),
          state: String(body.state || ""),
          postalCode: String(body.postalCode || ""),
        }
      : null
  if (!isPickup && !address) {
    return { ok: false, status: 400, error: "A delivery address is required for shipping." }
  }

  const quoteInput: CheckoutQuoteInput = {
    items,
    deliveryMethod,
    email,
    address,
    couponCode: typeof body?.couponCode === "string" && body.couponCode.trim() ? body.couponCode.trim() : null,
    giftCardCode: typeof body?.giftCardCode === "string" && body.giftCardCode.trim() ? body.giftCardCode.trim() : null,
    selections:
      body?.selections && typeof body.selections === "object"
        ? (body.selections as Record<string, string>)
        : null,
  }

  // -- The quote is recomputed from the raw inputs, never trusted
  //    from the client. A presented revision that no longer matches
  //    is stale: 409 + the fresh quote (the refresh path).
  const built = await buildCheckoutQuote(quoteInput)
  if (!built.ok) return { ok: false, status: built.status, error: built.error }
  const quote = built.quote
  const presentedRevision = typeof body?.quoteRevision === "string" ? body.quoteRevision : ""
  if (presentedRevision !== quote.revision) {
    return {
      ok: false,
      status: 409,
      error: "Your bag or delivery details changed, so your total was re-quoted. Review the updated total, then continue.",
      quote,
    }
  }
  if (quote.discountRefusal) {
    return { ok: false, status: 400, error: quote.discountRefusal, quote }
  }
  if (quote.giftCardRefusal) {
    return { ok: false, status: 400, error: quote.giftCardRefusal, quote }
  }
  if (!quote.shippingComplete) {
    const blocked = quote.groups.find((g) => g.unavailable)
    return {
      ok: false,
      status: 422,
      error: blocked?.unavailable || "Shipping couldn't be rated for this order.",
      quote,
    }
  }

  const { discount, giftCardRow } = built.internals
  const giftCardAppliedCents = quote.giftCardAppliedCents
  const stripeDueCents = quote.dueCents
  const totalCents = quote.totalCents
  const subtotalCents = quote.subtotalCents
  const discountCents = quote.discountCents

  // -- Idempotent retrieval: an open attempt at this exact revision
  //    for this owner is returned, never duplicated (step 6).
  //    PayPal-provider attempts are a DIFFERENT charge path and are
  //    excluded here: a PayPal attempt carries no PaymentIntent, so
  //    retrieving one as a Stripe attempt would misread it as a
  //    gift-card-only order. (The PayPal pipeline applies the mirror
  //    filter — each method retrieves only its own attempts.)
  const existing = (await findAttempts(owner.scope)).filter(
    (a) => String((a.metadata as any)?.checkout?.provider || "stripe") !== "paypal",
  )
  const decision = attemptDecisionFor(
    existing.map((a) => ({
      quoteRevision: String((a.metadata as any)?.checkout?.quote_revision || ""),
      state: String((a.metadata as any)?.checkout?.state || ""),
    })),
    quote.revision,
  )
  if (decision === "retrieve") {
    const row = existing.find(
      (a) => String((a.metadata as any)?.checkout?.quote_revision || "") === quote.revision,
    )
    if (row?.stripe_payment_intent_id) {
      try {
        const pi = await getStripe().paymentIntents.retrieve(row.stripe_payment_intent_id)
        const expiresAt = String((row.metadata as any)?.checkout?.expires_at || "")
        const expired = expiresAt ? Date.now() > Date.parse(expiresAt) : false
        if (pi.status === "succeeded") {
          return {
            ok: true, checkoutId: row.id, clientSecret: null, giftCardOnly: false,
            state: "paid", quote, retrieved: true, alert: null,
          }
        }
        if (!expired && ["requires_payment_method", "requires_confirmation", "requires_action", "processing"].includes(pi.status)) {
          return {
            ok: true, checkoutId: row.id, clientSecret: pi.client_secret, giftCardOnly: false,
            state: stateFromPaymentIntentStatus(pi.status, { attempted: true }),
            quote, retrieved: true, alert: null,
          }
        }
      } catch {
        /* fall through to create — a fresh attempt is the honest recovery */
      }
    } else if (row) {
      // A gift-card-only attempt has no PaymentIntent. It finalizes
      // ONLY on the shopper's explicit action (body.finalize) — never
      // merely because the form validated.
      if (body?.finalize === true) {
        const fin = await finalizeGiftCardOnlyOrder(row.id, {
          email: sessionEmailFor(body, owner),
          customerId: null,
        })
        if (!fin.ok) return { ok: false, status: 500, error: fin.error || "Your gift card covers this order, but we couldn't complete it. You have not been charged — try again.", quote }
      }
      const after = body?.finalize === true ? await loadOrder(row.id) : row
      return {
        ok: true, checkoutId: row.id, clientSecret: null, giftCardOnly: true,
        state: after?.payment_status === "paid" ? "paid" : "collecting",
        quote, retrieved: true, alert: null,
      }
    }
  }

  // -- Supersede the shopper's previous open attempt (their inputs
  //    changed → new revision): cancel its PaymentIntent so it can
  //    never be confirmed against a stale total. Best-effort.
  const previousCheckoutId = typeof body?.previousCheckoutId === "string" ? body.previousCheckoutId : null
  if (previousCheckoutId) {
    try {
      const prev = await loadOrder(previousCheckoutId)
      if (prev && scopeOwnsOrder(prev.metadata, owner.scope) && prev.payment_status === "unpaid" && prev.stripe_payment_intent_id) {
        await getStripe().paymentIntents.cancel(prev.stripe_payment_intent_id).catch(() => null)
        await pgQueryStrict(
          `UPDATE public.commerce_orders
              SET metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{checkout,state}', '"superseded"')
            WHERE id = $1`,
          [previousCheckoutId],
        ).catch(() => [])
      }
    } catch { /* supersede is best-effort; the revision lock is the guarantee */ }
  }

  // -- Order creation is shared with the PayPal custom method
  //    (createCheckoutOrderRecord above): customer resolution, the
  //    order row + items, the fulfillment snapshot, attribution +
  //    split, and the redemption count happen identically whatever
  //    tender the shopper picks.
  const record = await createCheckoutOrderRecord({
    body,
    owner,
    quote,
    discount,
    giftCardRow,
    email,
    deliveryMethod,
    isPickup,
    address,
  })
  const commerceOrder = record.commerceOrder
  const orderId = record.orderId
  const customer = record.customer
  const stripeCustomerId = record.stripeCustomerId
  const attributedSellerId = record.attributedSellerId
  const orderItems = record.orderItems
  const shippingAddress = record.shippingAddress
  const sessionEmail = record.sessionEmail

  // -- Destination charge (single attributed seller only — the same
  //    decided money model as the hosted + intent routes; a gift-card
  //    tender keeps the order on the direct charge).
  //    The fee resolves on the PRE-TAX total (merchandise − discount
  //    + shipping): that is the seller's settlement basis exactly, and
  //    it is what totalCents meant before tax could be added on top.
  //    Under EXCLUSIVE tax behavior the platform additionally holds
  //    the order's tax back in the application fee (the PI metadata
  //    records the holdback; the order stamp keeps recording the
  //    pure commission), so the seller's transfer is exactly their
  //    settlement net and the tax never leaves the platform balance.
  const preTaxTotalCents = Math.max(0, subtotalCents - discountCents + quote.shippingCents)
  const orderTaxHoldbackCents = destinationTaxHoldbackCents(quote.taxBehavior, quote.taxCents)
  let destinationCharge: SellerDestinationCharge | null = null
  if (commerceOrder?.id && attributedSellerId && giftCardAppliedCents === 0 && stripeDueCents > 0 && stripeDueCents === totalCents) {
    try {
      const pgc = {
        query: async (sql: string, params?: unknown[]) => ({
          rows: await pgQueryStrict<Record<string, unknown>>(sql, params ?? []),
        }),
      }
      destinationCharge = await resolveSellerDestinationCharge(pgc as any, {
        tenantId: TENANT_ID,
        sellerId: attributedSellerId,
        amountCents: preTaxTotalCents,
      })
    } catch (e: any) {
      console.error("[shop/checkout] destination charge resolution failed:", e?.message)
      destinationCharge = null
    }
  }
  const destIntent = destinationCharge
    ? buildDestinationChargeIntentPayload({
        amountCents: stripeDueCents,
        applicationFeeCents: destinationCharge.applicationFeeCents,
        destinationAccountId: destinationCharge.destinationAccountId,
        tenantId: TENANT_ID,
        sellerId: destinationCharge.sellerId,
        orderId,
        description: `Order ${orderId} — All About Pawz`,
      })
    : null
  const destTaxHoldbackCents = destinationCharge ? orderTaxHoldbackCents : 0

  const giftCardOnly = quote.giftCardOnly
  let paymentIntent: Stripe.PaymentIntent | null = null

  if (giftCardOnly && !commerceOrder?.id) {
    return { ok: false, status: 500, error: "We couldn't record your order. You have not been charged — try again.", quote }
  }

  if (!giftCardOnly) {
    paymentIntent = await getStripe().paymentIntents.create({
      amount: stripeDueCents,
      currency: "usd",
      // The shop method set is pinned HERE, at our layer (owner
      // ruling): card + Link on; Apple Pay / Google Pay ride the card
      // rails through the Express Checkout Element (never a google_pay
      // type). PayPal is NEVER offered on this checkout — the merchant
      // PayPal account is PAYEE_ACCOUNT_RESTRICTED — and neither are
      // Klarna / Cash App / Amazon Pay. automatic_payment_methods is
      // deliberately NOT used: it offers whatever the account's
      // payment method configuration enables, so the method set would
      // drift with dashboard state instead of this ruling.
      payment_method_types: ["card", "link"],
      ...(stripeCustomerId
        ? { customer: stripeCustomerId, setup_future_usage: "off_session" as const }
        : { receipt_email: sessionEmail }),
      ...(destIntent
        ? {
            // The marketplace commission PLUS the exclusive-tax
            // holdback (0 under inclusive behavior): Stripe keeps
            // both on the platform balance; only the commission is
            // the seller's fee — the holdback is the tax the
            // platform remits, recorded on the PI metadata and the
            // order's tax record.
            application_fee_amount: (destIntent.application_fee_amount ?? 0) + destTaxHoldbackCents,
            transfer_data: destIntent.transfer_data,
          }
        : {}),
      description: destIntent?.description || `Order ${orderId} — All About Pawz`,
      metadata: {
        orderId,
        commerceOrderId: orderId,
        customerId: customer?.id || "",
        flow_type: "shop",
        source: "custom_checkout",
        quote_revision: quote.revision,
        deliveryMethod: isPickup ? "pickup" : "ship",
        cart_items: cartItemsMetadata(orderItems),
        customer_name: [customer?.firstName, customer?.lastName].filter(Boolean).join(" ").trim(),
        affiliate_code: req.cookies.get(AFFILIATE_COOKIE)?.value || "",
        ...(giftCardRow
          ? { gift_card_applied_cents: String(giftCardAppliedCents), gift_card_last4: giftCardRow.cardNumber.slice(-4) }
          : {}),
        ...(destIntent ? destIntent.metadata : {}),
        ...(destTaxHoldbackCents > 0 ? { tax_holdback_cents: String(destTaxHoldbackCents) } : {}),
      },
    })

    // THE canonical payment-attempt↔order association: the persisted
    // provider mapping on the order row (the webhook worker resolves
    // by this / the order id — metadata above is diagnostic parity
    // with the existing handler, never the authority here).
    if (commerceOrder?.id) {
      await repo.update("commerce_orders", commerceOrder.id, {
        stripe_payment_intent_id: paymentIntent.id,
      } as any)
    }

    if (commerceOrder?.id && destinationCharge) {
      try {
        const pgc = {
          query: async (sql: string, params?: unknown[]) => ({
            rows: await pgQueryStrict<Record<string, unknown>>(sql, params ?? []),
          }),
        }
        await stampDestinationChargeOnOrder(pgc as any, {
          tenantId: TENANT_ID,
          orderId,
          sellerId: destinationCharge.sellerId,
          stripeAccountId: destinationCharge.destinationAccountId,
          applicationFeeCents: destinationCharge.applicationFeeCents,
        })
      } catch (e: any) {
        console.error("[shop/checkout] destination charge stamp failed:", e?.message)
      }
    }
  } else if (commerceOrder?.id && body?.finalize === true) {
    // Gift card covers everything AND the shopper explicitly
    // completed the order: finalize in-route (debit at paid time =
    // now), through the same helper the retrieve path uses.
    const fin = await finalizeGiftCardOnlyOrder(orderId, {
      email: sessionEmail,
      customerId: customer?.id || null,
    })
    if (!fin.ok) {
      return { ok: false, status: 500, error: fin.error || "Your gift card covers this order, but we couldn't complete it.", quote }
    }
  }

  try {
    await repo.create("activity_log", {
      entity: "order",
      entityId: orderId,
      action: "order_placed",
      summary: `Order placed — ${orderItems.length} item(s), ${fmt(totalCents)}${discountCents > 0 ? ` (after ${fmt(discountCents)} offer savings)` : ""} (${isPickup ? "pickup" : "shipping"})`,
    })
  } catch { /* ignore */ }

  const orderNumber = `ORD-${orderId.replace(/-/g, "").slice(0, 8).toUpperCase()}`
  const customerName =
    [customer?.firstName, customer?.lastName].filter(Boolean).join(" ").trim() || sessionEmail.split("@")[0]

  return {
    ok: true,
    checkoutId: orderId,
    clientSecret: paymentIntent?.client_secret || null,
    giftCardOnly,
    state: giftCardOnly && body?.finalize === true ? "paid" : "collecting",
    quote,
    retrieved: false,
    alert: {
      customerId: customer?.id,
      customerName,
      email: sessionEmail,
      phone: typeof body?.phone === "string" ? body.phone : "",
      orderNumber,
      items: orderItems.map((oi) => ({ name: oi.name, qty: oi.quantity, price: oi.unitPrice })),
      subtotal: fmt(subtotalCents),
      shipping: isPickup ? "Pickup at the salon" : fmt(quote.shippingCents),
      tax:
        quote.taxCents != null
          ? quote.taxBehavior === "exclusive"
            ? fmt(quote.taxCents)
            : `Included (${fmt(quote.taxCents)})`
          : "Included in prices",
      total: fmt(totalCents),
      ...(shippingAddress ? { shipTo: shippingAddress } : {}),
      orderId,
    },
  }
}

// --- Status ------------------------------------------------------------------

export type AttemptStatusResult = {
  state: CheckoutState
  orderId: string
  orderNumber: string
  paymentStatus: string | null
  totalCents: number | null
}

/** Server-side status read: the PaymentIntent is retrieved from
 *  Stripe HERE; the browser's word is never taken for payment state.
 *  Expiry is decided from the persisted attempt clock plus this
 *  re-read (an expired, still-unpaid intent reads abandoned_expired;
 *  an expired intent Stripe reports succeeded reads paid — the
 *  server read wins). */
export async function readAttemptStatus(orderId: string): Promise<AttemptStatusResult | null> {
  const row = await loadOrder(orderId)
  if (!row) return null
  const orderNumber = `ORD-${row.id.replace(/-/g, "").slice(0, 8).toUpperCase()}`
  const total = (row as any).total_amount
  const totalCents = typeof total === "string" ? Math.round(parseFloat(total.replace(/[^0-9.]/g, "")) * 100) || null : null

  if (row.payment_status === "paid") {
    return { state: "paid", orderId: row.id, orderNumber, paymentStatus: row.payment_status, totalCents }
  }
  if (String((row.metadata as any)?.paypal_order_id || "")) {
    // PayPal custom-method attempt: the state comes from the PayPal
    // pipeline's reconcile (a server read of the PayPal order,
    // verified against the persisted mapping) — never from the
    // no-PI TTL fallback below, which would misread a live PayPal
    // approval as an abandoned gift-card attempt.
    const { reconcilePaypalOrder } = await import("@/lib/shop/checkout-paypal")
    const rec = await reconcilePaypalOrder(row.id).catch(() => null)
    if (rec) {
      return { state: rec.state, orderId: row.id, orderNumber, paymentStatus: row.payment_status, totalCents }
    }
  }
  if (!row.stripe_payment_intent_id) {
    // No PaymentIntent: either a gift-card-only order (paid above) or
    // an attempt whose PI creation never landed — treat as expired
    // past the TTL, collecting before it.
    const createdAt = String((row.metadata as any)?.checkout?.created_at || "")
    const expired = createdAt ? Date.now() - Date.parse(createdAt) > ATTEMPT_TTL_MS : false
    return {
      state: expired ? "abandoned_expired" : "collecting",
      orderId: row.id, orderNumber, paymentStatus: row.payment_status, totalCents,
    }
  }
  const pi = await getStripe().paymentIntents.retrieve(row.stripe_payment_intent_id)
  const expiresAt = String((row.metadata as any)?.checkout?.expires_at || "")
  const expired = expiresAt ? Date.now() > Date.parse(expiresAt) : false
  const state = stateFromPaymentIntentStatus(pi.status, { attempted: true, expired: expired && pi.status !== "succeeded" })
  return { state, orderId: row.id, orderNumber, paymentStatus: row.payment_status, totalCents }
}
