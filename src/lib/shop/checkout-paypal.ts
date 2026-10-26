import "server-only"

// ---------------------------------------------------------------------------
// shop/checkout-paypal.ts — the PayPal CUSTOM payment method for the
// custom checkout page (Marketplace Closed-Loop Contract; the
// follow-up the checkout build seamed as PayPalCustomMethodSlot).
//
// PayPal here is the business's OWN PayPal account (lib/paypal.ts —
// the one credential gate), NOT a Stripe payment method: Stripe's
// PayPal serves EU/UK businesses only (CALLBACK-RESEARCH §6), and
// this is a US account. The flow is the honest one the research
// describes: the shopper picks PayPal on OUR page, leaves for
// PayPal's site to approve, and returns — the order is the same
// order, created from the same server-canonical quote, locked to the
// same revision discipline as the Stripe attempt:
//
//   CREATE (this module): recompute the quote from the raw inputs;
//   a stale revision answers 409 + the fresh quote and NO PayPal
//   order is created. An open PayPal attempt at the same revision
//   for the same owner is RETRIEVED (its live PayPal order's
//   approval link is re-read server-side) — never duplicated. A new
//   attempt writes the commerce order through the SHARED order
//   pipeline (checkout-attempt.createCheckoutOrderRecord — same
//   lines, snapshot, attribution, split), then creates ONE PayPal
//   order: per-seller purchase units from the pure core, the total
//   exactly the quote's dueCents, return/cancel URLs on our own
//   return route. The provider mapping — metadata.paypal_order_id,
//   the same key the PayPal webhook resolves by — is persisted
//   BEFORE the approval URL reaches the browser.
//
//   CONFIRM (return route): the browser return is NEVER proof. The
//   return resolves the order by the PERSISTED mapping (the token
//   param only locates it), captures server-side, and verifies the
//   capture (status + amount + currency) against the persisted
//   expectation through the pure core. Only a verified capture
//   finalizes.
//
//   FINALIZE: the SAME composition a gift-card-paid order takes —
//   finalizeQuickOrderPaid (guarded paid flip + unified ledger +
//   gift-card tender debit + attribution backfill), then the
//   step-8 fulfillment plan and the step-11 settlement records
//   converge, then the receipt. A PayPal-paid order produces
//   packages and settlements identically to a Stripe-paid one.
//
//   RECONCILE: a read-only-except-finalize pass (status route,
//   return page, webhook) — GET the PayPal order; if a verified
//   capture already exists, apply the finalization (self-heal for a
//   return that crashed between capture and finalize); it NEVER
//   captures — capture is the return route's act alone, so a mere
//   status read can never move money.
// ---------------------------------------------------------------------------

import type { NextRequest } from "next/server"
import { pgQuery, pgQueryStrict } from "@/lib/pg"
import { resolvePaypalConfig, createPaypalOrder, capturePaypalOrder, getPaypalOrder, type PaypalOrderRead } from "@/lib/paypal"
import { buildCheckoutQuote, type CheckoutQuoteInput } from "@/lib/shop/checkout-quote"
import type { CheckoutQuote } from "@/lib/shop/checkout-quote-core"
import {
  createCheckoutOrderRecord,
  scopeOwnsOrder,
  type OwnerScope,
} from "@/lib/shop/checkout-attempt"
import {
  captureDecisionFor,
  expectedPaypalDueCents,
  paypalPurchaseUnitsFor,
  paypalStateFor,
  paypalWebhookActionFor,
  type CaptureFacts,
} from "@/lib/shop/paypal-checkout-core"
import { ATTEMPT_TTL_MS, type CheckoutState } from "@/lib/shop/checkout-state"
import { finalizeQuickOrderPaid, getCommerceOrder, parseMoneyToCents } from "@/lib/shop/quick-order"
import { sendOrderReceipt } from "@/lib/email"
import { resolveTenantId } from "@/lib/tenant-id"

const TENANT_ID = resolveTenantId()
const fmt = (cents: number) => `$${(cents / 100).toFixed(2)}`

// --- Order loading -----------------------------------------------------------

