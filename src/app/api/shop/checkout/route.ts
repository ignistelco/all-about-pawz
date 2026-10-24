import { NextRequest, NextResponse } from "next/server"
import Stripe from "stripe"
import { repo } from "@/lib/repo"
import { AFFILIATE_COOKIE } from "@/lib/affiliate"
import { cartItemsMetadata } from "@/lib/checkout/cart-metadata"
import { getCheckoutBranding } from "@/lib/checkout/stripe-branding"
import { resolveCheckoutPaymentConfig } from "@/lib/checkout/payment-methods"
import { callbackBase } from "@/lib/site-url"
import { pgQueryStrict } from "@/lib/pg"
import { resolveShopLines } from "@/lib/shop/checkout-lines"
import { resolveUnifiedLines, type ResolvedUnifiedLine } from "@/lib/shop/unified-lines"
import { resolveShopDiscount, recordShopRedemption, type ShopDiscount } from "@/lib/shop/promo"
import { validateGiftCardForCheckout, type GiftCardRow } from "@/lib/gift-cards"
import type { PromoLine } from "@/lib/enterprise/promotions"
import { sendOrderPlacedAlert } from "@/lib/email"
import { attributeCommerceOrder } from "@/lib/sellers/attribution"
import { splitCommerceOrderBySeller } from "@/lib/sellers/order-split"
import { buildDestinationChargeIntentPayload } from "@/lib/stripe-connect-payloads"
import {
  resolveSellerDestinationCharge,
  stampDestinationChargeOnOrder,
  type SellerDestinationCharge,
} from "@/lib/sellers/connect"
import { sessionForSiteFlow } from "@/lib/portal-session-scope"
import { hasFreeShipping } from "@/lib/shipping-club"
import { ensureStripeCustomerForRecord } from "@/lib/stripe-customer"
import { resolveTenantId } from "@/lib/tenant-id";

// POST /api/shop/checkout
// Body: { items: [{productId, quantity}], deliveryMethod: "ship"|"pickup",
//         email, phone, address, addressLine2, city, state, postalCode, notes,
//         couponCode? }
//
// (A client-sent customerId is accepted by the body shape for older callers
// but NEVER trusted — the order is attributed to the SESSION-resolved customer
// record below. A client-sent couponCode is likewise never trusted — it is
// re-validated against the coupon machinery in section 2c.)
//
// Booking-style shop checkout:
//   1. Re-verifies every product + price SERVER-SIDE (client prices are never
//      trusted) via resolveShopLines (lib/shop/checkout-lines): the LIVE
//      feed catalog first, the normalized enterprise catalog as fallback.
//   2. Writes the order to commerce_orders + commerce_order_items
//      (status='pending', payment_status='unpaid',
//      fulfillment_status='pending'). The webhook flips these to
//      confirmed/paid on checkout.session.completed. An applied offer's
//      discount is recorded on the order (total_amount net, coupon_id,
//      metadata breakdown) and counted as a redemption.
//   3. Creates a Stripe Checkout Session. metadata.flow_type='shop' so the
//      webhook recognizes it; metadata.commerce_order_id lets the webhook
//      find the commerce_orders row to UPDATE (no duplicate INSERT).
//      metadata.cart_items carries the cart in the metadata-safe form
//      (lib/checkout/cart-metadata — Stripe caps values at 500 chars);
//      the webhook resolves the full lines from commerce_order_items.
//      When an offer
//      discounted the order, the session carries a mirrored one-off
//      Stripe coupon so the amount charged equals the order total.
//   4. Returns { url, sessionId, orderId, commerceOrderId }.
let _stripe: Stripe | null = null
function getStripe(): Stripe {
  if (!_stripe) _stripe = new Stripe(process.env.STRIPE_SECRET_KEY!)
  return _stripe
}

const TENANT_ID = resolveTenantId()

const fmt = (cents: number) => `$${(cents / 100).toFixed(2)}`

