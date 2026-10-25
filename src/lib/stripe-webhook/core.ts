// ---------------------------------------------------------------------------
// stripe-webhook/core.ts — the PURE decision core of contract step 7
// (durable Stripe webhook intake + background finalization worker).
//
// Everything here is deterministic and import-free so it can be unit-tested
// directly (scripts/webhook-worker.test.mjs, same harness as
// scripts/checkout-contract.test.mjs) and shared by the intake route
// (src/app/api/stripe/webhook/route.ts), the worker
// (src/lib/stripe-webhook/worker.ts), and the finalization handlers
// (src/lib/stripe-webhook/handlers.ts).
//
// THE TWO IDEMPOTENCY CONTROLS ARE DISTINCT (addendum §4):
//   1. EVENT DEDUP — a provider event id is persisted at most once; a
//      redelivered event acks without re-persisting and never re-enters
//      the worker. (store.ts enforces via UNIQUE(provider_event_id).)
//   2. BUSINESS IDEMPOTENCY — inside finalization, each money effect is
//      guarded on its own identity (the paid-flip claims the order's
//      unpaid→paid transition; inventory dedupes on (source, sku);
//      gift-card debit is flag-guarded in the gift-card lib; receipts key
//      off deduped outbox rows). A duplicated or re-driven event produces
//      ZERO additional side effects.
// ---------------------------------------------------------------------------

/** §9.4 delivery backoff profile — the same steps the outbox drain uses
 *  (src/lib/events/drain.ts), so the inbox and the outbox retry alike. */
export const WEBHOOK_BACKOFF_MS = [1_000, 10_000, 60_000, 600_000, 3_600_000] as const

/** Initial attempt + 5 retries, then dead-letter (mirrors the drain). */
export const WEBHOOK_MAX_ATTEMPTS = 6

/** A claimed (processing) event whose lease is older than this is
 *  presumed abandoned (worker died mid-finalize) and is reclaimable. */
export const WEBHOOK_CLAIM_LEASE_MS = 5 * 60_000

// ---------------------------------------------------------------------------
// Intake mode — the CUTOVER SWITCH.
//
// STRIPE_WEBHOOK_INTAKE env: "async" | "sync" | unset.
//   unset  → AUTO: async when the stripe_webhook_events table is
//            installed, synchronous fallback when it is not. (Applying
//            migration 20261194 IS the cutover; the sync path remains
//            the honest degradation whenever the store is absent.)
//   "sync" → force the legacy synchronous dispatch (kill switch back).
//   "async"→ async when the store exists; if it does not, degrade to
//            sync rather than ack-and-drop an event we cannot persist.
// Persistence FAILURE (store exists, insert errors) is never a mode
// question: intake answers non-2xx so Stripe retries (handled in route).
// ---------------------------------------------------------------------------
export type WebhookIntakeMode = "async" | "sync"

export function intakeModeFor(input: {
  envOverride: string | null | undefined
  storeAvailable: boolean
}): WebhookIntakeMode {
  if (input.envOverride === "sync") return "sync"
  if (input.envOverride === "async") return input.storeAvailable ? "async" : "sync"
  return input.storeAvailable ? "async" : "sync"
}

/**
 * The intake acknowledgement decision (addendum §4): success is acked
 * ONLY when the event is durably persisted. A persistence failure
 * answers 500 — Stripe retries, and the retry is the recovery path.
 * A duplicate delivery acks 200 as a duplicate (it is already
 * persisted; it must never re-enter the worker).
 */
export function intakeAckFor(input: {
  persistFailed: boolean
  inserted: boolean
}): { status: 200 | 500; duplicate: boolean } {
  if (input.persistFailed) return { status: 500, duplicate: false }
  return { status: 200, duplicate: !input.inserted }
}

// ---------------------------------------------------------------------------
// Worker claim state machine. One row snapshot in → one decision out.
// Statuses: pending → processing → processed | failed → processing … → dead
// ---------------------------------------------------------------------------
export type WebhookEventStatus =
  | "pending"
  | "processing"
  | "processed"
  | "failed"
  | "dead"

export interface WebhookEventClaimSnapshot {
  status: WebhookEventStatus
  attempts: number
  /** epoch ms the current claim was stamped (processing only). */
  claimedAtMs: number | null
  /** epoch ms the event next becomes due (failed rows carry backoff). */
  availableAtMs: number | null
}

