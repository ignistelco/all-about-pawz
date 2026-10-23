import "server-only"
import type Stripe from "stripe"
import type pg from "pg"
import { payoutModeGate } from "@/lib/payments/execution-gate"
import {
  writeTelemedAudit,
  requestIp,
  requestUserAgent,
} from "@/lib/telemedicine/audit"
import {
  recordSessionCharge,
  getSessionChargeById,
  applyStripeChargeOutcome,
  transitionSessionCharge,
  type SessionCharge,
} from "@/lib/telemedicine/billing"
import {
  resolveVetConnectState,
  syncVetConnectStatus,
} from "@/lib/telemedicine/connect"
import {
  buildConsultCheckoutSessionPayload,
  buildConsultRefundCall,
} from "@/lib/telemedicine/connect-payloads"

// ============================================================================
// telemedicine/charge-execution.ts — BL-2: THE LIVE CONSULT CHARGE.
//
// Until this module, the telemed money program was machinery over a
// charge that never happened: billing.ts recorded splits on
// clinical.consultation_payments and connect-payloads.ts built the
// exact Stripe payloads, but NO code called Stripe — a consult had
// never been charged (§8.1's SHELL verdict; the census's center of
// gravity for the whole portal). This module is the execution seat,
// built to the same discipline as payout-execution.ts (§17.3):
//
//   1. START (the owner's act): startConsultCheckout records the
//      charge through billing.ts (the split derives from RECORDED
//      facts — the session's recorded split, else the vet's recorded
//      payout rate; the gross is the session's admin-set fee, stamped
//      at booking by pricing.ts), resolves the vet's Connect
//      destination (connect.ts — flags refreshed from Stripe when the
//      stored seat cannot prove charges_enabled), and opens Stripe
//      Checkout with the destination-charge payload: the platform is
//      Merchant of Record, application_fee_amount is the platform's
//      strip, transfer_data.destination is the vet's Express account.
//      The owner pays on Stripe's hosted page; no card data touches
//      this app (§21.4's PCI posture).
//   2. SETTLE (the processor's report): the Stripe webhook hands the
//      completed Checkout session to applyConsultCheckoutCompleted,
//      which resolves the destination charge's transfer id from the
//      PaymentIntent's charge and applies the succeeded outcome
//      through billing.ts's applyStripeChargeOutcome — the SAME
//      transition machine the admin desk's recorded acts use, actor
//      "system". §14.6 earnings, §17.1's split, and §17.3's payout
//      scheduling all read the succeeded record this produces.
//   3. REFUND (the platform's intervention, §17.5):
//      executeConsultRefund runs the recorded refunds.create call
//      (reverse_transfer + refund_application_fee — the owner is made
//      whole, the platform keeps no fee on a refunded consult) under
//      the shared payout mode gate (money-out discipline: test mode,
//      or live only production-side with PAYOUT_EXECUTION_LIVE), then
//      records the refunded state through the same transition machine
//      (which also cancels the charge's unreleased payout). A refund
//      that arrives from outside the platform (Stripe dashboard)
//      lands through the webhook's charge.refunded leg →
//      applyConsultRefundByPaymentIntent.
//
// The mode gate is NOT applied to opening Checkout: collecting a
// payment the owner initiates is the platform's normal operation
// (the shop charges the same way); the gate guards money-OUT acts
// (payouts, refunds), per execution-gate.ts's own header.
// ============================================================================

export type StartConsultCheckoutResult =
  | {
      ok: true
      url: string
      checkoutSessionId: string
      charge: SessionCharge
    }
  | {
      ok: false
      error:
        | "stripe_unconfigured"
        | "session_not_found"
        | "bad_state"
        | "already_paid"
        | "zero_fee"
        | "vet_unassigned"
        | "split_mismatch"
        | "rate_out_of_range"
        | "vet_not_connected"
        | "vet_charges_disabled"
        | "stripe_error"
      status?: string
      message?: string
    }

export interface StartConsultCheckoutInput {
  tenantId: string
  /** The consult (clinical.consultation_sessions.id). */
  sessionId: string
  ownerAuthUserId: string | null
  ownerEmail?: string | null
  successUrl: string
  cancelUrl: string
  req: Request
}

