// ---------------------------------------------------------------------------
// shop/paypal-checkout-core.ts — the PURE core of the PayPal custom
// payment method for the custom checkout page (Marketplace Closed-Loop
// Contract; CALLBACK-RESEARCH §6 + §7).
//
// Deterministic and import-free so it is unit-tested directly
// (scripts/paypal-checkout.test.mjs) and shared by the PayPal pipeline
// (lib/shop/checkout-paypal.ts), the return route, the status read,
// and the webhook processor.
//
// THE RULES THIS FILE ENCODES (research §0/§6/§7 — binding):
//   • PayPal on this US account is the business's OWN PayPal
//     integration — Stripe-mediated PayPal serves EU/UK businesses
//     only, so no Stripe surface ever names it.
//   • PayPal is ALWAYS a full redirect to PayPal and back; no
//     in-modal sheet exists in any integration.
//   • The browser return is NEVER proof of payment. Money state is
//     decided here from a SERVER read of the PayPal order/capture,
//     verified against the persisted quote-locked expectation
//     (amount + currency), and only a verified COMPLETED capture
//     finalizes — through the same finalization pipeline a
//     Stripe-paid order takes.
//   • The PayPal order amount is the accepted quote's DUE amount
//     (total − gift-card tender), locked to the quote revision. A
//     stale revision never reaches PayPal: create refuses and the
//     page adopts the fresh quote (the Stripe attempt's 409 path).
//   • Per-seller breakdown rides purchase UNITS (one per fulfillment
//     group) — the breakdown the API supports. The money itself
//     settles to the platform account and out to sellers through the
//     contract step-11 settlement records, identically to a
//     gift-card-paid order; no seller PayPal account is involved.
// ---------------------------------------------------------------------------

import type { CheckoutQuote } from "@/lib/shop/checkout-quote-core"
import type { CheckoutState } from "@/lib/shop/checkout-state"

/** Parse a PayPal amount string ("18.34") into exact cents. Returns
 *  null for anything that is not a clean decimal — verification
 *  treats an unparseable amount as NO amount, never as zero. */
export function paypalAmountToCents(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value * 100)
  if (typeof value !== "string") return null
  const t = value.trim()
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null
  const [dollars, frac = ""] = t.split(".")
  return Number(dollars) * 100 + Number((frac + "00").slice(0, 2))
}

export function centsToPaypalAmount(cents: number): string {
  return (cents / 100).toFixed(2)
}

// --- Purchase units (per-seller breakdown) --------------------------------

export type PaypalPurchaseUnit = {
  /** The fulfillment group this unit prices (seller + origin). */
  groupKey: string
  sellerId: string | null
  /** PayPal reference_id — unique per unit within the order. */
  referenceId: string
  itemTotalCents: number
  shippingCents: number
  /** This unit's share of the order-level discount + gift-card
   *  tender (the deductions PayPal's breakdown can express). */
  discountCents: number
  /** itemTotal + shipping − discount — what PayPal charges for the
   *  unit. The units sum EXACTLY to the quote's dueCents. */
  amountCents: number
}

export type PaypalUnitsResult =
  | { ok: true; units: PaypalPurchaseUnit[]; omittedGroupKeys: string[] }
  | { ok: false; error: string }

/** Build the PayPal purchase units for an accepted quote.
 *
 *  Allocation: order-level deductions (promo discount + gift-card
 *  tender) are spread across groups pro-rata by item value, with the
 *  LAST unit absorbing the rounding remainder — the unit amounts sum
 *  to dueCents to the cent, or the build refuses (a PayPal order
 *  whose units don't sum to the charge is never created).
 *
 *  A unit that nets to exactly 0 (a group fully covered by the gift
 *  card) is OMITTED — PayPal rejects zero-amount units — and named in
 *  omittedGroupKeys. Fulfillment never reads PayPal units (it reads
 *  the order's fulfillment snapshot), so an omitted unit loses
 *  nothing. A negative unit means the quote math is broken: refuse. */
export function paypalPurchaseUnitsFor(quote: CheckoutQuote): PaypalUnitsResult {
  const groups = quote.groups
  if (groups.length === 0) {
    // Pickup with no rated groups still charges as one house unit.
    const amount = quote.dueCents
    if (amount <= 0) return { ok: false, error: "Nothing is due on this order." }
    return {
      ok: true,
      units: [
        {
          groupKey: "house@pickup",
          sellerId: null,
          referenceId: "house-pickup",
          itemTotalCents: quote.subtotalCents,
          shippingCents: 0,
          discountCents: quote.subtotalCents - amount,
          amountCents: amount,
        },
      ],
      omittedGroupKeys: [],
    }
  }

  const itemTotalOf = (groupKey: string) =>
    quote.lines.filter((l) => l.groupKey === groupKey).reduce((n, l) => n + l.lineTotalCents, 0)

  const deductions = quote.discountCents + quote.giftCardAppliedCents
  const subtotal = quote.subtotalCents

  const raw = groups.map((g, idx) => {
    const itemTotalCents = itemTotalOf(g.groupKey)
    let share = 0
    if (deductions > 0 && subtotal > 0) {
      share =
        idx === groups.length - 1
          ? deductions -
            groups
              .slice(0, -1)
              .reduce((n, og) => n + Math.floor((deductions * itemTotalOf(og.groupKey)) / subtotal), 0)
          : Math.floor((deductions * itemTotalCents) / subtotal)
    }
    const amountCents = itemTotalCents + g.shippingCents - share
    return {
      groupKey: g.groupKey,
      sellerId: g.sellerId,
      referenceId: g.groupKey.replace(/[^a-zA-Z0-9@_.-]+/g, "-").slice(0, 120) || `group-${idx}`,
      itemTotalCents,
      shippingCents: g.shippingCents,
      discountCents: share,
      amountCents,
    }
  })

  for (const u of raw) {
    if (u.amountCents < 0) {
      return { ok: false, error: "The quote's deductions exceed a seller group's value — the order cannot be priced for PayPal." }
    }
  }
  const units = raw.filter((u) => u.amountCents > 0)
  const omittedGroupKeys = raw.filter((u) => u.amountCents === 0).map((u) => u.groupKey)
  const sum = units.reduce((n, u) => n + u.amountCents, 0)
  if (units.length === 0 || sum !== quote.dueCents) {
    return { ok: false, error: "The PayPal amounts do not sum to the quote total — the order cannot be priced for PayPal." }
  }
  return { ok: true, units, omittedGroupKeys }
}