type PaypalOrderRow = {
  id: string
  payment_status: string | null
  stripe_payment_intent_id: string | null
  metadata: Record<string, unknown> | null
  customer_email: string | null
  total_amount: string | null
}

const ROW_COLS = "id::text AS id, payment_status, stripe_payment_intent_id, metadata, customer_email, total_amount"

async function loadOrderRow(orderId: string): Promise<PaypalOrderRow | null> {
  const rows = await pgQuery<PaypalOrderRow>(
    `SELECT ${ROW_COLS} FROM public.commerce_orders WHERE id = $1 LIMIT 1`,
    [orderId],
  ).catch(() => [])
  return rows[0] ?? null
}

/** Resolve an order by its PERSISTED PayPal mapping — the only
 *  resolution the return route and the webhook trust. Return params
 *  locate; this mapping decides. */
export async function loadOrderByPaypalId(paypalOrderId: string): Promise<PaypalOrderRow | null> {
  if (!paypalOrderId) return null
  const rows = await pgQuery<PaypalOrderRow>(
    `SELECT ${ROW_COLS} FROM public.commerce_orders
      WHERE metadata->>'paypal_order_id' = $1
      ORDER BY created_at DESC
      LIMIT 1`,
    [paypalOrderId],
  ).catch(() => [])
  return rows[0] ?? null
}

function paypalMeta(row: PaypalOrderRow): { orderId: string; status: string | null; cancelled: boolean } {
  const p = ((row.metadata || {}) as any)?.checkout?.paypal || {}
  return {
    orderId: String((row.metadata as any)?.paypal_order_id || ""),
    status: p.status ? String(p.status) : null,
    cancelled: p.cancelled === true,
  }
}

function expectedDueFor(row: PaypalOrderRow): number | null {
  const applied = ((row.metadata || {}) as any)?.gift_card?.applied_cents
  return expectedPaypalDueCents({
    totalCents: parseMoneyToCents(row.total_amount),
    giftCardAppliedCents: applied != null && Number.isFinite(Number(applied)) ? Number(applied) : null,
  })
}

function factsOf(read: PaypalOrderRead): CaptureFacts {
  return {
    orderStatus: read.status,
    capturedCents: read.capturedCents,
    captureCurrency: read.captureCurrency,
    capturePending: read.capturePending,
    captureDeclined: read.captureDeclined,
  }
}

async function stampPaypalState(orderId: string, patch: Record<string, unknown>): Promise<void> {
  await pgQuery(
    `UPDATE public.commerce_orders
        SET metadata = jsonb_set(
              COALESCE(metadata, '{}'::jsonb),
              '{checkout,paypal}',
              COALESCE(metadata->'checkout'->'paypal', '{}'::jsonb) || $1::jsonb
            )
      WHERE id = $2`,
    [JSON.stringify(patch), orderId],
  ).catch((e: any) => console.error("[shop/checkout/paypal] state stamp failed:", e?.message))
}

// --- Finalization (shared composition) ----------------------------------------

async function ensurePlanForOrder(orderId: string): Promise<void> {
  try {
    const { ensureFulfillmentPlan } = await import("@/lib/fulfillment/plan")
    await ensureFulfillmentPlan(
      async (sql, params) => (await pgQuery(sql, params as any[])) as Record<string, unknown>[],
      { tenantId: TENANT_ID, orderId },
    )
  } catch (e: any) {
    console.error("[shop/checkout/paypal] fulfillment plan failed:", e?.message)
  }
}

async function ensureSettlementsForOrder(orderId: string): Promise<void> {
  try {
    const { recordOrderSettlements, executeDueSettlements } = await import("@/lib/settlement/settlement")
    const client = {
      query: async (text: string, params?: unknown[]) => ({ rows: await pgQuery(text, params as any[]) }),
    }
    const rec = await recordOrderSettlements(client as any, { tenantId: TENANT_ID, orderId })
    if (rec.available && !rec.destination && (rec.recorded > 0 || rec.existing > 0)) {
      await executeDueSettlements(client as any, { tenantId: TENANT_ID, orderId })
    }
  } catch (e: any) {
    console.error("[shop/checkout/paypal] seller settlements failed:", e?.message)
  }
}