export async function startConsultCheckout(
  client: pg.Client,
  stripe: Stripe | null,
  input: StartConsultCheckoutInput,
): Promise<StartConsultCheckoutResult> {
  if (!stripe) {
    return {
      ok: false,
      error: "stripe_unconfigured",
      message:
        "Stripe is not configured — consult payment is unavailable until Stripe is configured.",
    }
  }
  // The charge record first (billing.ts is its first writer): an
  // existing record is reused; a fresh one derives its split from the
  // recorded facts. Every refusal is the record's own named refusal.
  const recorded = await recordSessionCharge(
    client,
    input.tenantId,
    input.ownerAuthUserId,
    input.req,
    input.sessionId,
  )
  let charge: SessionCharge
  if (recorded.ok) {
    charge = recorded.charge
  } else if (recorded.error === "already_recorded" && recorded.charge) {
    charge = recorded.charge
  } else if (recorded.error === "already_recorded") {
    return { ok: false, error: "bad_state", message: "The charge record is in an inconsistent state." }
  } else {
    return {
      ok: false,
      error: recorded.error,
      status: recorded.status,
    }
  }
  if (charge.status === "succeeded") {
    return { ok: false, error: "already_paid", message: "This consult has already been paid." }
  }
  if (charge.status !== "pending") {
    return {
      ok: false,
      error: "bad_state",
      status: charge.status,
      message: `A charge in state '${charge.status}' cannot be collected again.`,
    }
  }

  const sess = await client.query(
    `SELECT vet_id, pet_id FROM clinical.consultation_sessions
      WHERE tenant_id = $1 AND id = $2::uuid`,
    [input.tenantId, input.sessionId],
  )
  const vetId = sess.rows[0]?.vet_id ? String(sess.rows[0].vet_id) : null
  const petId = sess.rows[0]?.pet_id ? String(sess.rows[0].pet_id) : null
  if (!vetId) {
    return {
      ok: false,
      error: "vet_unassigned",
      message: "This consult has no assigned vet yet — there is no destination account to charge to.",
    }
  }
  const vetNameRes = await client.query(
    `SELECT display_name FROM clinical.veterinarians
      WHERE tenant_id = $1 AND id = $2::uuid`,
    [input.tenantId, vetId],
  )
  const vetDisplayName = vetNameRes.rows[0]?.display_name
    ? String(vetNameRes.rows[0].display_name)
    : null

  // The destination: the vet's Express account, with charges enabled.
  // When the stored seat cannot prove the flag (roster-only seat), or
  // reports charges disabled, refresh from Stripe before refusing —
  // the roster's onboarding may have completed since the last sync.
  let connect = await resolveVetConnectState(client, input.tenantId, vetId)
  if (!connect.stripeAccountId) {
    return {
      ok: false,
      error: "vet_not_connected",
      message: "The vet has not finished payout account setup — the consult cannot be charged until their Connect account exists.",
    }
  }
  const destinationAccountId = connect.stripeAccountId
  if (!connect.chargesEnabled) {
    try {
      connect = await syncVetConnectStatus(client, stripe, input.tenantId, vetId)
    } catch (e) {
      return {
        ok: false,
        error: "stripe_error",
        message: e instanceof Error ? e.message : "Stripe could not refresh the vet's account state.",
      }
    }
    if (!connect.chargesEnabled) {
      return {
        ok: false,
        error: "vet_charges_disabled",
        message: "The vet's Stripe account cannot accept charges yet — their onboarding is incomplete.",
      }
    }
  }

  let checkout: Stripe.Checkout.Session
  try {
    checkout = await stripe.checkout.sessions.create(
      buildConsultCheckoutSessionPayload({
        amountCents: charge.amountCents,
        applicationFeeCents: charge.platformFeeCents,
        destinationAccountId,
        tenantId: input.tenantId,
        vetId,
        sessionId: input.sessionId,
        lineItemName: "Telemedicine consultation",
        description: vetDisplayName
          ? `All About Pawz — telemedicine consult with ${vetDisplayName}`
          : "All About Pawz — telemedicine consult",
        successUrl: input.successUrl,
        cancelUrl: input.cancelUrl,
        customerEmail: input.ownerEmail ?? null,
      }),
      {
        // One live Checkout per charge per short window: a double-click
        // replays the same session instead of opening two.
        idempotencyKey: `telemed-consult-checkout-${charge.id}-${Math.floor(Date.now() / 300_000)}`,
      },
    )
  } catch (e) {
    return {
      ok: false,
      error: "stripe_error",
      message: e instanceof Error ? e.message : "Stripe could not open checkout.",
    }
  }
  if (!checkout.url) {
    return {
      ok: false,
      error: "stripe_error",
      message: "Stripe opened checkout without a payment URL.",
    }
  }
  await writeTelemedAudit(client, {
    tenantId: input.tenantId,
    actorId: input.ownerAuthUserId,
    actorType: "pet_owner",
    action: "payment.checkout_started",
    consultationSessionId: input.sessionId,
    patientRef: petId,
    reason: `owner opened checkout for the consult charge — gross ${charge.amountCents} = vet payout ${charge.vetPayoutCents} + platform fee ${charge.platformFeeCents}, destination ${destinationAccountId}`,
    details: {
      paymentId: charge.id,
      checkoutSessionId: checkout.id,
      destinationAccountId,
      amountCents: charge.amountCents,
      vetPayoutCents: charge.vetPayoutCents,
      platformFeeCents: charge.platformFeeCents,
      currency: charge.currency,
      vetId,
    },
    ipAddress: requestIp(input.req),
    userAgent: requestUserAgent(input.req),
  })
  return { ok: true, url: checkout.url, checkoutSessionId: checkout.id, charge }
}

