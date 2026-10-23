import type Stripe from "stripe"

// ============================================================================
// telemedicine/connect-payloads.ts — the Stripe Connect payload builders
// for the telemedicine money model (the §8 / §1.8 legs of the DECIDED
// agency model, Sunny 2026-10-14). PURE BUILDERS ONLY: every function
// returns the exact payload a production-side caller will hand to the
// Stripe API. Nothing in this file imports the Stripe client or makes a
// call — live processor keys exist ONLY in the production env (Sunny's
// standing rule), so execution lives production-side; the shapes here
// are the contract, proven by deterministic assertions.
//
// ⚠️ This module makes NO live Stripe calls — it is pure builders.
// EXECUTION (BL-2, 2026-10-23): telemedicine/charge-execution.ts now
// sends the charge legs below against Stripe for real — the consult
// Checkout session (b) at the owner's act, and refunds.create (c) at
// the platform's intervention — and the outcomes land on the
// consultation_payments records through billing.ts's transition
// machine. The payout hold/release calls in (d) remain recorded
// descriptors: payout execution runs its own transfers in
// payout-execution.ts, as it already did.
//
// THE MODEL (agency model — the same ruling the marketplace build
// executes; see the admin lineage's src/lib/stripe-connect-payloads.ts
// on admin-connect-trust-center @ 1f0b993, whose shapes this file
// MIRRORS for the telemed actors; the two libraries share no code —
// this lineage predates that branch — and converge at ship assembly):
//   · The platform is Merchant of Record under the Master Terms'
//     agency appointment: the OWNER pays the PLATFORM for the consult
//     (the buyer's card statement shows the platform); the platform
//     strips its fee at its balance and the net passes to the VET's
//     Express connected account via a destination charge.
//   · The vet's connected account is named by the roster record itself:
//     veterinarians.stripe_connected_account_id (firsthand — the
//     column EXISTS for vets, unlike the seller side, where no store
//     records it yet).
//   · Funds sit in the vet's Express account under its payout schedule
//     (delay_days). The 3/5/7 vocabulary is the ruling's. ⚠️ NO text of
//     Sunny's sets a VET delay policy or tier mapping (the
//     policy_settings payout_delay scope is SELLER-tier-shaped and is
//     NOT reused here): the account-create builder therefore takes
//     delayDays as a REQUIRED recorded platform input — it has no
//     default in code — and the §1.8 face reports a vet's payout
//     schedule as not-recorded until production onboarding sets it.
//   · Scenario B (a dispute on a consult charge): the platform's
//     intervention record is the refund — refunds.create with
//     reverse_transfer + refund_application_fee makes the owner whole
//     from the charge (the descriptor builder below). The telemed
//     charge record (consultation_payments) carries NO frozen/case
//     state — its status CHECK is pending | succeeded | refunded |
//     failed — so a payout freeze for a consult rides the account
//     schedule and §17's payout program (money bite 2), not this
//     record; nothing here invents a freeze state the store lacks.
//
// CONSISTENCY WITH THE EXISTING STACK (censused firsthand, 2026-10-14):
//   · Client: getStripe() in src/lib/stripe.ts (no apiVersion pin
//     anywhere in the codebase — builders carry no version).
//   · Field names verified against the installed SDK (stripe 22.6.x):
//     settings.payouts.schedule.delay_days · PaymentIntent
//     application_fee_amount + transfer_data.destination · Checkout
//     payment_intent_data · Refund reverse_transfer +
//     refund_application_fee.
// ============================================================================

/** The ruling's three delay values. Nothing else is a valid delay. */
export type PayoutDelayDays = 3 | 5 | 7

export const PAYOUT_DELAY_DAYS: readonly PayoutDelayDays[] = [3, 5, 7]

export function isPayoutDelayDays(v: unknown): v is PayoutDelayDays {
  return v === 3 || v === 5 || v === 7
}

// ----------------------------------------------------------------------------
// (a) §1.8 — the vet's Express connected account + onboarding payloads.
// ----------------------------------------------------------------------------

export interface VetAccountCreateInput {
  vetId: string
  tenantId: string
  /** The vet's recorded email, when the platform has one for them. */
  email?: string | null
  /**
   * The payout delay the account is BORN with. A recorded platform
   * input — Sunny's text sets no vet delay policy, so no default
   * exists here; the production caller supplies the platform's
   * recorded decision for this vet, inside the ruling's {3,5,7}.
   */
  delayDays: PayoutDelayDays
  country?: string
}

/**
 * accounts.create payload for a VET's Express account under the agency
 * model. Mirrors the decided Connect shape (and the tenant Connect
 * shape already in production) and adds settings.payouts.schedule
 * { interval: "daily", delay_days } — the Scenario A release
 * mechanism: the window lapses and Stripe pays the vet's bank with no
 * per-transaction act.
 */