export type ClaimDecision =
  | "claimable" // due now: pending, or a failed row whose backoff elapsed
  | "reclaimable" // processing lease expired; the previous worker is gone
  | "leased" // processing under a live lease — another worker owns it
  | "backoff" // failed, backoff not yet elapsed
  | "exhausted" // attempts spent — dead-letter, never claim again
  | "terminal" // processed or dead — nothing to do

export function claimDecisionFor(
  row: WebhookEventClaimSnapshot,
  nowMs: number,
  leaseMs: number = WEBHOOK_CLAIM_LEASE_MS,
  maxAttempts: number = WEBHOOK_MAX_ATTEMPTS,
): ClaimDecision {
  if (row.status === "processed" || row.status === "dead") return "terminal"
  if (row.attempts >= maxAttempts) return "exhausted"
  switch (row.status) {
    case "pending":
      return "claimable"
    case "failed":
      return row.availableAtMs != null && row.availableAtMs > nowMs ? "backoff" : "claimable"
    case "processing":
      return row.claimedAtMs != null && nowMs - row.claimedAtMs >= leaseMs ? "reclaimable" : "leased"
    default:
      return "terminal"
  }
}

/** After a failed processing attempt: the status + backoff the settle
 *  writes. `attempts` is the count INCLUDING the attempt that just ran
 *  (the claim increments it). The final allowed failure dead-letters. */
export function failureSettleFor(
  attempts: number,
  nowMs: number,
  maxAttempts: number = WEBHOOK_MAX_ATTEMPTS,
): { status: "failed" | "dead"; availableAtMs: number | null } {
  if (attempts >= maxAttempts) return { status: "dead", availableAtMs: null }
  const step = WEBHOOK_BACKOFF_MS[Math.min(Math.max(attempts - 1, 0), WEBHOOK_BACKOFF_MS.length - 1)]
  return { status: "failed", availableAtMs: nowMs + step }
}

// ---------------------------------------------------------------------------
// Business idempotency — the paid-flip claim. The order's payment_status
// transition unpaid→paid may be claimed by exactly one finalization;
// every non-idempotent effect (inventory decrement, fulfillment event,
// receipt) keys off the claim. Statuses that already mean "money taken"
// never re-claim.
// ---------------------------------------------------------------------------
export function paidClaimFor(currentPaymentStatus: string | null | undefined): "claim" | "already_paid" {
  return currentPaymentStatus === "paid" ? "already_paid" : "claim"
}

// ---------------------------------------------------------------------------
// Payment validation (addendum §4C) — the worker resolves the canonical
// order through the PERSISTED provider mapping (stripe_payment_intent_id
// / stripe_checkout_id on commerce_orders; metadata is diagnostic only)
// and validates the payment against that order before finalizing.
//
// BLOCKING (finalization refuses, event fails loudly for retry/review):
//   • livemode mismatch between the event and this deployment's key —
//     a test-mode event must never finalize a live order (and vice
//     versa). Only blocks when BOTH sides are known.
// WARNINGS (finalize proceeds; the money fact is Stripe's and the order
// must reflect it — the discrepancy is recorded for reconciliation):
//   • currency other than the order's expected currency;
//   • charged amount ≠ the quote's due (order total − gift-card tender)
//     beyond a 1¢ rounding tolerance;
//   • quote revision on the payment ≠ the order's accepted revision;
//   • the session's payment state is not "paid" (delayed-notification
//     methods complete the session before the money lands).
// ---------------------------------------------------------------------------
export interface PaymentValidationInput {
  /** Event livemode; null when the payload doesn't carry it. */
  eventLivemode: boolean | null
  /** Deployment key livemode (sk_live_/sk_test_); null when unknown. */
  keyLivemode: boolean | null
  /** Event currency (any case); null when absent. */
  eventCurrency: string | null
  expectedCurrency: string
  /** What Stripe collected, in cents; null when not determinable. */
  eventAmountCents: number | null
  /** The accepted quote's due: order total − gift-card tender, cents. */
  expectedDueCents: number | null
  /** Revision stamped on the payment (PI metadata); null when absent. */
  paymentQuoteRevision: string | null
  /** Revision accepted on the order (metadata.checkout); null pre-quote. */
  orderQuoteRevision: string | null
  /** Session payment_status ("paid" / "unpaid" / "no_payment_required"). */
  sessionPaymentStatus: string | null
  /** The order's payment_status before finalization. */
  orderPaymentStatus: string | null
}