async function ensureTaxTransactionForOrder(orderId: string): Promise<void> {
  try {
    const { ensureOrderTaxTransaction } = await import("@/lib/shop/checkout-tax")
    const res = await ensureOrderTaxTransaction(
      async (sql, params) => (await pgQuery(sql, params as any[])) as Record<string, unknown>[],
      { tenantId: TENANT_ID, orderId },
    )
    if (res.recorded) {
      console.log(`[shop/checkout/paypal] tax transaction recorded: order=${orderId} txn=${res.transactionId || res.reason || ""}`)
    }
  } catch (e: any) {
    console.error("[shop/checkout/paypal] tax transaction failed:", e?.message)
  }
}

/** Finalize a VERIFIED PayPal capture — the same composition the
 *  gift-card finalize runs (checkout-attempt.ts): guarded paid flip
 *  + ledger + gift-card debit (inside finalizeQuickOrderPaid), then
 *  the step-8 plan and step-11 settlements converge, then — only
 *  when THIS call flipped the order — the receipt. Idempotent:
 *  a duplicate return/webhook delivery lands on the already-paid
 *  order and re-converges plan + settlements without re-sending
 *  the receipt or re-writing the ledger. */
export async function finalizePaypalOrder(
  orderId: string,
  ctx: { captureId: string | null; payerEmail: string | null },
): Promise<{ ok: boolean; alreadyPaid: boolean }> {
  const finalized = await finalizeQuickOrderPaid({
    orderId,
    provider: "paypal",
    providerRef: ctx.captureId || `paypal_${orderId}`,
  })
  await ensurePlanForOrder(orderId)
  await ensureSettlementsForOrder(orderId)
  await ensureTaxTransactionForOrder(orderId)
  if (!finalized.alreadyPaid) {
    try {
      const { enrollCustomer } = await import("@/lib/auth/enroll-customer")
      const email = ctx.payerEmail || finalized.email
      if (email) await enrollCustomer({ email, source: "purchase" })
    } catch { /* best-effort, same as the webhook */ }
    try {
      const snap = await getCommerceOrder(orderId)
      const email = ctx.payerEmail || finalized.email
      if (email && snap) {
        await sendOrderReceipt({
          customerId: finalized.customerId || undefined,
          email,
          firstName: email.split("@")[0],
          orderNumber: `ORD-${orderId.replace(/-/g, "").slice(0, 8).toUpperCase()}`,
          items: snap.cartItems.map((ci) => ({ name: ci.name, qty: ci.quantity, price: ci.unitPrice })),
          subtotal: snap.totalCents != null ? fmt(snap.totalCents) : "",
          shipping: "See order details",
          tax: "Included",
          total: snap.totalCents != null ? fmt(snap.totalCents) : "",
          orderId,
        })
      }
    } catch (e: any) {
      console.error("[shop/checkout/paypal] receipt failed:", e?.message)
    }
  }
  return { ok: true, alreadyPaid: finalized.alreadyPaid }
}

// --- Create -------------------------------------------------------------------

export type PaypalCreateResult =
  | {
      ok: true
      checkoutId: string
      paypalOrderId: string
      approveUrl: string
      quote: CheckoutQuote
      retrieved: boolean
      alert: Record<string, unknown> | null
    }
  | { ok: false; status: number; error: string; quote?: CheckoutQuote }