// ----------------------------------------------------------------------------
// The webhook legs (Stripe is the reporter; actor "system" downstream).
// ----------------------------------------------------------------------------

export interface ApplyWebhookOutcomeResult {
  applied: boolean
  reason?: string
}

/**
 * checkout.session.completed for a telemed consult checkout: resolve
 * the destination charge's transfer id from the PaymentIntent, then
 * apply the succeeded outcome through billing.ts's machine. The
 * transfer lookup is best-effort — the PaymentIntent id is the money
 * fact; a transfer id that cannot be resolved now can be backfilled
 * from Stripe, and the record never waits on it.
 */
export async function applyConsultCheckoutCompleted(
  client: pg.Client,
  stripe: Stripe | null,
  checkoutSession: Stripe.Checkout.Session,
): Promise<ApplyWebhookOutcomeResult> {
  const tenantId = checkoutSession.metadata?.tenant_id || null
  const consultSessionId = checkoutSession.metadata?.session_id || null
  if (!tenantId || !consultSessionId) {
    return { applied: false, reason: "missing_telemed_metadata" }
  }
  const paymentIntentId =
    typeof checkoutSession.payment_intent === "string"
      ? checkoutSession.payment_intent
      : (checkoutSession.payment_intent?.id ?? null)
  if (!paymentIntentId) return { applied: false, reason: "no_payment_intent" }
  let transferId: string | null = null
  if (stripe) {
    try {
      const pi = await stripe.paymentIntents.retrieve(paymentIntentId)
      const chargeId =
        typeof pi.latest_charge === "string"
          ? pi.latest_charge
          : (pi.latest_charge?.id ?? null)
      if (chargeId) {
        const ch = await stripe.charges.retrieve(chargeId)
        transferId =
          typeof ch.transfer === "string" ? ch.transfer : (ch.transfer?.id ?? null)
      }
    } catch (e) {
      console.error(
        "[telemed/charge] transfer lookup failed (non-fatal):",
        e instanceof Error ? e.message : e,
      )
    }
  }
  const res = await applyStripeChargeOutcome(client, tenantId, consultSessionId, {
    kind: "succeeded",
    stripePaymentIntentId: paymentIntentId,
    stripeTransferId: transferId,
  })
  if (!res.ok) return { applied: false, reason: res.error }
  return { applied: res.applied, reason: res.applied ? undefined : "already_applied" }
}

/**
 * charge.refunded for a consult charge (a refund executed outside the
 * platform — e.g. the Stripe dashboard): locate the charge record by
 * its PaymentIntent (globally unique) and apply the refunded outcome.
 * PARTIAL refunds are not applied: the record's vocabulary carries
 * the full-refund state only (billing.ts's header) — a partial refund
 * is the desk's recorded act, never a silent flip.
 */
