// ---------------------------------------------------------------------------
// shop/checkout-state.ts — the checkout state machine (CALLBACK-RESEARCH
// §7.1), shared by the checkout page, the status endpoint, and the
// return page so every surface names the same state for the same facts.
//
//   collecting              shopper is entering details / quoting
//   confirming              a confirm is in flight (browser → Stripe)
//   sheet_cancelled         wallet sheet dismissed → back to collecting
//                           with tentative state reset, no error
//   sync_failed             the synchronous confirm returned an error
//                           or the intent fell back to
//                           requires_payment_method after an attempt —
//                           retry on the SAME attempt, never a new one
//   awaiting_authentication a redirect / 3-D Secure step is required —
//                           the flow resumes on the SAME attempt
//   pending_resolution      Stripe reports `processing` (or the return
//                           read is not final yet) — NOT success, NOT
//                           failure; the webhook + worker reconcile
//   paid                    ONLY from a server read of
//                           payment_intent.succeeded — never from a
//                           browser return, a redirect_status param, or
//                           a client timer
//   failed                  the payment method was refused and the
//                           attempt is over (shopper fixes the method
//                           or starts a new attempt)
//   abandoned_expired       OUR TTL ran out unpaid — decided by the
//                           server from the persisted attempt clock
//                           plus a final server re-read, never by a
//                           client-side timer alone
//
// Two clocks (research §7.2): cards/wallets resolve in seconds (a
// short pending window, then reconciliation owns it); delayed-
// notification methods can pend for days and pending_resolution must
// never be normalized into success or failure by the UI.
// ---------------------------------------------------------------------------

export type CheckoutState =
  | "collecting"
  | "confirming"
  | "sheet_cancelled"
  | "sync_failed"
  | "awaiting_authentication"
  | "pending_resolution"
  | "paid"
  | "failed"
  | "abandoned_expired"

/** Attempt TTL — after this, an unpaid attempt resolves to
 *  abandoned_expired on the next server read. Amazon Pay via Stripe
 *  has no provider session timeout (research §5), so the TTL is ours
 *  to enforce; 30 minutes matches ordinary checkout-session practice. */
export const ATTEMPT_TTL_MS = 30 * 60 * 1000

export function attemptExpired(createdAtIso: string, now: Date = new Date()): boolean {
  const t = Date.parse(createdAtIso)
  if (!Number.isFinite(t)) return false
  return now.getTime() - t > ATTEMPT_TTL_MS
}

/** Derive the checkout state from a SERVER read of the PaymentIntent.
 *  `attempted` distinguishes a fresh intent (requires_payment_method
 *  is simply where every intent starts → collecting) from one a
 *  confirm already fell back from (→ sync_failed, retry in place). */
export function stateFromPaymentIntentStatus(
  status: string | null | undefined,
  opts: { attempted?: boolean; expired?: boolean } = {},
): CheckoutState {
  switch (status) {
    case "succeeded":
      return "paid"
    case "processing":
      return "pending_resolution"
    case "requires_action":
      return "awaiting_authentication"
    case "requires_confirmation":
      return "confirming"
    case "requires_payment_method":
      return opts.attempted ? "sync_failed" : "collecting"
    case "canceled":
      return "abandoned_expired"
    default:
      // Unknown / missing status on an expired attempt is expiry, not
      // a guess at payment. On a live attempt it is pending — the
      // worker's reconciliation owns the truth.
      return opts.expired ? "abandoned_expired" : "pending_resolution"
  }
}

/** The states in which showing a success/confirmation surface is
 *  legitimate. Only "paid" — and "paid" is only ever derived from a
 *  server read (stateFromPaymentIntentStatus on a Stripe retrieve, or
 *  the order's own payment_status as flipped by the webhook). */
export function isPaidState(s: CheckoutState): boolean {
  return s === "paid"
}

/** States after which the shopper may retry payment on the same
 *  attempt (same quote revision, same PaymentIntent). */
export function isRetryableOnSameAttempt(s: CheckoutState): boolean {
  return s === "sync_failed" || s === "sheet_cancelled" || s === "awaiting_authentication"
}