export async function createPaypalCheckout(
  req: NextRequest,
  body: Record<string, unknown>,
  owner: OwnerScope,
): Promise<PaypalCreateResult> {
  const cfg = await resolvePaypalConfig()
  if (!cfg.enabled) {
    return { ok: false, status: 503, error: "PayPal is not available yet." }
  }
  if (!cfg.checkoutEnabled) {
    return { ok: false, status: 503, error: "PayPal isn't available right now — card and wallet checkout work as usual." }
  }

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

  // -- The quote gate, identical to the Stripe attempt's: recompute
  //    from the raw inputs; a stale revision is refused with the
  //    fresh quote and NO PayPal order exists for a superseded total.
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
  if (quote.discountRefusal) return { ok: false, status: 400, error: quote.discountRefusal, quote }
  if (quote.giftCardRefusal) return { ok: false, status: 400, error: quote.giftCardRefusal, quote }
  if (!quote.shippingComplete) {
    const blocked = quote.groups.find((g) => g.unavailable)
    return { ok: false, status: 422, error: blocked?.unavailable || "Shipping couldn't be rated for this order.", quote }
  }
  if (quote.giftCardOnly || quote.dueCents <= 0) {
    return { ok: false, status: 400, error: "Your gift card covers this order — no PayPal payment is due.", quote }
  }

  // -- Idempotent retrieval: an open PayPal attempt at this exact
  //    revision for this owner returns its LIVE approval link (read
  //    back from PayPal — a dead/voided order falls through to a
  //    fresh create) instead of minting a second PayPal order.
  const open = await pgQuery<PaypalOrderRow>(
    `SELECT ${ROW_COLS} FROM public.commerce_orders
      WHERE tenant_id = $1
        AND metadata->'checkout'->>'owner_scope' = $2
        AND metadata->'checkout'->>'provider' = 'paypal'
        AND metadata->'checkout'->>'quote_revision' = $3
        AND payment_status = 'unpaid'
      ORDER BY created_at DESC
      LIMIT 3`,
    [TENANT_ID, owner.scope, quote.revision],
  ).catch(() => [])
  for (const row of open) {
    const meta = paypalMeta(row)
    const state = String((row.metadata as any)?.checkout?.state || "")
    // A buyer-cancelled attempt is never re-offered: the shopper
    // starts a fresh PayPal order, and the cancelled one lapses
    // unpaid like any abandoned attempt.
    if (!meta.orderId || meta.cancelled || state === "superseded" || state === "abandoned_expired") continue
    try {
      const read = await getPaypalOrder(meta.orderId)
      if ((read.status === "CREATED" || read.status === "APPROVED") && read.approveUrl) {
        return {
          ok: true,
          checkoutId: row.id,
          paypalOrderId: meta.orderId,
          approveUrl: read.approveUrl,
          quote,
          retrieved: true,
          alert: null,
        }
      }
    } catch { /* fall through — a fresh create is the honest recovery */ }
  }

  // -- Supersede the shopper's previous open attempt (the Stripe
  //    attempt the page prepared, when named): cancel its
  //    PaymentIntent so the same bag can never be charged twice —
  //    once at PayPal, once by card. Best-effort, same as the Stripe
  //    init's supersede.
  const previousCheckoutId = typeof body?.previousCheckoutId === "string" ? body.previousCheckoutId : null
  if (previousCheckoutId && previousCheckoutId.length > 0) {
    try {
      const prev = await loadOrderRow(previousCheckoutId)
      if (prev && scopeOwnsOrder(prev.metadata, owner.scope) && prev.payment_status === "unpaid") {
        const piId = prev.stripe_payment_intent_id || ""
        if (piId && process.env.STRIPE_SECRET_KEY) {
          const Stripe = (await import("stripe")).default
          await new Stripe(process.env.STRIPE_SECRET_KEY).paymentIntents.cancel(piId).catch(() => null)
        }
        if (String((prev.metadata as any)?.checkout?.provider || "") !== "paypal") {
          await pgQueryStrict(
            `UPDATE public.commerce_orders
                SET metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{checkout,state}', '"superseded"')
              WHERE id = $1`,
            [previousCheckoutId],
          ).catch(() => [])
        }
      }
    } catch { /* supersede is best-effort; the paid-flip guard is the guarantee */ }
  }

  // -- The commerce order, through the SHARED order pipeline.
  const { discount, giftCardRow } = built.internals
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
  if (!record.commerceOrder?.id) {
    return { ok: false, status: 500, error: "We couldn't record your order. You have not been charged — try again.", quote }
  }
  const orderId = record.orderId

  // -- The PayPal order: per-seller units summing EXACTLY to the
  //    quote's due amount, or nothing is created.
  const units = paypalPurchaseUnitsFor(quote)
  if (!units.ok) {
    return { ok: false, status: 422, error: units.error, quote }
  }
  const origin = (() => {
    try {
      return new URL(req.url).origin
    } catch {
      return "https://www.aapawz.com"
    }
  })()
  const buyerName =
    [ (record.customer as any)?.firstName, (record.customer as any)?.lastName ].filter(Boolean).join(" ").trim() ||
    email.split("@")[0]
  let created: { id: string; status: string; approveUrl: string | null }
  try {
    created = await createPaypalOrder({
      amountCents: quote.dueCents,
      description: `Order ${orderId.slice(0, 8).toUpperCase()} — All About Pawz`,
      referenceId: orderId,
      units: units.units.map((u, idx) => ({
        // PayPal reference_id is a short per-order-unique token; the
        // group identity lives in our fulfillment snapshot, not in
        // PayPal's field.
        referenceId: `unit-${idx + 1}`,
        amountCents: u.amountCents,
        breakdown: {
          itemTotalCents: u.itemTotalCents,
          shippingCents: u.shippingCents,
          discountCents: u.discountCents,
        },
      })),
      returnUrl: `${origin}/api/shop/checkout/paypal/return`,
      cancelUrl: `${origin}/api/shop/checkout/paypal/return?cancelled=1`,
      shipping:
        !isPickup && address
          ? {
              name: buyerName,
              addressLine1: address.address,
              addressLine2: address.addressLine2 || undefined,
              city: address.city,
              state: address.state,
              postalCode: address.postalCode,
            }
          : null,
    })
  } catch (e: any) {
    console.error("[shop/checkout/paypal] create failed:", e?.message)
    return { ok: false, status: 502, error: "PayPal couldn't start this payment. You have not been charged — try again or use a card.", quote }
  }
  if (!created.approveUrl) {
    return { ok: false, status: 502, error: "PayPal couldn't start this payment. You have not been charged — try again or use a card.", quote }
  }

  // -- Persist the provider mapping + provider stamp BEFORE the
  //    approval URL reaches the browser: metadata.paypal_order_id
  //    (the key the webhook resolves by) and checkout.provider.
  await pgQueryStrict(
    `UPDATE public.commerce_orders
        SET metadata = COALESCE(metadata, '{}'::jsonb)
              || $1::jsonb
      WHERE id = $2`,
    [JSON.stringify({ paypal_order_id: created.id }), orderId],
  ).catch((e: any) => console.error("[shop/checkout/paypal] mapping stamp failed:", e?.message))
  await pgQuery(
    `UPDATE public.commerce_orders
        SET metadata = jsonb_set(
              jsonb_set(COALESCE(metadata, '{}'::jsonb), '{checkout,provider}', '"paypal"'),
              '{checkout,state}', '"confirming"')
      WHERE id = $1`,
    [orderId],
  ).catch((e: any) => console.error("[shop/checkout/paypal] provider stamp failed:", e?.message))
  await stampPaypalState(orderId, { order_id: created.id, status: created.status })

  try {
    const { repo } = await import("@/lib/repo")
    await repo.create("activity_log", {
      entity: "order",
      entityId: orderId,
      action: "order_placed",
      summary: `Order placed — ${record.orderItems.length} item(s), ${fmt(quote.totalCents)} (${isPickup ? "pickup" : "shipping"}) · PayPal`,
    })
  } catch { /* ignore */ }

  const orderNumber = `ORD-${orderId.replace(/-/g, "").slice(0, 8).toUpperCase()}`
  return {
    ok: true,
    checkoutId: orderId,
    paypalOrderId: created.id,
    approveUrl: created.approveUrl,
    quote,
    retrieved: false,
    alert: {
      customerId: record.customer?.id,
      customerName: buyerName,
      email: record.sessionEmail,
      phone: typeof body?.phone === "string" ? body.phone : "",
      orderNumber,
      items: record.orderItems.map((oi) => ({ name: oi.name, qty: oi.quantity, price: oi.unitPrice })),
      subtotal: fmt(quote.subtotalCents),
      shipping: isPickup ? "Pickup at the salon" : fmt(quote.shippingCents),
      tax: quote.taxCents != null ? `Included (${fmt(quote.taxCents)})` : "Included in prices",
      total: fmt(quote.totalCents),
      ...(record.shippingAddress ? { shipTo: record.shippingAddress } : {}),
      orderId,
    },
  }
}