// --- Capture verification ---------------------------------------------------

/** The amount PayPal must capture for an order: the order total less
 *  the gift-card tender recorded on it (the tender the finalization
 *  debits separately). Null when the order total itself is unknown —
 *  verification then refuses rather than guessing. */
export function expectedPaypalDueCents(input: {
  totalCents: number | null
  giftCardAppliedCents: number | null
}): number | null {
  if (input.totalCents == null) return null
  return Math.max(0, input.totalCents - (input.giftCardAppliedCents ?? 0))
}

export type CaptureFacts = {
  /** The PayPal ORDER status from a server read (CREATED / APPROVED /
   *  COMPLETED / VOIDED / …). */
  orderStatus: string
  /** The summed COMPLETED captures across the order's units, in
   *  cents; null when no completed capture exists. */
  capturedCents: number | null
  /** Currency of the captures (must be the quote's currency). */
  captureCurrency: string | null
  /** A capture exists but sits in a non-final state (PENDING). */
  capturePending: boolean
  /** A capture was DECLINED / denied by the provider. */
  captureDeclined: boolean
}

export type CaptureDecision =
  | { action: "finalize" }
  | { action: "already_paid" }
  | { action: "pending" }
  | { action: "not_captured" }
  | { action: "refuse"; reason: string }

/** Decide what a server read of the PayPal order means for OUR order.
 *  Finalize is reachable ONLY through: our order unpaid + provider
 *  order COMPLETED + a completed capture whose amount and currency
 *  equal the persisted expectation. Everything else is a named,
 *  honest non-finalize — a mismatch NEVER finalizes, and an
 *  already-paid order short-circuits (duplicate return/webhook
 *  deliveries finalize exactly once). */
export function captureDecisionFor(input: {
  orderPaid: boolean
  expectedDueCents: number | null
  facts: CaptureFacts
}): CaptureDecision {
  if (input.orderPaid) return { action: "already_paid" }
  const f = input.facts
  if (f.captureDeclined) return { action: "refuse", reason: "PayPal declined the capture." }
  if (f.capturePending) return { action: "pending" }
  if (f.orderStatus !== "COMPLETED" || f.capturedCents == null) return { action: "not_captured" }
  if (input.expectedDueCents == null) {
    return { action: "refuse", reason: "The order total could not be verified against the capture." }
  }
  if (f.captureCurrency !== "USD") {
    return { action: "refuse", reason: "The capture currency does not match the order currency." }
  }
  if (f.capturedCents !== input.expectedDueCents) {
    return { action: "refuse", reason: "The captured amount does not match the order total." }
  }
  return { action: "finalize" }
}

// --- Return / state mapping -------------------------------------------------

/** Map the PayPal flow's facts onto the checkout state machine
 *  (research §7.1) for the return page + status read. `paid` is
 *  reachable ONLY from our own persisted paid flag (set by the
 *  verified finalization) — a provider COMPLETED that our finalize
 *  hasn't applied yet is pending_resolution, never success. */
export function paypalStateFor(input: {
  orderPaid: boolean
  providerStatus: string | null
  cancelled: boolean
  expired: boolean
}): CheckoutState {
  if (input.orderPaid) return "paid"
  if (input.cancelled) return "failed"
  switch (input.providerStatus) {
    case "COMPLETED":
      return "pending_resolution"
    case "APPROVED":
      return "pending_resolution"
    case "CREATED":
      return "collecting"
    case "VOIDED":
      return "abandoned_expired"
    case "PAYER_ACTION_REQUIRED":
      return "awaiting_authentication"
    default:
      return input.expired ? "abandoned_expired" : "pending_resolution"
  }
}

/** The return route's decision: capture is driven ONLY by a live
 *  return carrying the provider order id (the token PayPal appends) —
 *  a cancelled return never captures, and a bare return (no token)
 *  captures nothing. */
export function paypalReturnDecisionFor(input: {
  token: string | null
  cancelled: boolean
}): { action: "confirm" | "cancelled" | "unmatched" } {
  if (input.cancelled) return { action: "cancelled" }
  if (input.token) return { action: "confirm" }
  return { action: "unmatched" }
}

// --- Webhook intake -----------------------------------------------------------

export type PaypalWebhookAction = "reconcile_finalize" | "record_only"

/** What a PayPal webhook event may do. ONLY a completed capture can
 *  drive the (idempotent, amount-verified) reconcile-finalize; an
 *  APPROVED event never captures (capture is the return path's act —
 *  approval alone moves no money), and refunds/denials are recorded
 *  for the desk, never applied as state changes here. */
export function paypalWebhookActionFor(eventType: string): PaypalWebhookAction {
  return eventType === "PAYMENT.CAPTURE.COMPLETED" ? "reconcile_finalize" : "record_only"
}