export function buildVetAccountCreatePayload(
  input: VetAccountCreateInput,
): Stripe.AccountCreateParams {
  return {
    type: "express",
    country: input.country || "US",
    email: input.email || undefined,
    capabilities: {
      card_payments: { requested: true },
      transfers: { requested: true },
    },
    business_type: "individual",
    settings: {
      payouts: {
        schedule: { interval: "daily", delay_days: input.delayDays },
      },
    },
    metadata: {
      actor: "telemedicine_vet",
      vet_id: input.vetId,
      tenant_id: input.tenantId,
    },
  }
}

/** accountLinks.create payload — hosted onboarding; bank details never touch this app. */
export function buildVetOnboardingLinkPayload(input: {
  accountId: string
  refreshUrl: string
  returnUrl: string
}): Stripe.AccountLinkCreateParams {
  return {
    account: input.accountId,
    refresh_url: input.refreshUrl,
    return_url: input.returnUrl,
    type: "account_onboarding",
  }
}

/**
 * accounts.update payload that moves a vet's connected account to a
 * new delay window when the platform's recorded decision for the vet
 * changes. Stripe keeps delay_days at the last configured value while
 * the interval is daily — the update is the whole control surface.
 */
export function buildVetPayoutScheduleUpdatePayload(input: {
  delayDays: PayoutDelayDays
}): Stripe.AccountUpdateParams {
  return {
    settings: {
      payouts: {
        schedule: { interval: "daily", delay_days: input.delayDays },
      },
    },
  }
}

// ----------------------------------------------------------------------------
// (b) §8.1 — destination charges for a consult: the platform charge with
// the fee strip. The amounts come from the RECORDED split on
// consultation_payments (amount_cents = gross, platform_fee_cents =
// application fee, vet_payout_cents = the net that transfers).
// ----------------------------------------------------------------------------

export interface ConsultChargeInput {
  /** The consult's gross fee in cents (the session's recorded fee). */
  amountCents: number
  /** The platform strip in cents (the record's platform_fee_cents). */
  applicationFeeCents: number
  /** The vet's Express connected account id (veterinarians.stripe_connected_account_id). */
  destinationAccountId: string
  tenantId: string
  vetId: string
  sessionId: string
  description?: string | null
}

function consultChargeMetadata(input: ConsultChargeInput) {
  return {
    type: "telemedicine_consult_charge",
    tenant_id: input.tenantId,
    vet_id: input.vetId,
    session_id: input.sessionId,
  }
}

/**
 * paymentIntents.create payload for a consult destination charge
 * OUTSIDE Checkout: the charge settles to the platform balance,
 * application_fee_amount stays with the platform (Merchant of
 * Record), and the net transfers to the vet's connected account,
 * where the account's delay_days window governs its release.
 */
export function buildConsultChargeIntentPayload(
  input: ConsultChargeInput,
): Stripe.PaymentIntentCreateParams {
  return {
    amount: input.amountCents,
    currency: "usd",
    payment_method_types: ["card"],
    application_fee_amount: input.applicationFeeCents,
    transfer_data: { destination: input.destinationAccountId },
    description: input.description || "All About Pawz — telemedicine consult",
    metadata: consultChargeMetadata(input),
  }
}

export interface ConsultCheckoutInput extends ConsultChargeInput {
  /** The line item the owner sees in Checkout (the consult). */
  lineItemName: string
  successUrl: string
  cancelUrl: string
  /** The owner's email, when known (Checkout receipt). */
  customerEmail?: string | null
}

/**
 * checkout.sessions.create payload — the checkout leg of the consult
 * charge, per the decided diagram: the owner checks out through
 * Stripe Checkout and the destination charge rides
 * payment_intent_data (application fee → platform revenue;
 * transfer_data.destination → the vet's Express account, locked by
 * its payout delay window on arrival).
 */
export function buildConsultCheckoutSessionPayload(
  input: ConsultCheckoutInput,
): Stripe.Checkout.SessionCreateParams {
  return {
    mode: "payment",
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: input.amountCents,
          product_data: { name: input.lineItemName },
        },
      },
    ],
    payment_intent_data: {
      application_fee_amount: input.applicationFeeCents,
      transfer_data: { destination: input.destinationAccountId },
      description: input.description || "All About Pawz — telemedicine consult",
      metadata: consultChargeMetadata(input),
    },
    customer_email: input.customerEmail || undefined,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    metadata: {
      type: "telemedicine_consult_checkout",
      tenant_id: input.tenantId,
      vet_id: input.vetId,
      session_id: input.sessionId,
    },
  }
}