// --- Confirm (return route) ---------------------------------------------------

export type PaypalConfirmResult = {
  orderId: string | null
  state: CheckoutState
  refusal: string | null
}

/** Drive the return: resolve by the PERSISTED mapping, capture
 *  server-side, verify, finalize. The PayPal order is re-read after
 *  capture and the capture is verified against the persisted
 *  expectation by the pure core — a return that arrives with a
 *  declined, pending, short, or foreign-currency capture finalizes
 *  NOTHING. */
export async function confirmPaypalCheckout(paypalOrderId: string): Promise<PaypalConfirmResult> {
  const row = await loadOrderByPaypalId(paypalOrderId)
  if (!row) return { orderId: null, state: "pending_resolution", refusal: null }
  if (row.payment_status === "paid") return { orderId: row.id, state: "paid", refusal: null }

  const meta = paypalMeta(row)
  if (meta.cancelled) return { orderId: row.id, state: "failed", refusal: null }

  let read: PaypalOrderRead
  try {
    read = await getPaypalOrder(paypalOrderId)
  } catch (e: any) {
    console.error("[shop/checkout/paypal] return read failed:", e?.message)
    return { orderId: row.id, state: "pending_resolution", refusal: null }
  }
  await stampPaypalState(row.id, { status: read.status })

  if (read.status === "APPROVED") {
    try {
      const cap = await capturePaypalOrder(paypalOrderId)
      read = await getPaypalOrder(paypalOrderId).catch(() => ({
        ...read,
        status: cap.status,
        capturedCents: cap.amountCents,
        captureCurrency: cap.currency,
        captures: cap.captureId
          ? [{ id: cap.captureId, status: cap.status === "COMPLETED" ? "COMPLETED" : cap.status, amountCents: cap.amountCents, currency: cap.currency }]
          : read.captures,
      }))
    } catch (e: any) {
      console.error("[shop/checkout/paypal] capture failed:", e?.message)
      return { orderId: row.id, state: "pending_resolution", refusal: null }
    }
    await stampPaypalState(row.id, { status: read.status })
  }

  const decision = captureDecisionFor({
    orderPaid: false,
    expectedDueCents: expectedDueFor(row),
    facts: factsOf(read),
  })

  if (decision.action === "finalize") {
    const completed = read.captures.find((c) => c.status === "COMPLETED")
    try {
      await finalizePaypalOrder(row.id, { captureId: completed?.id ?? null, payerEmail: read.payerEmail })
    } catch (e: any) {
      console.error("[shop/checkout/paypal] finalize failed:", e?.message)
      return { orderId: row.id, state: "pending_resolution", refusal: null }
    }
    const after = await loadOrderRow(row.id)
    return {
      orderId: row.id,
      state: after?.payment_status === "paid" ? "paid" : "pending_resolution",
      refusal: null,
    }
  }
  if (decision.action === "refuse") {
    console.error("[shop/checkout/paypal] capture refused:", decision.reason, "order", row.id)
    return { orderId: row.id, state: "failed", refusal: decision.reason }
  }
  if (decision.action === "pending") {
    return { orderId: row.id, state: "pending_resolution", refusal: null }
  }
  // not_captured: CREATED (never approved) / VOIDED / SAVED…
  const createdAt = String((row.metadata as any)?.checkout?.created_at || "")
  const expired = createdAt ? Date.now() - Date.parse(createdAt) > ATTEMPT_TTL_MS : false
  return {
    orderId: row.id,
    state: paypalStateFor({ orderPaid: false, providerStatus: read.status, cancelled: false, expired }),
    refusal: null,
  }
}