export async function POST(req: NextRequest) {
  const body = await req.json()

  // ------------------------------------------------------------------
  // 0. AUTH GATE (owner ruling: clicking Shop must automatically know who
  //    the visitor is — no anonymous checkout). The session cookie is the
  //    only authority on who is placing the order; the client-side gate on
  //    /shop/bag routes signed-out visitors to /access-customer first, and
  //    this 401 is the server-side backstop behind it.
  // ------------------------------------------------------------------
  const { user } = await sessionForSiteFlow()
  if (!user) {
    return NextResponse.json({ error: "Sign in required" }, { status: 401 })
  }

  const {
    items, deliveryMethod = "ship",
    phone, notes,
  } = body
  // The contact email defaults to the signed-in account's — the
  // session is the authority (§19.3's consult/Rx doors post no email);
  // a body email (the bag island's) wins when present.
  const email = typeof body?.email === "string" && body.email.trim() ? body.email : user.email
  // An offer code attached to the bag (Offers page APPLY or typed into
  // the bag) rides along here and is honored in section 2c — validated
  // against the coupon machinery, never trusted from the client.
  const couponCode: string | null =
    typeof body?.couponCode === "string" && body.couponCode.trim()
      ? body.couponCode.trim()
      : null
  // A gift card code is a TENDER, not a discount (§2.7): validated in
  // section 2d after any offer, recorded on the order, and debited by
  // the Stripe webhook's redeemGiftCardForOrder on payment — the same
  // contract the PaymentIntent checkout (/api/shop/checkout/intent)
  // already honors.
  const giftCardCode: string | null =
    typeof body?.giftCardCode === "string" && body.giftCardCode.trim()
      ? body.giftCardCode.trim()
      : null
  // PayPal-only entry (the Quick Add modal's PayPal button, owner
  // directive 2026-10-24): the hosted session is restricted to PayPal
  // so the buyer lands on PayPal directly instead of the full method
  // list. The create ladder below degrades honestly if the account has
  // not activated PayPal (it falls back to the full session).
  const paypalOnly = body?.paypalOnly === true
  // §19.3 unified lines (B7.4): a consult and/or a prescription fill
  // riding this same checkout (lib/shop/unified-lines resolves their
  // prices server-side in section 2e). A checkout may carry unified
  // lines with an empty bag.
  const unifiedRequests: { kind: "consult" | "prescription"; id: string; pharmacyProfileId?: string }[] =
    Array.isArray(body?.unifiedLines)
      ? (body.unifiedLines as any[])
          .filter((l) => l && (l.kind === "consult" || l.kind === "prescription") && typeof l.id === "string")
          .map((l) => ({
            kind: l.kind,
            id: l.id,
            pharmacyProfileId: typeof l.pharmacyProfileId === "string" ? l.pharmacyProfileId : undefined,
          }))
      : []

  if ((!Array.isArray(items) || items.length === 0) && unifiedRequests.length === 0) {
    return NextResponse.json({ error: "Your bag is empty." }, { status: 400 })
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email))) {
    return NextResponse.json({ error: "A valid email is required." }, { status: 400 })
  }
  if (!process.env.STRIPE_SECRET_KEY) {
    return NextResponse.json({ error: "Payments are not configured yet. Set STRIPE_SECRET_KEY in .env to enable shop checkout." }, { status: 503 })
  }

  const isPickup = deliveryMethod === "pickup"
  const origin = callbackBase(req)
  const { address, addressLine2, city, state, postalCode } = body
  const shippingAddress = isPickup || !address
    ? null
    : [address, addressLine2, `${city || ""}, ${state || ""} ${postalCode || ""}`.trim().replace(/^,\s*/, "")].filter(Boolean).join(" · ")

  try {
    // ------------------------------------------------------------------
    // 1. Server-side product + price verification (client prices are NEVER
    //    trusted) — resolveShopLines (lib/shop/checkout-lines) is the
    //    shared resolver the coupon validation endpoint also uses, so a
    //    quoted discount and the charged discount can never drift apart.
    //    It resolves the LIVE feed catalog first, with the legacy
    //    enterprise catalog as fallback (the two id universes are
    //    disjoint; checking only one of them is what once killed every
    //    feed checkout with a 404).
    // ------------------------------------------------------------------
    // Free Shipping Club / Bath Club members get the baked-in shipping credited back per unit.
    const freeShipping = await hasFreeShipping(user.email).catch(() => false)
    const resolved = items.length === 0
      ? { ok: true as const, lines: [] as any[], subtotalCents: 0 }
      : await resolveShopLines(items, { freeShipping })
    if (!resolved.ok) {
      return NextResponse.json({ error: (resolved as any).error }, { status: (resolved as any).status })
    }
    const subtotalCents = resolved.subtotalCents

    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = []
    const orderItems: { productId: string; name: string; quantity: number; unitPrice: string }[] = []
    for (const line of resolved.lines) {
      if (line.stripePriceId) {
        // Managed Stripe price — use it. Prices are tax-INCLUSIVE (Stripe Tax
        // account default), so declare it on the line for automatic_tax.
        lineItems.push({ price: line.stripePriceId, quantity: line.quantity, tax_behavior: "inclusive" } as (typeof lineItems)[number])
      } else {
        // Ad-hoc price (server-verified) so any catalog product is purchasable.
        // TAX (owner directive — "go to Stripe and find the tax and wire it"):
        // Stripe Tax is ACTIVE on this account (live, head office Bartlett TN
        // 38134, default tax_behavior=inclusive). Prices shown to customers
        // are FINAL — sales tax is INSIDE them — so every ad-hoc price
        // declares tax_behavior=inclusive and the session enables
        // automatic_tax, letting Stripe compute + report the included tax.
        lineItems.push({
          quantity: line.quantity,
          price_data: {
            currency: "usd",
            unit_amount: line.unitCents!,
            tax_behavior: "inclusive",
            product_data: {
              name: line.name,
              ...(typeof line.image === "string" && line.image.startsWith("/")
                ? { images: [`${origin}${line.image}`] }
                : {}),
            },
          },
        })
      }
      orderItems.push({
        productId: line.productId,
        name: line.name,
        quantity: line.quantity,
        unitPrice: line.unitCents != null ? fmt(line.unitCents) : "$0.00",
      })
    }

    // ------------------------------------------------------------------
    // 2. Resolve the customer (link the order to the customer record).
    //    Server-side attribution: the session user is matched against the
    //    salon records by email/userId — the same resolution pattern the
    //    customer pets route uses — so the order lands on the account of
    //    whoever is actually signed in. A client-sent customerId is never
    //    trusted.
    // ------------------------------------------------------------------
    const sessionEmail = String(user.email || "").toLowerCase()
    const all = (await repo.list("customers")) as any[]
    const customer =
      all.find(
        (c: any) =>
          String(c.email || "").toLowerCase() === sessionEmail ||
          c.userId === user.authUserId,
      ) || null

    // 2b. Attach-or-create the Stripe customer for this record, so the
    //     checkout's card is saved on file (payment_intent_data
    //     .setup_future_usage in the session below) and every checkout
    //     resolves to ONE Stripe customer — before this, a customer with
    //     no saved Stripe id checked out under customer_email and Stripe
    //     minted an unlinked duplicate each time. Best-effort: any
    //     failure falls back to the customer_email behavior below.
    const stripeCustomerId = customer?.id
      ? await ensureStripeCustomerForRecord({
          id: customer.id,
          email: customer.email || sessionEmail,
          firstName: customer.firstName,
          lastName: customer.lastName,
          stripeCustomerId: customer.stripeCustomerId || null,
        })
      : null

    // ------------------------------------------------------------------
    // 2c. OFFER / COUPON — honored through the coupon machinery
    //     (lib/shop/promo over enterprise/promotions — the same
    //     validation, scope, and discount math the POS register runs).
    //     An attached code that no longer applies REFUSES the checkout
    //     with the plain-language reason (never a silent full-price
    //     charge); with no code, the best automatic promotion applies.
    //     The discount lands in the order record below (total_amount
    //     net, coupon_id set, breakdown in metadata) and in the Stripe
    //     session in section 4 — the customer is charged exactly what
    //     the order says.
    // ------------------------------------------------------------------
    const promoLines: PromoLine[] = resolved.lines.map((l) => ({
      catalogItemId: l.catalogItemId,
      quantity: l.quantity,
      unitPrice: (l.unitCents ?? 0) / 100,
    }))
    const discount: ShopDiscount = await resolveShopDiscount(
      couponCode,
      promoLines,
      subtotalCents / 100,
    )
    if (!discount.applied && discount.refusal) {
      return NextResponse.json({ error: discount.refusal }, { status: 400 })
    }
    const discountCents = discount.applied ? discount.discountCents : 0
    let totalCents = Math.max(0, subtotalCents - discountCents)

    // ------------------------------------------------------------------
    // 2d. GIFT CARD TENDER — applies AFTER the offer, exactly as at the
    //     register and in the intent checkout. A code the customer typed
    //     that no longer spends REFUSES the checkout with the plain
    //     reason (never a silent full-price charge). The card itself is
    //     NOT debited here: the order record carries the application
    //     (metadata.gift_card) and the webhook debits the live balance
    //     when payment completes (redeemGiftCardForOrder clamps to the
    //     balance at debit time and marks the application debited, so
    //     an abandoned session never spends the card).
    // ------------------------------------------------------------------
    let giftCard: GiftCardRow | null = null
    let giftCardAppliedCents = 0
    if (giftCardCode) {
      const v = await validateGiftCardForCheckout(giftCardCode)
      if (!v.ok) {
        return NextResponse.json({ error: v.error }, { status: 400 })
      }
      giftCard = v.card
      giftCardAppliedCents = Math.min(giftCard.balanceCents, totalCents)
      if (giftCardAppliedCents <= 0) {
        return NextResponse.json({ error: "That gift card has no balance left." }, { status: 400 })
      }
      totalCents -= giftCardAppliedCents
    }

    // ------------------------------------------------------------------
    // 2e. UNIFIED LINES (§19.3) — consult + prescription lines resolve
    //     server-side (fee stamped on the consult record; the chosen
    //     pharmacy's published quote for the Rx) and join the SAME
    //     Stripe session + order. Offers/gift cards stay shop-scoped:
    //     unified amounts add after them, undiscounted — a consult fee
    //     is a fee, not merchandise. Settlement (charge record + Rx
    //     routing) happens in the webhook from metadata.unified_lines.
    // ------------------------------------------------------------------
    let unifiedLines: ResolvedUnifiedLine[] = []
    let unifiedCents = 0
    if (unifiedRequests.length) {
      const u = await resolveUnifiedLines(customer?.id || null, unifiedRequests)
      if (!u.ok) {
        return NextResponse.json({ error: u.error }, { status: u.status })
      }
      unifiedLines = u.lines
      unifiedCents = u.totalCents
      totalCents += unifiedCents
      for (const line of unifiedLines) {
        lineItems.push({
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: line.amountCents,
            tax_behavior: "inclusive",
            product_data: { name: line.name },
          },
        } as (typeof lineItems)[number])
      }
    }

    // ------------------------------------------------------------------
    // 3a. commerce_orders + commerce_order_items (snake_case — the new
    //     fulfillment surface). status='pending', payment_status='unpaid',
    //     fulfillment_status='pending'. The webhook flips these to
    //     confirmed/paid on checkout.session.completed.
    // ------------------------------------------------------------------
    const commerceOrderId = crypto.randomUUID()
    const commerceOrder = (await repo.create("commerce_orders", {
      id: commerceOrderId,
      tenant_id: TENANT_ID,
      customer_id: customer?.id || null,
      customer_email: String(email).toLowerCase(),
      email: String(email).toLowerCase(),
      subtotal: fmt(subtotalCents),
      total_amount: fmt(totalCents),
      ...(discount.applied && discount.couponId ? { coupon_id: discount.couponId } : {}),
      status: "pending",
      payment_status: "unpaid",
      fulfillment_status: "pending",
      fulfillment_method: isPickup ? "pickup" : "ship",
      ...(shippingAddress ? { shipping_address: shippingAddress } : {}),
      ...(notes ? { notes: String(notes).slice(0, 500) } : {}),
      metadata: {
        flow_type: "shop",
        source: "shop_checkout",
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
        ...(giftCard
          ? {
              gift_card: {
                card_id: giftCard.id,
                last4: giftCard.cardNumber.slice(-4),
                applied_cents: giftCardAppliedCents,
                debited: false,
              },
            }
          : {}),
        ...(unifiedLines.length
          ? { unified_lines: unifiedLines, unified_cents: unifiedCents }
          : {}),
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
          console.error("[shop/checkout] commerce_order_items insert failed:", e?.message)
        }
      }
    }

    // ------------------------------------------------------------------
    // 3a-2. Seller attribution (tree §5) — the writers every seller order
    //     surface and the earnings accrual engine read for. The order
    //     above stays THE customer/payment record (every line, the full
    //     charged total, the Stripe ids, the one receipt). What its
    //     lines mean for sellers resolves here:
    //       - exactly one seller across the lines → stamp THIS order
    //         (metadata.seller_id + the seller_orders bridge row) via
    //         attributeCommerceOrder, as always;
    //       - two or more sellers → splitCommerceOrderBySeller creates
    //         one child order per seller (their lines only, their
    //         totals, their discount share, linked split_from /
    //         order_group_id to this order), and each child is stamped
    //         + bridged + notified through the same attribution writer.
    //         Platform/Dropshift lines stay on this order. Before the
    //         split existed, a mixed order was stamped with NOTHING —
    //         no seller could see it, be notified, or accrue from it.
    //     Failure-isolated: attribution/split never breaks checkout.
    //     The adapter is pgQueryStrict on purpose: pgQuery swallows
    //     every error into [], which inside the writers reads as "order
    //     missing" / "no seller" — a failed write would be
    //     indistinguishable from a platform order and never logged.
    //     Strict queries throw, so a real failure reaches the catch
    //     with its actual cause while checkout still completes. If the
    //     split fails here, the webhook's paid backfill retries it.
    // ------------------------------------------------------------------
    let attributedSellerId: string | null = null
    if (commerceOrder?.id) {
      try {
        const strictQ = (sql: string, params: unknown[]) =>
          pgQueryStrict<Record<string, unknown>>(sql, params)
        const customerName =
          [customer?.firstName, customer?.lastName].filter(Boolean).join(" ").trim() || null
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
          if (attr.attributed) {
            attributedSellerId = attr.sellerId
          } else if (attr.reason === "mixed") {
            console.error(
              "[shop/checkout] order spans multiple sellers but could not be split (a line resolves to more than one seller); left unattributed:",
              commerceOrder.id,
            )
          }
        }
      } catch (e: any) {
        console.error("[shop/checkout] seller attribution failed:", e?.message)
      }
    }

    // ------------------------------------------------------------------
    // 3a-3. Count the redemption (usage_count on the coupon + promotion)
    //     — the register counts it inside its sale; the shop counts it
    //     when the order carrying the discount is created.
    //     Failure-isolated: a counter must never break checkout.
    // ------------------------------------------------------------------
    if (discount.applied && commerceOrder?.id) {
      try {
        await recordShopRedemption(discount)
      } catch (e: any) {
        console.error("[shop/checkout] redemption count failed:", e?.message)
      }
    }

    // ------------------------------------------------------------------
    // 3b. Legacy orders table was removed in the enterprise migration
    // (the live schema has commerce_orders only). commerce_orders from 3a
    // is the single source of truth. Skip the legacy write entirely.
    // ------------------------------------------------------------------
    const order = { id: commerceOrder?.id || commerceOrderId } as any

    // ------------------------------------------------------------------
    // 3c. When an offer discounted this order, the Stripe session must
    //     charge the SAME total the order record carries. Stripe promotion
    //     codes (allow_promotion_codes) can't be combined with an applied
    //     discount, so the commerce discount is mirrored as a one-off
    //     Stripe coupon for exactly the computed amount — the order stays
    //     the source of truth, Stripe just collects it. If the mirror
    //     can't be created, refuse honestly rather than charge full
    //     price against a discounted order record.
    // ------------------------------------------------------------------
    let stripeCouponId: string | null = null
    const mirrorCents = discountCents + giftCardAppliedCents
    if (mirrorCents > 0) {
      try {
        const sc = await getStripe().coupons.create({
          amount_off: mirrorCents,
          currency: "usd",
          duration: "once",
          name: (
            [
              discount.applied ? discount.promotionName || discount.couponCode || "Offer" : null,
              giftCard ? `Gift card ··${giftCard.cardNumber.slice(-4)}` : null,
            ]
              .filter(Boolean)
              .join(" + ") || "Savings"
          ).slice(0, 40),
        })
        stripeCouponId = sc.id
      } catch (e: any) {
        console.error("[shop/checkout] Stripe discount mirror failed:", e?.message)
        return NextResponse.json(
          { error: "We couldn't apply your offer at payment — please remove it and try again, or contact us for help." },
          { status: 502 },
        )
      }
    }

    // ------------------------------------------------------------------
    // 3d. DESTINATION CHARGE (BL-1 — the decided money model, Sunny
    //     2026-10-14): when the whole order belongs to ONE third-party
    //     seller who has a charges-enabled Stripe Connect account, the
    //     charge rides payment_intent_data as a destination charge —
    //     the payload library's exact fragment (application fee +
    //     transfer_data.destination + its metadata contract): Stripe
    //     strips the application fee (the payments layer's referral
    //     fee, resolved by lib/sellers/connect the accrual engine's own
    //     way) and the net transfers to the seller's account at charge
    //     time, locked by the account's payout-delay window.
    //     Everything else — first-party/platform orders, split
    //     multi-seller orders, sellers not yet connected, orders whose
    //     fee doesn't resolve — keeps today's direct charge, and the
    //     collect-then-transfer leg (accrual → wallet → payout
    //     execution) carries the money instead. A buyer is never
    //     blocked by a seller's onboarding state.
    //     Failure-isolated: a resolution/stamp failure logs and the
    //     checkout completes as a direct charge; the webhook's
    //     destination-stamp backfill covers a stamp that didn't land.
    // ------------------------------------------------------------------
    let destinationCharge: SellerDestinationCharge | null = null
    if (commerceOrder?.id && attributedSellerId && totalCents > 0) {
      try {
        const pgc = {
          query: async (sql: string, params?: unknown[]) => ({
            rows: await pgQueryStrict<Record<string, unknown>>(sql, params ?? []),
          }),
        }
        destinationCharge = await resolveSellerDestinationCharge(pgc as any, {
          tenantId: TENANT_ID,
          sellerId: attributedSellerId,
          amountCents: totalCents,
        })
      } catch (e: any) {
        console.error("[shop/checkout] destination charge resolution failed:", e?.message)
        destinationCharge = null
      }
    }
    const destIntent = destinationCharge
      ? buildDestinationChargeIntentPayload({
          amountCents: totalCents,
          applicationFeeCents: destinationCharge.applicationFeeCents,
          destinationAccountId: destinationCharge.destinationAccountId,
          tenantId: TENANT_ID,
          sellerId: destinationCharge.sellerId,
          orderId: String(commerceOrder?.id || commerceOrderId),
          description: `Order ${commerceOrder?.id || commerceOrderId} — All About Pawz`,
        })
      : null
    const paymentIntentData = {
      ...(destIntent
        ? {
            application_fee_amount: destIntent.application_fee_amount,
            transfer_data: destIntent.transfer_data,
            description: destIntent.description,
            metadata: destIntent.metadata,
          }
        : {}),
      ...(stripeCustomerId ? { setup_future_usage: "off_session" as const } : {}),
    }

    // ------------------------------------------------------------------
    // 4. Stripe Checkout Session — metadata.flow_type='shop' so the webhook
    //    recognizes it. metadata.commerce_order_id lets the webhook UPDATE
    //    the commerce_orders row (no duplicate insert). metadata.cart_items
    //    is JSON-stringified so the webhook can decrement inventory without
    //    re-resolving the cart.
    //
    //    TAX WIRING (owner directive): automatic_tax enabled — Stripe Tax is
    //    active on this account (TN head office) — with customer_update so
    //    the included tax recomputes from the collected billing/shipping
    //    address. If the platform ever returns a tax-side error, retry once
    //    WITHOUT tax params so checkout itself can never break.
    // ------------------------------------------------------------------
    // Affiliate attribution for this session — resolved once, carried
    // in the Stripe metadata for the webhook's conversion writer and
    // on the success URL for the GA4 purchase event. The /r/[code]
    // tracking cookie wins when present; when it is absent and the
    // buyer's applied discount is an affiliate-issued promo code, the
    // issuing affiliate is credited instead (the code is an explicit
    // act at checkout — but it never overrides a tracked click).
    let affiliateCode = req.cookies.get(AFFILIATE_COOKIE)?.value || ""
    if (!affiliateCode && discount.applied && discount.kind === "coupon" && discount.couponId) {
      try {
        const { affiliateLinkCodeForCoupon } = await import("@/lib/affiliate-promo")
        affiliateCode = (await affiliateLinkCodeForCoupon(discount.couponId)) || ""
      } catch {
        affiliateCode = ""
      }
    }
    // Branding for the hosted page (logo + brand colors, resolved once
    // and cached — see lib/checkout/stripe-branding).
    const branding = await getCheckoutBranding(getStripe(), origin).catch(() => null)
    const sessionBase = {
      mode: "payment",
      line_items: lineItems,
      ...(stripeCustomerId
        ? { customer: stripeCustomerId }
        : { customer_email: email }),
      ...(Object.keys(paymentIntentData).length > 0
        ? { payment_intent_data: paymentIntentData }
        : {}),
      ...(isPickup
        ? {}
        : {
            shipping_address_collection: { allowed_countries: ["US"] },
            phone_number_collection: { enabled: true },
            shipping_options: [
              {
                shipping_rate_data: {
                  type: "fixed_amount",
                  fixed_amount: { amount: 0, currency: "usd" },
                  display_name: "Complimentary standard shipping (5–7 business days)",
                },
              },
            ],
          }),
      billing_address_collection: "auto",
      // An applied commerce discount and Stripe's own promotion-code
      // field are mutually exclusive on a session — when our offer is
      // applied, the mirrored coupon carries the discount; otherwise
      // Stripe promo codes stay available exactly as before.
      ...(stripeCouponId
        ? { discounts: [{ coupon: stripeCouponId }] }
        : { allow_promotion_codes: true }),
      metadata: {
        orderId: order?.id || "",
        commerceOrderId: commerceOrder?.id || commerceOrderId,
        customerId: customer?.id || "",
        flow_type: "shop",
        deliveryMethod: isPickup ? "pickup" : "ship",
        ...(giftCard
          ? {
              gift_card_applied_cents: String(giftCardAppliedCents),
              gift_card_last4: giftCard.cardNumber.slice(-4),
            }
          : {}),
        // Stripe metadata values cap at 500 chars — see
        // lib/checkout/cart-metadata. The webhook resolves the full
        // items from the order's commerce_order_items rows.
        cart_items: cartItemsMetadata(orderItems),
        customer_name: [customer?.firstName, customer?.lastName].filter(Boolean).join(" ").trim(),
        // Affiliate attribution (BL-4): the /r/[code] cookie rides into
        // Stripe metadata; the webhook's conversion writer resolves it
        // when this order is paid.
        affiliate_code: affiliateCode,
        ...(destinationCharge
          ? {
              seller_id: destinationCharge.sellerId,
              destination_charge: "true",
            }
          : {}),
      },
      // The affiliate code rides the success return as a query param so
      // the confirmation page can stamp it on the GA4 purchase event
      // (the attribution cookie is httpOnly — the browser's analytics
      // layer cannot read it). Same value the metadata carries below.
      success_url: `${origin}/shop?checkout=success&session_id={CHECKOUT_SESSION_ID}${affiliateCode ? `&affiliate_code=${encodeURIComponent(affiliateCode)}` : ""}`,
      cancel_url: `${origin}/shop?checkout=cancel`,
    }

    // ------------------------------------------------------------------
    // Session create ladder (owner directive 2026-10-24, mechanism
    // corrected the same day): every payment method the account can
    // actually offer must be VISIBLE on the hosted page. The methods
    // come from the account's own payment method CONFIGURATION
    // (lib/checkout/payment-methods) — never a hardcoded type list.
    // The hardcoded list is what killed checkout platform-wide: the
    // account's default configuration doesn't offer amazon_pay /
    // klarna, naming them in payment_method_types made Stripe reject
    // every create with "Invalid object", and the rejection matched
    // none of the old string matchers, so all attempts failed alike.
    // (The session's branding logo file id was rejected the same way;
    // branding no longer carries a logo — see stripe-branding.ts.)
    // The ladder degrades configuration → dashboard default and
    // tax → no tax; a branding-shaped rejection drops branding. A
    // dormant method or a tax error can never block checkout.
    // customer_update rides only when a Stripe customer is attached —
    // Stripe rejects it next to customer_email.
    // ------------------------------------------------------------------
    let session: Stripe.Checkout.Session | undefined
    {
      const pmc = await resolveCheckoutPaymentConfig(getStripe()).catch(() => null)
      // PayPal-only entry: attempted only when PayPal's availability
      // is unknown (no configuration resolved) or the resolved
      // configuration actually offers it — otherwise the entry
      // degrades to the full session, exactly as its contract states.
      const paypalAttempt = paypalOnly && (!pmc || pmc.availableTypes.includes("paypal"))
      type Attempt = { pmc: boolean; tax: boolean; paypalOnly: boolean }
      const attempts: Attempt[] = [
        ...(paypalAttempt ? [{ pmc: false, tax: true, paypalOnly: true } as Attempt] : []),
        { pmc: true, tax: true, paypalOnly: false },
        { pmc: true, tax: false, paypalOnly: false },
        { pmc: false, tax: true, paypalOnly: false },
        { pmc: false, tax: false, paypalOnly: false },
      ]
      let withBranding = true
      let lastErr: unknown = null
      for (let i = 0; i < attempts.length && !session; i++) {
        const att = attempts[i]
        try {
          session = await getStripe().checkout.sessions.create({
            ...sessionBase,
            ...(withBranding ? (branding ?? {}) : {}),
            ...(att.paypalOnly
              ? {
                  payment_method_types: [
                    "paypal",
                  ] as Stripe.Checkout.SessionCreateParams.PaymentMethodType[],
                }
              : att.pmc && pmc
                ? { payment_method_configuration: pmc.configurationId }
                : {}),
            ...(att.tax
              ? {
                  automatic_tax: { enabled: true },
                  ...(stripeCustomerId
                    ? { customer_update: { address: "auto", shipping: "auto" } }
                    : {}),
                }
              : {}),
          } as Stripe.Checkout.SessionCreateParams)
        } catch (e: any) {
          lastErr = e
          const param = String(e?.param || "")
          if (withBranding && param.startsWith("branding_settings")) {
            // Branding must never break a create: drop it and retry
            // this same attempt shape without it.
            withBranding = false
            i--
            console.error("[shop/checkout] branding rejected — retrying without it:", e?.message)
            continue
          }
          console.error(
            `[shop/checkout] session create failed (pmc=${att.pmc && !!pmc}, tax=${att.tax}, paypalOnly=${att.paypalOnly}) — next rung:`,
            e?.message,
          )
        }
      }
      if (!session) {
        throw lastErr instanceof Error ? lastErr : new Error("Checkout session could not be created.")
      }
    }

    // Persist the Stripe session id back onto the commerce_orders row.
    if (commerceOrder?.id) {
      await repo.update("commerce_orders", commerceOrder.id, {
        stripe_checkout_id: session.id,
      } as any)
    }

    // Record the destination charge on the order (BL-1): the stamp is
    // the accrual engine's contract — a stamped order's net already
    // moved at charge time, so accrual records it without creating a
    // payout (no double payment). Failure-isolated: the webhook's
    // destination-stamp backfill re-derives it from the PaymentIntent
    // at paid time if this write didn't land.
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
        console.error("[shop/checkout] destination charge stamp failed:", e?.message)
      }
    }

    // Activity log (non-fatal)
    try {
      await repo.create("activity_log", {
        entity: "order",
        entityId: commerceOrder?.id || commerceOrderId,
        action: "order_placed",
        summary: `Order placed — ${orderItems.length} item(s), ${fmt(totalCents)}${discountCents > 0 ? ` (after ${fmt(discountCents)} offer savings)` : ""} (${isPickup ? "pickup" : "shipping"})`,
      })
    } catch { /* ignore */ }

    // ------------------------------------------------------------------
    // 5. SALON ALERT (owner direction: every captured business event —
    //    bookings, subscription events, shop orders — lands in the salon
    //    inbox as an email). Fire-and-forget: a mail failure must never
    //    break checkout. The alert identifies the customer, every item,
    //    the totals, and the delivery method / ship-to.
    // ------------------------------------------------------------------
    const orderNumber = `ORD-${String(commerceOrder?.id || commerceOrderId).replace(/-/g, "").slice(0, 8).toUpperCase()}`
    const customerName =
      [customer?.firstName, customer?.lastName].filter(Boolean).join(" ").trim() ||
      String(email).split("@")[0]
    // Awaited (still failure-isolated by .catch): on serverless the
    // response returning can freeze the invocation before a
    // fire-and-forget send finishes, leaving the alert stuck QUEUED.
    await sendOrderPlacedAlert({
      customerId: customer?.id,
      customerName,
      email: String(email),
      phone: phone ? String(phone) : "",
      orderNumber,
      items: orderItems.map((oi) => ({ name: oi.name, qty: oi.quantity, price: oi.unitPrice })),
      subtotal: fmt(subtotalCents),
      shipping: isPickup ? "Pickup at the salon" : "Complimentary standard shipping",
      tax: "Calculated at checkout",
      total: fmt(totalCents),
      ...(shippingAddress ? { shipTo: shippingAddress } : {}),
      orderId: commerceOrder?.id || commerceOrderId,
    }).catch((e: any) => console.error("[shop/checkout] order alert failed:", e?.message))

    return NextResponse.json({
      url: session.url,
      sessionId: session.id,
      orderId: commerceOrder?.id || commerceOrderId,
      commerceOrderId: commerceOrder?.id || commerceOrderId,
      ...(discount.applied
        ? { discount: fmt(discountCents), couponCode: discount.couponCode }
        : {}),
      ...(giftCard
        ? { giftCardApplied: fmt(giftCardAppliedCents), giftCardLast4: giftCard.cardNumber.slice(-4) }
        : {}),
    })
  } catch (e: any) {
    console.error("[shop/checkout]", e)
    return NextResponse.json({ error: e.message || "Checkout failed" }, { status: 500 })
  }
}