// ----------------------------------------------------------------------------
// (c) The refund — the platform's recorded intervention on a consult
// charge (Scenario B's telemed form in this record's vocabulary).
// Returns a CALL DESCRIPTOR: the exact API call production-side
// execution will make, recorded against the payment's audit row when
// the refund is recorded. `resolvesAtExecution` names the identifiers
// only the live charge can supply — the descriptor never invents an
// id it cannot know.
// ----------------------------------------------------------------------------

export interface StripeCallDescriptor {
  api: "refunds.create" | "transfers.createReversal" | "transfers.create"
  /** The resource id the call acts on, when it is known at record time. */
  target?: string | null
  params: Record<string, unknown>
  resolvesAtExecution: string[]
}

/**
 * REFUND: the owner is made whole from the charge. With a destination
 * charge, reverse_transfer pulls the net back from the vet's
 * connected account (or from funds still inside the payout delay
 * window) and refund_application_fee returns the platform strip, so
 * the owner receives the full amount — the platform never keeps its
 * fee on a refunded consult.
 */
export function buildConsultRefundCall(input: {
  /** The charge's PaymentIntent id, when the payment record carries it. */
  paymentIntentId?: string | null
  tenantId: string
  vetId: string
  sessionId: string
  /** Partial refund in cents; omit for a full refund. */
  amountCents?: number | null
}): StripeCallDescriptor {
  const params: Record<string, unknown> = {
    payment_intent: input.paymentIntentId || undefined,
    reverse_transfer: true,
    refund_application_fee: true,
    metadata: {
      type: "telemedicine_consult_refund",
      tenant_id: input.tenantId,
      vet_id: input.vetId,
      session_id: input.sessionId,
    },
  }
  if (input.amountCents != null) params.amount = input.amountCents
  return {
    api: "refunds.create",
    target: input.paymentIntentId || null,
    params,
    resolvesAtExecution: input.paymentIntentId
      ? []
      : ["payment_intent (from the payment record's stripe_payment_intent_id, stamped when the charge is recorded succeeded)"],
  }
}

// ----------------------------------------------------------------------------
// (d) §17.3 / §17.5 — the payout hold + release calls (Scenario B's
// telemed form, money bite 2). Under a destination charge the vet's
// net already sits in their connected account inside the delay window;
// the platform's freeze on ONE transaction is a reversal of that
// charge's transfer (the funds come back to the platform balance
// while the Case resolves), and the release after the Case clears is
// a fresh transfer of the same net to the same account. Both return
// CALL DESCRIPTORS recorded on the payout's audit rows — the records
// never claim the calls ran. A payout that was never frozen needs NO
// call at release: the account's payout schedule lapses on its own
// (Scenario A), which is why payouts.ts records descriptor-less
// releases for never-frozen payouts.
// ----------------------------------------------------------------------------

/**
 * HOLD (freeze): pull the charge's net back from the vet's connected
 * account while its Case is open. Acts on the charge's transfer —
 * the transfer the destination charge created.
 */
export function buildVetPayoutHoldCall(input: {
  /** The charge's transfer id (consultation_payments.stripe_transfer_id), when recorded. */
  transferId?: string | null
  tenantId: string
  vetId: string
  sessionId: string
  paymentId: string
}): StripeCallDescriptor {
  return {
    api: "transfers.createReversal",
    target: input.transferId || null,
    params: {
      transfer: input.transferId || undefined,
      metadata: {
        type: "telemedicine_payout_hold",
        tenant_id: input.tenantId,
        vet_id: input.vetId,
        session_id: input.sessionId,
        payment_id: input.paymentId,
      },
    },
    resolvesAtExecution: input.transferId
      ? []
      : ["transfer (from the payment record's stripe_transfer_id, stamped when the charge is recorded succeeded)"],
  }
}

/**
 * RELEASE after a hold: send the held net to the vet's connected
 * account as a new transfer. The payout then rides the account's
 * payout schedule to the vet's bank like any other balance.
 */
export function buildVetPayoutReleaseCall(input: {
  /** The vet's net for the charge, in cents (the payout record's amount). */
  amountCents: number
  currency?: string | null
  /** The vet's Express connected account id (veterinarians.stripe_connected_account_id). */
  destinationAccountId?: string | null
  tenantId: string
  vetId: string
  sessionId: string
  paymentId: string
}): StripeCallDescriptor {
  return {
    api: "transfers.create",
    target: input.destinationAccountId || null,
    params: {
      amount: input.amountCents,
      currency: (input.currency || "USD").trim().toLowerCase() || "usd",
      destination: input.destinationAccountId || undefined,
      metadata: {
        type: "telemedicine_payout_release",
        tenant_id: input.tenantId,
        vet_id: input.vetId,
        session_id: input.sessionId,
        payment_id: input.paymentId,
      },
    },
    resolvesAtExecution: input.destinationAccountId
      ? []
      : ["destination (the vet's stripe_connected_account_id on veterinarians, recorded at production onboarding)"],
  }
}