/** The cancelled return: NEVER captures. The attempt is stamped
 *  cancelled-by-buyer and the order stays unpaid in collecting — the
 *  bag (client-persisted) is intact and the shopper retries from
 *  checkout on the same totals. */
export async function cancelPaypalCheckout(paypalOrderId: string): Promise<{ orderId: string | null }> {
  const row = await loadOrderByPaypalId(paypalOrderId)
  if (!row) return { orderId: null }
  if (row.payment_status !== "paid") {
    await stampPaypalState(row.id, { cancelled: true, status: "CANCELLED_BY_BUYER" })
    await pgQuery(
      `UPDATE public.commerce_orders
          SET metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{checkout,state}', '"collecting"')
        WHERE id = $1`,
      [row.id],
    ).catch(() => [])
  }
  return { orderId: row.id }
}

// --- Reconcile (status / return page / webhook) --------------------------------

export type PaypalReconcileResult = { state: CheckoutState; refusal: string | null }

/** Reconcile one order against PayPal: if a verified capture
 *  already exists (the return crashed between capture and finalize,
 *  or the webhook beat the browser), apply the SAME finalization.
 *  Never captures — see the module header. */
export async function reconcilePaypalOrder(orderId: string): Promise<PaypalReconcileResult | null> {
  const row = await loadOrderRow(orderId)
  if (!row) return null
  if (row.payment_status === "paid") return { state: "paid", refusal: null }
  const meta = paypalMeta(row)
  if (!meta.orderId) return null
  if (meta.cancelled) return { state: "failed", refusal: null }

  let read: PaypalOrderRead
  try {
    read = await getPaypalOrder(meta.orderId)
  } catch {
    const createdAt = String((row.metadata as any)?.checkout?.created_at || "")
    const expired = createdAt ? Date.now() - Date.parse(createdAt) > ATTEMPT_TTL_MS : false
    return { state: expired ? "abandoned_expired" : "pending_resolution", refusal: null }
  }

  const decision = captureDecisionFor({
    orderPaid: false,
    expectedDueCents: expectedDueFor(row),
    facts: factsOf(read),
  })
  if (decision.action === "finalize") {
    const completed = read.captures.find((c) => c.status === "COMPLETED")
    try {
      await finalizePaypalOrder(orderId, { captureId: completed?.id ?? null, payerEmail: read.payerEmail })
      const after = await loadOrderRow(orderId)
      return { state: after?.payment_status === "paid" ? "paid" : "pending_resolution", refusal: null }
    } catch (e: any) {
      console.error("[shop/checkout/paypal] reconcile finalize failed:", e?.message)
      return { state: "pending_resolution", refusal: null }
    }
  }
  if (decision.action === "refuse") return { state: "failed", refusal: decision.reason }
  if (decision.action === "pending") return { state: "pending_resolution", refusal: null }

  const createdAt = String((row.metadata as any)?.checkout?.created_at || "")
  const expired = createdAt ? Date.now() - Date.parse(createdAt) > ATTEMPT_TTL_MS : false
  return {
    state: paypalStateFor({ orderPaid: false, providerStatus: read.status, cancelled: false, expired }),
    refusal: null,
  }
}

