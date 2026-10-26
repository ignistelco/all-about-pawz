import { NextRequest, NextResponse, after } from "next/server"
import Stripe from "stripe"
import { repo } from "@/lib/repo"
import { AFFILIATE_COOKIE } from "@/lib/affiliate"
import { cartItemsMetadata } from "@/lib/checkout/cart-metadata"
import { callbackBase } from "@/lib/site-url"
import { pgQueryStrict } from "@/lib/pg"
import { resolveShopLines } from "@/lib/shop/checkout-lines"
import { resolveShopDiscount, recordShopRedemption, type ShopDiscount } from "@/lib/shop/promo"
import type { PromoLine } from "@/lib/enterprise/promotions"
import { sendOrderPlacedAlert, sendOrderReceipt } from "@/lib/email"
import { validateGiftCardForCheckout, redeemGiftCardForOrder, type GiftCardRow } from "@/lib/gift-cards"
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
import { hasFreeShipping } from "@/lib/shipping-club"
import { ensureStripeCustomerForRecord } from "@/lib/stripe-customer"
import { resolveTenantId } from "@/lib/tenant-id";

// POST /api/shop/checkout/intent
// Body: { items: [{productId, quantity}], deliveryMethod: "ship"|"pickup",
//         email, phone, address, addressLine2, city, state, postalCode, notes,
//         couponCode? }
//
// The CUSTOM on-site checkout (Jaizon 2026-10-21: forcing the hosted
// Stripe page was wrong — wrong logo, not our site). This runs the SAME
// pipeline as POST /api/shop/checkout (server-side price verification
// via resolveShopLines, offer/coupon machinery, commerce_orders write,
// seller attribution + split, redemption count, salon alert) and then
// creates a Stripe PaymentIntent instead of a hosted Checkout Session.
// The client confirms it in-page with the Payment Element (cards +
// the remaining Stripe methods) and the Express Checkout Element
// (Apple Pay / Google Pay / PayPal / Link / Klarna / Amazon Pay —
// every wallet authenticates through Stripe and returns to the page);
// the webhook's payment_intent.succeeded handler finalizes the order
// through the same mark-paid path as the hosted flow
// (metadata.flow_type='shop' + commerceOrderId). Prices are final —
// shipping is baked in and tax is inclusive — so the PI amount is
// exactly the order total.
//
// UNIFIED CHECKOUT (2026-10-23): this route is now the ONE shop charge
// path. The bag page (/checkout), the PDP express buy box, and the
// quick-checkout modal all create their PaymentIntent here (the PDP /
// modal pass source: "express_checkout" / "quick_checkout" and, for a
// Reship plan, plan: "reship"). The former /api/shop/express-checkout
// dialect is retired; the hosted Session route keeps serving its
// non-bag consumers (checkout island, §19.3 consult/Rx pages).
//
// GUEST CHECKOUT: the session route's sign-in gate stays on that route;
// this surface (the custom checkout page + quick checkout) accepts a
// guest with a valid email, per the quick-checkout design. A signed-in
// session still wins attribution when present.
//
// GIFT CARDS: body.giftCardCode applies a gift card as a tender after any
// offer (section 2d). The PI charges only the remainder; when the card
// covers the whole total the order finalizes in-route (section 4). The
// debit itself lands at paid time via redeemGiftCardForOrder.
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
  // Guest checkout (see header): a valid body email suffices on this
  // surface; the session, when present, drives attribution below.

  const {
    items, deliveryMethod = "ship",
    phone, notes,
  } = body
  // Email: the body's valid email wins; a signed-in session's email is
  // the fallback (the PDP buy box and quick modal don't always hold an
  // email for a signed-in shopper — the retired express route resolved
  // it from the session the same way). The gate below still refuses
  // when neither source yields a valid address.
  const email =
    (typeof body?.email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())
      ? body.email.trim()
      : "") || String(user?.email || "")
  // Which unified surface created the intent — stamped on the order +
  // PI metadata so the three surfaces stay distinguishable in the
  // ledger exactly as the retired express route's orders were.
  const source: "custom_checkout" | "express_checkout" | "quick_checkout" =
    body?.source === "express_checkout" || body?.source === "quick_checkout"
      ? body.source
      : "custom_checkout"
  // An offer code attached to the bag (Offers page APPLY or typed into
  // the bag) rides along here and is honored in section 2c — validated
  // against the coupon machinery, never trusted from the client.
  const couponCode: string | null =
    typeof body?.couponCode === "string" && body.couponCode.trim()
      ? body.couponCode.trim()
      : null
  // A gift card code is a TENDER, not a discount: it is validated here,
  // recorded on the order, and debited only when the order is paid (see
  // lib/gift-cards redeemGiftCardForOrder). It applies AFTER any offer —
  // the card covers what the customer still owes.
  const giftCardCode: string | null =
    typeof body?.giftCardCode === "string" && body.giftCardCode.trim()
      ? body.giftCardCode.trim()
      : null

  if (!Array.isArray(items) || items.length === 0) {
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
    const freeShipping = await hasFreeShipping(String(user?.email || email))
    const resolved = await resolveShopLines(items, { freeShipping })
    if (!resolved.ok) {
      return NextResponse.json({ error: resolved.error }, { status: resolved.status })
    }

    // 1b. RESHIP (subscribe & save) — the PDP buy box's plan rides the
    //     unified route now. Same rule the retired express route ran:
    //     a single-line order whose line is autoship-eligible gets 35%
    //     off the FIRST order's unit price, capped at $20 per unit, and
    //     the discounted unit price IS the order price (the express
    //     route wrote it into the order items the same way). Applied
    //     before offers, exactly as it stood alone there.
    let reshipDiscountCents = 0
    if (
      body?.plan === "reship" &&
      resolved.lines.length === 1 &&
      resolved.lines[0].reshipEligible === true &&
      resolved.lines[0].unitCents != null
    ) {
      const line = resolved.lines[0]
      const perUnit = Math.min(Math.floor((line.unitCents as number) * 0.35), 2000)
      if (perUnit > 0) {
        reshipDiscountCents = perUnit * line.quantity
        line.unitCents = (line.unitCents as number) - perUnit
      }
    }
    const subtotalCents = resolved.subtotalCents - reshipDiscountCents

    const orderItems: { productId: string; name: string; quantity: number; unitPrice: string }[] = []
    for (const line of resolved.lines) {
      // (PaymentIntent collects the verified total directly — no
      // per-line Stripe price objects on this surface.)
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
    const sessionEmail = String(user?.email || email || "").toLowerCase()
    const all = (await repo.list("customers")) as any[]
    const customer =
      all.find(
        (c: any) =>
          String(c.email || "").toLowerCase() === sessionEmail ||
          (user?.authUserId ? c.userId === user.authUserId : false),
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
    const totalCents = Math.max(0, subtotalCents - discountCents)

    // ------------------------------------------------------------------
    // 2d. GIFT CARD TENDER — validated against the live card (status +
    //     balance), never trusted from the client. An invalid card
    //     REFUSES the checkout with the plain reason, exactly like an
    //     inapplicable coupon — never a silent full-price charge. The
    //     application is recorded on the order in 3a; the DEBIT happens
    //     at paid time. stripeDueCents is what Stripe must still collect.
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
    }
    const stripeDueCents = totalCents - giftCardAppliedCents
    const giftCardOnly = giftCardAppliedCents > 0 && stripeDueCents === 0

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
        source,
        cart_items: orderItems,
        ...(reshipDiscountCents > 0
          ? { plan: "reship", reship_discount_cents: reshipDiscountCents }
          : {}),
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
    // 4. Stripe PaymentIntent — the custom checkout confirms in-page.
    //    metadata mirrors the hosted flow (flow_type='shop',
    //    commerceOrderId, cart_items) so the webhook's
    //    payment_intent.succeeded handler runs the same mark-paid path.
    //    The amount is what Stripe must still collect: the order total
    //    net of any offer AND net of the gift card tender (prices are
    //    final — shipping baked in, tax inclusive).
    //
    //    GIFT CARD COVERS EVERYTHING (stripeDueCents = 0): there is no
    //    Stripe payment to make, so the order finalizes HERE — the same
    //    paid-flip + unified-ledger write the webhook-less providers use
    //    (finalizeQuickOrderPaid), then the card is debited and the
    //    receipt sent. The client gets giftCardOnly and goes straight to
    //    the confirmation.
    // ------------------------------------------------------------------
    // ------------------------------------------------------------------
    // 3d. DESTINATION CHARGE (BL-1 — the decided money model): same
    //     rule as the hosted checkout (see /api/shop/checkout §3d).
    //     When the whole order belongs to ONE third-party seller with a
    //     charges-enabled Connect account, the PaymentIntent is created
    //     from the payload library's destination-charge builder — the
    //     application fee (the payments layer's referral fee, resolved
    //     the accrual engine's own way) is stripped at the charge and
    //     the net transfers to the seller's account, locked by its
    //     payout-delay window. The builder's card-only
    //     payment_method_types default (written for the POS /
    //     payment-link legs) is replaced by this surface's
    //     automatic_payment_methods — the Payment Element needs wallet
    //     methods too; every money field comes from the builder.
    //     A gift-card tender keeps the order on the direct charge: the
    //     Stripe charge then covers only part of the order total, and
    //     a destination transfer priced on the full total would move
    //     money the charge never collected — the collect-then-transfer
    //     leg carries gift-card orders whole, as it does today.
    //     Failure-isolated exactly like attribution above.
    // ------------------------------------------------------------------
    let destinationCharge: SellerDestinationCharge | null = null
    if (
      commerceOrder?.id &&
      attributedSellerId &&
      giftCardAppliedCents === 0 &&
      stripeDueCents > 0 &&
      stripeDueCents === totalCents
    ) {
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

    let paymentIntent: Stripe.PaymentIntent | null = null
    if (giftCardOnly && !commerceOrder?.id) {
      // No order row, no finalize — never tell the customer a gift-card
      // order succeeded when nothing was recorded.
      return NextResponse.json(
        { error: "We couldn't record your order. You have not been charged — try again." },
        { status: 500 },
      )
    }
    if (!giftCardOnly) {
      paymentIntent = await getStripe().paymentIntents.create({
        amount: stripeDueCents,
        currency: "usd",
        // The shop method set is pinned HERE, at our layer (owner
        // ruling, same as the checkout attempt engine): card + Link
        // on; Apple Pay / Google Pay ride the card rails through the
        // Express Checkout Element. PayPal is NEVER offered — the
        // merchant PayPal account is PAYEE_ACCOUNT_RESTRICTED — and
        // neither are the other redirect methods (Klarna / Cash App /
        // Amazon Pay). automatic_payment_methods is deliberately NOT
        // used: it would offer whatever the account configuration
        // enables and drift from this ruling.
        payment_method_types: ["card", "link"],
        ...(stripeCustomerId
          ? { customer: stripeCustomerId, setup_future_usage: "off_session" }
          : { receipt_email: String(email).toLowerCase() }),
        ...(destIntent
          ? {
              application_fee_amount: destIntent.application_fee_amount,
              transfer_data: destIntent.transfer_data,
            }
          : {}),
        description: destIntent?.description || `Order ${commerceOrder?.id || commerceOrderId} — All About Pawz`,
        metadata: {
          orderId: order?.id || "",
          commerceOrderId: commerceOrder?.id || commerceOrderId,
          customerId: customer?.id || "",
          flow_type: "shop",
          source,
          ...(reshipDiscountCents > 0
            ? { plan: "reship", reship_discount_cents: String(reshipDiscountCents) }
            : {}),
          deliveryMethod: isPickup ? "pickup" : "ship",
          // Stripe metadata values cap at 500 chars — the full cart
          // JSON overflows on multi-item carts and Stripe rejects the
          // create (checkout dies on "Preparing…"). The metadata-safe
          // form fits always; the webhook resolves full items from
          // the order's commerce_order_items rows.
          cart_items: cartItemsMetadata(orderItems),
          customer_name: [customer?.firstName, customer?.lastName].filter(Boolean).join(" ").trim(),
          // Affiliate attribution (BL-4): /r/[code] cookie → metadata;
          // the webhook's conversion writer resolves it when paid.
          affiliate_code: req.cookies.get(AFFILIATE_COOKIE)?.value || "",
          ...(giftCard
            ? {
                gift_card_applied_cents: String(giftCardAppliedCents),
                gift_card_last4: giftCard.cardNumber.slice(-4),
              }
            : {}),
          // The payload library's PI metadata contract — the webhook's
          // destination-stamp backfill keys on it.
          ...(destIntent ? destIntent.metadata : {}),
        },
      })

      // Persist the PaymentIntent id back onto the commerce_orders row.
      if (commerceOrder?.id) {
        await repo.update("commerce_orders", commerceOrder.id, {
          stripe_payment_intent_id: paymentIntent.id,
        } as any)
      }

      // Record the destination charge on the order (BL-1): the stamp
      // is the accrual engine's contract — a stamped order's net
      // already moved at charge time, so accrual records it without
      // creating a payout (no double payment). Failure-isolated: the
      // webhook's destination-stamp backfill re-derives it from the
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
          console.error("[shop/checkout] destination charge stamp failed:", e?.message)
        }
      }
    } else if (commerceOrder?.id) {
      try {
        await finalizeQuickOrderPaid({
          orderId: commerceOrder.id,
          provider: "gift_card",
          providerRef: `giftcard_${commerceOrder.id}`,
        })
        await redeemGiftCardForOrder(commerceOrder.id)
        try {
          const { enrollCustomer } = await import("@/lib/auth/enroll-customer")
          await enrollCustomer({ email: String(email).toLowerCase(), source: "purchase" })
        } catch { /* CRM enrollment is best-effort, same as the webhook */ }
        await sendOrderReceipt({
          customerId: customer?.id || undefined,
          email: String(email).toLowerCase(),
          firstName: [customer?.firstName].filter(Boolean).join(" ") || String(email).split("@")[0],
          orderNumber: `ORD-${String(commerceOrder.id).replace(/-/g, "").slice(0, 8).toUpperCase()}`,
          items: orderItems.map((oi) => ({ name: oi.name, qty: oi.quantity, price: oi.unitPrice })),
          subtotal: fmt(subtotalCents),
          shipping: isPickup ? "Pickup at the salon" : "Complimentary standard shipping",
          tax: "Included",
          total: fmt(totalCents),
          ...(shippingAddress ? { shipTo: shippingAddress } : {}),
          orderId: commerceOrder.id,
        }).catch((e: any) => console.error("[shop/checkout] gift-card receipt failed:", e?.message))
      } catch (e: any) {
        console.error("[shop/checkout] gift-card-only finalize failed:", e?.message)
        return NextResponse.json(
          { error: "Your gift card covers this order, but we couldn't complete it. You have not been charged — try again." },
          { status: 500 },
        )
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
    // Sent via after(): the response returns as soon as the PaymentIntent
    // exists, and Vercel keeps the invocation alive until the callback
    // settles — the supported replacement for both failure modes this
    // block has had (bare fire-and-forget can be frozen mid-send on
    // serverless, leaving the alert stuck QUEUED; awaiting it inline put
    // a Resend round trip on the shopper's "Continue to payment" wait —
    // measured live 2026-10-22: this route answered in 6.6–10.4s while
    // the same pipeline minus the alert answers in ~4.4s). The alert is
    // an internal notification; it must never gate the payment step.
    after(async () => {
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
    })

    return NextResponse.json({
      clientSecret: paymentIntent?.client_secret || null,
      giftCardOnly,
      orderId: commerceOrder?.id || commerceOrderId,
      commerceOrderId: commerceOrder?.id || commerceOrderId,
      // The confirmation destination the PDP / modal express flows
      // return to (the retired express route minted the same URL).
      successUrl: `${origin}/shop?checkout=success&order_id=${commerceOrder?.id || commerceOrderId}`,
      totalCents,
      dueCents: stripeDueCents,
      subtotalCents,
      ...(discount.applied
        ? { discount: fmt(discountCents), discountCents, couponCode: discount.couponCode }
        : {}),
      ...(giftCard
        ? { giftCardAppliedCents, giftCardLast4: giftCard.cardNumber.slice(-4) }
        : {}),
    })
  } catch (e: any) {
    console.error("[shop/checkout]", e)
    return NextResponse.json({ error: e.message || "Checkout failed" }, { status: 500 })
  }
}