export interface PaymentValidation {
  /** Non-null → do not finalize; the value is the machine reason. */
  block: string | null
  warnings: string[]
  alreadyPaid: boolean
}

export function validatePaymentAgainstOrder(input: PaymentValidationInput): PaymentValidation {
  const warnings: string[] = []
  let block: string | null = null

  if (input.eventLivemode != null && input.keyLivemode != null && input.eventLivemode !== input.keyLivemode) {
    block = "livemode_mismatch"
  }
  if (
    input.eventCurrency &&
    input.eventCurrency.toUpperCase() !== input.expectedCurrency.toUpperCase()
  ) {
    warnings.push(`currency_mismatch:${input.eventCurrency.toUpperCase()}!=${input.expectedCurrency.toUpperCase()}`)
  }
  if (
    input.eventAmountCents != null &&
    input.expectedDueCents != null &&
    Math.abs(input.eventAmountCents - input.expectedDueCents) > 1
  ) {
    warnings.push(`amount_mismatch:event=${input.eventAmountCents} expected_due=${input.expectedDueCents}`)
  }
  if (
    input.paymentQuoteRevision &&
    input.orderQuoteRevision &&
    input.paymentQuoteRevision !== input.orderQuoteRevision
  ) {
    warnings.push(`quote_revision_mismatch:payment=${input.paymentQuoteRevision} order=${input.orderQuoteRevision}`)
  }
  if (input.sessionPaymentStatus && input.sessionPaymentStatus !== "paid") {
    warnings.push(`payment_state:${input.sessionPaymentStatus}`)
  }

  return { block, warnings, alreadyPaid: paidClaimFor(input.orderPaymentStatus) === "already_paid" }
}

/** Expected Stripe-collected amount for an order: the recorded total
 *  less the gift-card tender recorded at checkout (the card is debited
 *  separately, at finalize). Null when the total is unparseable — the
 *  validator then skips the amount comparison rather than guessing. */
export function expectedDueCentsFor(totalCents: number | null, giftCardAppliedCents: number | null): number | null {
  if (totalCents == null || !Number.isFinite(totalCents)) return null
  return Math.max(0, Math.round(totalCents) - Math.max(0, Math.round(giftCardAppliedCents ?? 0)))
}

/** Parse a commerce_orders money string ("$49.99", "49.99", 49.99) to
 *  cents. The order writer stamps totals via fmt() ("$x.xx"); anything
 *  unparseable yields null (never a guessed amount). */
export function moneyStringToCents(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value * 100)
  if (typeof value !== "string") return null
  const cleaned = value.replace(/[^0-9.\-]/g, "")
  if (!cleaned) return null
  const n = Number(cleaned)
  return Number.isFinite(n) ? Math.round(n * 100) : null
}

/** Livemode of a Stripe secret key; null when the key shape is unknown
 *  (the validator then skips the environment check instead of guessing). */
export function keyLivemodeFor(secretKey: string | null | undefined): boolean | null {
  if (!secretKey) return null
  if (secretKey.startsWith("sk_live_") || secretKey.startsWith("rk_live_")) return true
  if (secretKey.startsWith("sk_test_") || secretKey.startsWith("rk_test_")) return false
  return null
}

// ---------------------------------------------------------------------------
// Outbox effect identity. Effects (receipts, notifications) are emitted
// onto the platform outbox (commerce_outbox_events) with a dedupe key in
// the envelope data; emission checks the key before insert and the
// migration's partial unique index makes the check race-proof once
// applied. The consumer keys its send-once guard off the same identity.
// ---------------------------------------------------------------------------
export function effectDedupeKeyFor(kind: "order_receipt" | "membership_notifications", subjectId: string): string {
  return `${kind}:${subjectId}`
}

export const EFFECT_EVENT_TYPES = {
  orderReceipt: "stripe.order.receipt",
  membershipNotifications: "stripe.membership.notifications",
} as const