// --- Webhook processing ---------------------------------------------------------

export type PaypalWebhookProcessResult = { handled: boolean; note: string }

/** Process one persisted PayPal webhook event. Only a completed
 *  capture acts, and it acts through the verified reconcile — the
 *  event payload's own amount claims are never trusted (the
 *  reconcile re-reads the order from PayPal and verifies against
 *  the persisted expectation). The order is located by the event's
 *  related order id, falling back to our capture→order read. */
export async function processPaypalWebhookEvent(event: any): Promise<PaypalWebhookProcessResult> {
  const type = String(event?.event_type || "")
  if (paypalWebhookActionFor(type) !== "reconcile_finalize") {
    return { handled: true, note: `recorded (${type || "unknown"})` }
  }
  const resource = event?.resource || {}
  const paypalOrderId = String(resource?.supplementary_data?.related_ids?.order_id || "")
  const row = paypalOrderId ? await loadOrderByPaypalId(paypalOrderId) : null
  if (!row) {
    // A capture whose order id we cannot map is recorded, never
    // acted on — the create-time persisted mapping is the only path
    // from a provider event to an order.
    return { handled: true, note: "capture for unknown order — recorded" }
  }
  const rec = await reconcilePaypalOrder(row.id)
  return { handled: true, note: `reconciled → ${rec?.state || "unknown"}` }
}