export async function applyConsultRefundByPaymentIntent(
  client: pg.Client,
  stripePaymentIntentId: string,
  fullRefund: boolean,
): Promise<ApplyWebhookOutcomeResult> {
  if (!fullRefund) return { applied: false, reason: "partial_refund" }
  const res = await client.query(
    `SELECT tenant_id, session_id FROM clinical.consultation_payments
      WHERE stripe_payment_intent_id = $1 LIMIT 1`,
    [stripePaymentIntentId],
  )
  const row = res.rows[0]
  if (!row) return { applied: false, reason: "not_a_consult_charge" }
  const out = await applyStripeChargeOutcome(
    client,
    String(row.tenant_id),
    String(row.session_id),
    { kind: "refunded", stripePaymentIntentId },
  )
  if (!out.ok) return { applied: false, reason: out.error }
  return { applied: out.applied, reason: out.applied ? undefined : "already_applied" }
}

// ----------------------------------------------------------------------------
// §17.5 — execute the refund (the platform's intervention, for real).
// ----------------------------------------------------------------------------

export type ExecuteConsultRefundResult =
  | { ok: true; charge: SessionCharge; refundId: string }
  | {
      ok: false
      error:
        | "stripe_unconfigured"
        | "execution_refused"
        | "not_found"
        | "bad_state"
        | "no_stripe_charge"
        | "stripe_error"
      status?: string
      message?: string
    }

export async function executeConsultRefund(
  client: pg.Client,
  stripe: Stripe | null,
  input: {
    tenantId: string
    paymentId: string
    actorAuthUserId: string | null
    req: Request
  },
): Promise<ExecuteConsultRefundResult> {
  const gate = payoutModeGate()
  if (!gate.allowed) {
    return {
      ok: false,
      error: "execution_refused",
      message: gate.reason || "Refund execution is not allowed in this environment.",
    }
  }
  if (!stripe) {
    return {
      ok: false,
      error: "stripe_unconfigured",
      message: "Stripe is not configured — the refund cannot execute.",
    }
  }
  const charge = await getSessionChargeById(client, input.tenantId, input.paymentId)
  if (!charge) return { ok: false, error: "not_found" }
  if (charge.status !== "succeeded") {
    return {
      ok: false,
      error: "bad_state",
      status: charge.status,
      message: `A charge in state '${charge.status}' cannot be refunded.`,
    }
  }
  if (!charge.stripePaymentIntentId) {
    return {
      ok: false,
      error: "no_stripe_charge",
      message: "This charge record carries no Stripe PaymentIntent — there is no live charge to refund.",
    }
  }
  const call = buildConsultRefundCall({
    paymentIntentId: charge.stripePaymentIntentId,
    tenantId: input.tenantId,
    vetId: charge.vetId || "",
    sessionId: charge.sessionId,
  })
  let refund: Stripe.Refund
  try {
    refund = await stripe.refunds.create(
      call.params as Stripe.RefundCreateParams,
    )
  } catch (e) {
    return {
      ok: false,
      error: "stripe_error",
      message: e instanceof Error ? e.message : "Stripe refused the refund.",
    }
  }
  // Record the refunded state through the same machine (it also
  // cancels the charge's unreleased payout, §17.5's consequence).
  const transitioned = await transitionSessionCharge(
    client,
    input.tenantId,
    input.actorAuthUserId,
    input.req,
    input.paymentId,
    "refund",
    { stripePaymentIntentId: charge.stripePaymentIntentId },
  )
  if (!transitioned.ok) {
    // The money moved at Stripe but the record refused the state —
    // surface it loudly; the webhook's charge.refunded leg will land
    // the same outcome from the processor's own report.
    return {
      ok: false,
      error: "bad_state",
      status: transitioned.status,
      message: `Stripe refund ${refund.id} executed, but the record refused the refunded state (currently '${transitioned.status}'). The webhook will reconcile from Stripe's report.`,
    }
  }
  await writeTelemedAudit(client, {
    tenantId: input.tenantId,
    actorId: input.actorAuthUserId,
    actorType: "admin",
    action: "payment.refund_executed",
    consultationSessionId: charge.sessionId,
    reason: `consult charge refund executed at Stripe — refund ${refund.id} (reverse transfer + application fee returned; owner made whole)`,
    details: {
      paymentId: charge.id,
      refundId: refund.id,
      stripePaymentIntentId: charge.stripePaymentIntentId,
      amountCents: charge.amountCents,
      mode: gate.mode,
    },
    ipAddress: requestIp(input.req),
    userAgent: requestUserAgent(input.req),
  })
  return { ok: true, charge: transitioned.charge, refundId: refund.id }
}
