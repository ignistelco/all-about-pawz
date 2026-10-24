import "server-only"
import type pg from "pg"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import type { TelemedIdentity } from "@/lib/telemedicine/customer"
import {
  resolveTelemedVet,
  type TelemedVetActor,
} from "@/lib/telemedicine/prescriptions"
import {
  getVetInsuranceClaim,
  type InsuranceClaim,
} from "@/lib/telemedicine/insurance"
import {
  writeTelemedAudit,
  requestIp,
  requestUserAgent,
} from "@/lib/telemedicine/audit"
import { buildConsultRefundCall } from "@/lib/telemedicine/connect-payloads"

export { resolveTelemedVet }
export type { TelemedVetActor }

// ============================================================================
// telemedicine/billing.ts — Telemedicine §8 BILLING + §1.8 PAYOUT SETUP,
// the money program's first bite, in the DECIDED Connect architecture
// (Sunny, 2026-10-14: agency model — the platform is Merchant of Record
// under the Master Terms' agency appointment; Stripe Connect Express
// with destination charges; the platform strips its fee at its balance
// and the net passes to the provider's connected account on a payout
// delay; a buyer Case freezes the transaction's payout → resolution →
// platform intervenes).
//
// EXECUTION (BL-2, 2026-10-23): this module is the charge's RECORD
// and state machine; the live Stripe calls live in
// telemedicine/charge-execution.ts, which executes the destination
// charge through Stripe Checkout (payloads from connect-payloads.ts)
// and the refund through refunds.create. Outcomes return here two
// ways: staff record the processor-reported state at the admin desk
// (transitionSessionCharge, actor "admin"), and the Stripe webhook
// applies it directly (applyStripeChargeOutcome, actor "system") —
// one transition machine, two reporters, so a consult charge is now
// COLLECTED, not just bookkept. NO journal entries are posted by the
// charge leg: the GL recognition of telemed charges remains the
// accounting spine's recorded treatment (the payout release posts its
// own balanced entry in payout-execution.ts, as it already did).
//
// THE TREE (quoted verbatim):
//   "1.8 Payout account setup                          ★ ⚡ M3        P1"
//   "8 · BILLING [5] — 8.1 Sessions ⚡ M3,M11 · 8.2 Subscriptions
//    ⚡ M3,M11 · 8.3 Insurance coordination ⚡ M3,M11 · 8.4 Fee
//    schedule (role-aware: vet fees / pharmacy margins) ✎ ⚡ M3,M11 ·
//    8.5 Product orders ★ ⚡ M3,M14 P1"
//   The addendum's money note (the platform charges; the vet is paid
//   out by the platform) was an open flag when the tree was delivered;
//   the agency ruling above is the decision that closed it.
//
// CENSUS (live schema read FIRSTHAND via information_schema +
// pg_constraint, 2026-10-14 — never inferred from names):
//
//   THE CHARGE RECORD — clinical.consultation_payments (0 rows; ZERO
//   writers before this module — the §21.4 census read it and named
//   this build as its first writer):
//     id uuid PK (gen_random_uuid) · tenant_id uuid NOT NULL ·
//     session_id uuid NOT NULL — FK → consultation_sessions(id) and
//     UNIQUE(session_id): ONE payment record per consult ·
//     amount_cents int NOT NULL (the gross) · currency char(3) NOT
//     NULL DEFAULT 'USD' · vet_payout_cents int NOT NULL ·
//     platform_fee_cents int NOT NULL · stripe_payment_intent_id text
//     NULL · stripe_transfer_id text NULL · status text NOT NULL
//     DEFAULT 'pending', CHECK (pending | succeeded | refunded |
//     failed) · paid_at / refunded_at timestamptz NULL · created_at.
//     The store enforces NO arithmetic: amount = payout + fee is the
//     WRITER's invariant, proven below by construction (the fee is
//     always gross − payout, never independently computed).
//     The store carries NO case/freeze state and NO payout-schedule
//     fields — a consult charge cannot be "frozen" in this record's
//     vocabulary; the decided model's freeze rides the connected
//     account's payout schedule + §17's payout program (money bite
//     2), and the dispute itself rides the support desk (§13). The
//     platform intervention this record DOES carry is the refund
//     (status 'refunded' + the refunds.create descriptor recorded in
//     the audit row). Partial refunds have no state in the CHECK —
//     this writer records the full-refund state only.
//
//   THE SPLIT'S SOURCES — all RECORDED facts, no hardcoded percent:
//     · Gross = consultation_sessions.gross_consult_fee_cents (int
//       NOT NULL, schema DEFAULT 7500 — set by the schema, read back
//       by §19; booking takes NO payment and sets NO fee in code).
//     · The session's own recorded split: consultation_sessions
//       carries vet_payout_cents + platform_fee_cents (both NULL
//       today, no writer before this module). When BOTH are recorded
//       on the session and sum exactly to the gross, those recorded
//       facts GOVERN the charge record.
//     · Otherwise the split derives from the vet's recorded payout
//       rate: veterinarians.payout_rate_multiplier (numeric NOT NULL,
//       schema DEFAULT 0.80 — the vet's share of the gross, recorded
//       per vet by credentialing; §14's census named it part of the
//       money spine). vet_payout = round(gross × multiplier);
//       platform_fee = gross − vet_payout. A recorded multiplier
//       outside [0, 1] refuses the record (named, never clamped —
//       clamping would falsify a recorded rate).
//     · NO telemed fee-rule store exists: policy_settings carries no
//       telemed scope (its live scopes are deposits / refunds, read
//       firsthand), and the fee-shaped tables in the schema are the
//       seller domain's (seller_fee_schedules) and the CRM's staff
//       commissions — neither is a telemed rule and neither is used.
//     · The session must carry a vet (vet_id) before a charge can be
//       recorded: an unassigned REQUEST consult has no destination
//       account and no rate — the record refuses until a vet is
//       assigned. Consults in cancelled / no_show / failed refuse
//       too: a charge record for a consult that did not and will not
//       happen is a false record. A zero-fee consult records NO
//       charge (nothing to split); the reads report it from the
//       session itself.
//
//   THE SESSION MIRROR — the payment lifecycle also stamps the
//   session's own money columns (vet_payout_cents / platform_fee_cents
//   at record time; stripe_payment_intent_id / stripe_transfer_id as
//   transitions record them). Those columns are the same facts in
//   their second designed seat (§19 reads the session; §14.6's
//   earnings reads the session's split) and had no writer; the charge
//   record governs and the session mirrors it, so the two seats can
//   never diverge.
//
//   §1.8 — THE VET'S PAYOUT SETUP, over the roster record itself:
//   veterinarians carries stripe_connected_account_id (text NULL),
//   stripe_onboarding_complete (boolean NOT NULL DEFAULT false) and
//   payout_rate_multiplier. The face below reads exactly those
//   recorded facts. NOTHING on the record is vet-writable here: the
//   Stripe fields and the rate are credentialing / execution facts
//   (§14's line — the profile route refuses them outright), and the
//   connected account is created production-side (the payload
//   contract is connect-payloads.ts's buildVetAccountCreatePayload).
//   The vet's payout DELAY is recorded nowhere for vets: Sunny's
//   3/5/7 ruling is seller-tier-shaped (policy_settings scope
//   payout_delay carries SELLER tiers and is NOT reused for vets),
//   so the face reports payoutSchedule.recorded = false rather than
//   borrowing the seller policy or inventing a vet one.
//
//   §8.2 SUBSCRIPTIONS — GATED (no build). The tree's text is the
//   single word "Subscriptions": no shape, cadence, or price is
//   stated anywhere in Sunny's text, and no telemed subscription
//   store exists (the subscription tables in the schema are the
//   commerce domain's product subscriptions and tenants' own
//   platform subscriptions — neither is keyed to a vet, a pet, or a
//   consult). Sunny's shape call; §16.5's auto-refill machinery
//   rides the same call.
//
//   §8.3 INSURANCE COORDINATION — the settle record, BUILT below.
//   §7.1's claims lifecycle deliberately left the CHECK's 'paid'
//   state unreachable: it is the insurer→owner payment, and this
//   section is its seat. The coordination design follows the claims
//   module's own actor rule — the insurer holds no platform account,
//   so the FILING VET records the insurer's acts as they learn of
//   them: settleInsuranceClaimPaid records that the insurer paid the
//   owner, moving an approved / partially_approved claim to 'paid'.
//   The claim store carries NO paid-amount / paid-at columns (read
//   firsthand): the settled amount IS the recorded amount_approved
//   _cents (the insurer's approved obligation), and the settlement's
//   timestamp is the row's updated_at + the audit row. An insurer
//   paying a different amount than approved has no column to record
//   it in — named here, not worked around. No platform money moves:
//   the insurer pays the OWNER directly; the platform's act is the
//   coordination RECORD. The owner's billing read below carries the
//   coordination picture (the session's claims beside its charge).
//
//   §8.4 FEE SCHEDULE — the recorded-facts read, BUILT below. Vet
//   fees: the vet's own recorded payout rate + the gross fees
//   recorded on their sessions; admin: the tenant's recorded fee
//   distribution + the recorded rate distribution. Pharmacy margins:
//   represented = false — no margin store exists (the addendum
//   reduced pharmacy economics to "a simple partner payout or
//   margin arrangement" = contract terms with the one partner;
//   §15.3's pricing store is likewise absent). Nothing is presented
//   as a schedule that is not a recorded fact.
//
//   §8.5 PRODUCT ORDERS — the READ is built (2026-10-24,
//   lib/telemedicine/product-orders.ts + GET
//   /api/customer/telemedicine/product-orders, presented on the
//   owner's billing page). There is still deliberately NO telemed
//   product-order store: orders bill through the commerce spine, and
//   this face reads the owner's records off it (shop customer id /
//   CRM id / account email), including anything bought off a §22.3
//   recommendation — whose store now exists (migration 20261177).
//
//   AUDIT (writeTelemedAudit, HIPAA standard, actor ID-tagged —
//   vocabulary registered in audit.ts):
//     payment.recorded    (admin — the charge record was created;
//                          details carry the split + its source)
//     payment.succeeded   (admin | system — succeeded; paid_at
//                          stamped; Stripe ids from the reporter's
//                          record or the live charge itself)
//     payment.failed      (admin | system)
//     payment.refunded    (admin | system — refunded; refunded_at
//                          stamped; details carry the refunds.create
//                          CALL DESCRIPTOR the execution runs)
//     insurance_claim.paid (vet — §8.3's settle; details carry the
//                          claim id + the settled approved amount)
//   The record/transition acts run through ONE machine with two
//   reporters: staff at the admin desk (staff-gated routes, actor
//   "admin") and the Stripe webhook applying the processor's own
//   report (actor "system"). Refusals are not mutations and write
//   no row.
// ============================================================================

const PAYMENT_SELECT = `
  SELECT p.id, p.tenant_id, p.session_id, p.amount_cents, p.currency,
         p.vet_payout_cents, p.platform_fee_cents,
         p.stripe_payment_intent_id, p.stripe_transfer_id, p.status,
         p.paid_at, p.refunded_at, p.created_at
    FROM clinical.consultation_payments p`

export interface SessionCharge {
  id: string
  sessionId: string
  amountCents: number
  currency: string
  vetPayoutCents: number
  platformFeeCents: number
  stripePaymentIntentId: string | null
  stripeTransferId: string | null
  status: string
  paidAt: string | null
  refundedAt: string | null
  createdAt: string
}

function shapeCharge(r: any): SessionCharge {
  return {
    id: r.id,
    sessionId: r.session_id,
    amountCents: Number(r.amount_cents),
    currency: String(r.currency || "USD").trim() || "USD",
    vetPayoutCents: Number(r.vet_payout_cents),
    platformFeeCents: Number(r.platform_fee_cents),
    stripePaymentIntentId: r.stripe_payment_intent_id ?? null,
    stripeTransferId: r.stripe_transfer_id ?? null,
    status: r.status,
    paidAt: r.paid_at ?? null,
    refundedAt: r.refunded_at ?? null,
    createdAt: r.created_at,
  }
}

export async function getSessionCharge(
  client: pg.Client,
  tenantId: string,
  sessionId: string,
): Promise<SessionCharge | null> {
  const res = await client.query(
    `${PAYMENT_SELECT} WHERE p.tenant_id = $1 AND p.session_id = $2::uuid`,
    [tenantId, sessionId],
  )
  return res.rows[0] ? shapeCharge(res.rows[0]) : null
}

/** One charge record by its id, with its session's vet (execution seat). */
export async function getSessionChargeById(
  client: pg.Client,
  tenantId: string,
  paymentId: string,
): Promise<(SessionCharge & { vetId: string | null }) | null> {
  return getChargeById(client, tenantId, paymentId)
}

async function getChargeById(
  client: pg.Client,
  tenantId: string,
  paymentId: string,
): Promise<(SessionCharge & { vetId: string | null }) | null> {
  const res = await client.query(
    `SELECT p.id, p.tenant_id, p.session_id, p.amount_cents, p.currency,
            p.vet_payout_cents, p.platform_fee_cents,
            p.stripe_payment_intent_id, p.stripe_transfer_id, p.status,
            p.paid_at, p.refunded_at, p.created_at, s.vet_id
       FROM clinical.consultation_payments p
       JOIN clinical.consultation_sessions s
         ON s.id = p.session_id AND s.tenant_id = p.tenant_id
      WHERE p.tenant_id = $1 AND p.id = $2::uuid`,
    [tenantId, paymentId],
  )
  if (!res.rows[0]) return null
  return { ...shapeCharge(res.rows[0]), vetId: res.rows[0].vet_id ?? null }
}

// ----------------------------------------------------------------------------
// §8.1 — record a consult's charge (the store's first writer).
// ----------------------------------------------------------------------------

export type RecordChargeResult =
  | { ok: true; charge: SessionCharge; splitSource: "session_recorded" | "payout_rate_multiplier" }
  | {
      ok: false
      error:
        | "session_not_found"
        | "bad_state"
        | "already_recorded"
        | "zero_fee"
        | "vet_unassigned"
        | "split_mismatch"
        | "rate_out_of_range"
      status?: string
      charge?: SessionCharge
    }

export async function recordSessionCharge(
  client: pg.Client,
  tenantId: string,
  actorAuthUserId: string | null,
  req: Request,
  sessionId: string,
): Promise<RecordChargeResult> {
  const sess = await client.query(
    `SELECT id, status, gross_consult_fee_cents, vet_payout_cents,
            platform_fee_cents, currency, vet_id, pet_id
       FROM clinical.consultation_sessions
      WHERE tenant_id = $1 AND id = $2::uuid`,
    [tenantId, sessionId],
  )
  const s = sess.rows[0]
  if (!s) return { ok: false, error: "session_not_found" }
  if (s.status === "cancelled" || s.status === "no_show" || s.status === "failed") {
    return { ok: false, error: "bad_state", status: s.status }
  }
  const existing = await getSessionCharge(client, tenantId, sessionId)
  if (existing) return { ok: false, error: "already_recorded", charge: existing }

  const gross = Number(s.gross_consult_fee_cents)
  if (!Number.isFinite(gross) || gross <= 0) {
    return { ok: false, error: "zero_fee" }
  }
  if (!s.vet_id) return { ok: false, error: "vet_unassigned" }

  let vetPayout: number
  let platformFee: number
  let splitSource: "session_recorded" | "payout_rate_multiplier"
  if (s.vet_payout_cents != null && s.platform_fee_cents != null) {
    vetPayout = Number(s.vet_payout_cents)
    platformFee = Number(s.platform_fee_cents)
    if (vetPayout + platformFee !== gross) {
      return { ok: false, error: "split_mismatch" }
    }
    splitSource = "session_recorded"
  } else {
    const vetRes = await client.query(
      `SELECT payout_rate_multiplier FROM clinical.veterinarians
        WHERE tenant_id = $1 AND id = $2::uuid`,
      [tenantId, s.vet_id],
    )
    const mult = vetRes.rows[0]?.payout_rate_multiplier
    if (mult == null) return { ok: false, error: "vet_unassigned" }
    const rate = Number(mult)
    if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
      return { ok: false, error: "rate_out_of_range" }
    }
    vetPayout = Math.round(gross * rate)
    platformFee = gross - vetPayout
    splitSource = "payout_rate_multiplier"
  }

  const currency =
    String(s.currency || "USD").trim().slice(0, 3).toUpperCase() || "USD"
  const ins = await client.query(
    `INSERT INTO clinical.consultation_payments
       (tenant_id, session_id, amount_cents, currency, vet_payout_cents,
        platform_fee_cents, status)
     VALUES ($1, $2::uuid, $3, $4, $5, $6, 'pending')
     ON CONFLICT (session_id) DO NOTHING
     RETURNING id`,
    [tenantId, sessionId, gross, currency, vetPayout, platformFee],
  )
  if (!ins.rows[0]) {
    const raced = await getSessionCharge(client, tenantId, sessionId)
    return { ok: false, error: "already_recorded", charge: raced ?? undefined }
  }
  // Mirror the split onto the session's own money columns (its second
  // designed seat — see the header). The payment record governs.
  await client.query(
    `UPDATE clinical.consultation_sessions
        SET vet_payout_cents = $3, platform_fee_cents = $4, updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid`,
    [tenantId, sessionId, vetPayout, platformFee],
  )
  const charge = await getSessionCharge(client, tenantId, sessionId)
  if (!charge) return { ok: false, error: "session_not_found" }
  await writeTelemedAudit(client, {
    tenantId,
    actorId: actorAuthUserId,
    actorType: "admin",
    action: "payment.recorded",
    consultationSessionId: sessionId,
    patientRef: s.pet_id ? String(s.pet_id) : null,
    reason: `consult charge recorded — gross ${gross} = vet payout ${vetPayout} + platform fee ${platformFee} (split source: ${splitSource})`,
    details: {
      paymentId: charge.id,
      amountCents: gross,
      vetPayoutCents: vetPayout,
      platformFeeCents: platformFee,
      currency,
      splitSource,
      vetId: s.vet_id,
    },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  return { ok: true, charge, splitSource }
}

// ----------------------------------------------------------------------------
// §8.1 — record the charge's progression (the processor-reported states).
// ----------------------------------------------------------------------------

export type ChargeTransitionAction = "succeed" | "fail" | "refund"

export interface ChargeTransitionInput {
  stripePaymentIntentId?: string | null
  stripeTransferId?: string | null
}

export type ChargeTransitionResult =
  | { ok: true; charge: SessionCharge }
  | { ok: false; error: "not_found" | "bad_state"; status?: string }

const TRANSITION_STATES: Record<ChargeTransitionAction, { from: string[]; to: string }> = {
  succeed: { from: ["pending"], to: "succeeded" },
  fail: { from: ["pending"], to: "failed" },
  refund: { from: ["succeeded"], to: "refunded" },
}

interface ChargeTransitionActor {
  actorAuthUserId: string | null
  actorType: "admin" | "system"
  req: Request | null
}

async function runChargeTransition(
  client: pg.Client,
  tenantId: string,
  paymentId: string,
  action: ChargeTransitionAction,
  input: ChargeTransitionInput,
  actor: ChargeTransitionActor,
): Promise<ChargeTransitionResult> {
  const current = await getChargeById(client, tenantId, paymentId)
  if (!current) return { ok: false, error: "not_found" }
  const rule = TRANSITION_STATES[action]
  if (!rule.from.includes(current.status)) {
    return { ok: false, error: "bad_state", status: current.status }
  }
  const pi =
    input.stripePaymentIntentId?.trim() || current.stripePaymentIntentId
  const tr = input.stripeTransferId?.trim() || current.stripeTransferId
  const upd = await client.query(
    `UPDATE clinical.consultation_payments
        SET status = $3,
            stripe_payment_intent_id = $4,
            stripe_transfer_id = $5,
            paid_at = CASE WHEN $3 = 'succeeded' THEN now() ELSE paid_at END,
            refunded_at = CASE WHEN $3 = 'refunded' THEN now() ELSE refunded_at END
      WHERE tenant_id = $1 AND id = $2::uuid AND status = $6
      RETURNING id`,
    [tenantId, paymentId, rule.to, pi, tr, current.status],
  )
  if (!upd.rows[0]) {
    const now = await getChargeById(client, tenantId, paymentId)
    return { ok: false, error: "bad_state", status: now?.status }
  }
  // Mirror the Stripe ids onto the session (the same facts, second seat).
  await client.query(
    `UPDATE clinical.consultation_sessions
        SET stripe_payment_intent_id = COALESCE($3, stripe_payment_intent_id),
            stripe_transfer_id = COALESCE($4, stripe_transfer_id),
            updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid`,
    [tenantId, current.sessionId, pi, tr],
  )
  const charge = await getChargeById(client, tenantId, paymentId)
  if (!charge) return { ok: false, error: "not_found" }
  if (action === "refund") {
    // §17.5's payout consequence, in the same transaction: a refunded
    // charge's payout must never release. Cancel a scheduled/frozen
    // payout record (telemed_vet_payouts — money bite 2's store) and
    // tag the cancellation on the audit trail. A payout already
    // RELEASED is untouched here — its clawback is §17's recorded
    // reverse act (payouts.ts), never a silent rewrite.
    const cancelled = await client.query(
      `UPDATE clinical.telemed_vet_payouts
          SET status = 'cancelled', updated_at = now()
        WHERE tenant_id = $1 AND payment_id = $2::uuid
          AND status IN ('scheduled', 'frozen')
        RETURNING id, vet_id, amount_cents`,
      [tenantId, paymentId],
    )
    if (cancelled.rows[0]) {
      await writeTelemedAudit(client, {
        tenantId,
        actorId: actor.actorAuthUserId,
        actorType: actor.actorType,
        action: "payout.cancelled",
        consultationSessionId: charge.sessionId,
        reason: `vet payout cancelled — the charge was refunded before release`,
        details: {
          payoutId: cancelled.rows[0].id,
          paymentId,
          vetId: cancelled.rows[0].vet_id,
          amountCents: Number(cancelled.rows[0].amount_cents),
          cause: "charge_refunded",
        },
        ipAddress: actor.req ? requestIp(actor.req) : null,
        userAgent: actor.req ? requestUserAgent(actor.req) : null,
      })
    }
  }
  const auditAction =
    action === "succeed"
      ? "payment.succeeded"
      : action === "fail"
        ? "payment.failed"
        : "payment.refunded"
  const details: Record<string, unknown> = {
    paymentId: charge.id,
    amountCents: charge.amountCents,
    vetPayoutCents: charge.vetPayoutCents,
    platformFeeCents: charge.platformFeeCents,
    stripePaymentIntentId: pi,
    stripeTransferId: tr,
  }
  if (action === "refund") {
    // The intervention's execution contract rides the audit row: the
    // exact refunds.create call (descriptor — see connect-payloads.ts).
    // When the refund is EXECUTED by charge-execution.ts this same call
    // runs against Stripe and the refund's id lands on that module's
    // audit row; a staff-recorded refund carries the descriptor as the
    // record of the call to make.
    details.refundCall = buildConsultRefundCall({
      paymentIntentId: pi,
      tenantId,
      vetId: current.vetId || "",
      sessionId: current.sessionId,
    })
  }
  await writeTelemedAudit(client, {
    tenantId,
    actorId: actor.actorAuthUserId,
    actorType: actor.actorType,
    action: auditAction,
    consultationSessionId: charge.sessionId,
    reason:
      action === "refund"
        ? `consult charge refund recorded — owner to be made whole from the charge (reverse transfer + fee returned at execution)`
        : `consult charge recorded ${rule.to}`,
    details,
    ipAddress: actor.req ? requestIp(actor.req) : null,
    userAgent: actor.req ? requestUserAgent(actor.req) : null,
  })
  return { ok: true, charge }
}

/** The platform act: staff record the processor-reported state. */
export async function transitionSessionCharge(
  client: pg.Client,
  tenantId: string,
  actorAuthUserId: string | null,
  req: Request,
  paymentId: string,
  action: ChargeTransitionAction,
  input: ChargeTransitionInput,
): Promise<ChargeTransitionResult> {
  return runChargeTransition(client, tenantId, paymentId, action, input, {
    actorAuthUserId,
    actorType: "admin",
    req,
  })
}

// ----------------------------------------------------------------------------
// §8.1 / BL-2 — the Stripe-reported outcome, applied by the webhook.
// The live charge (charge-execution.ts) executes against Stripe; its
// outcomes arrive as webhook events and land HERE, through the same
// transition machine the staff acts use — one state machine, two
// reporters. Idempotent: an outcome already reflected on the record
// (same target state, same PaymentIntent) reports applied: false and
// writes nothing, so webhook replays and races with a staff act are
// safe. The actor on the audit rows is "system" — the processor, not
// a person, reported this state.
// ----------------------------------------------------------------------------

export type StripeChargeOutcome =
  | {
      kind: "succeeded"
      stripePaymentIntentId: string
      stripeTransferId?: string | null
    }
  | { kind: "failed"; stripePaymentIntentId?: string | null }
  | { kind: "refunded"; stripePaymentIntentId?: string | null }

export type ApplyStripeOutcomeResult =
  | { ok: true; charge: SessionCharge; applied: boolean }
  | { ok: false; error: "not_recorded" | "bad_state"; status?: string }

export async function applyStripeChargeOutcome(
  client: pg.Client,
  tenantId: string,
  sessionId: string,
  outcome: StripeChargeOutcome,
): Promise<ApplyStripeOutcomeResult> {
  const recorded = await getSessionCharge(client, tenantId, sessionId)
  if (!recorded) return { ok: false, error: "not_recorded" }
  const action: ChargeTransitionAction =
    outcome.kind === "succeeded"
      ? "succeed"
      : outcome.kind === "failed"
        ? "fail"
        : "refund"
  const target = TRANSITION_STATES[action].to
  if (recorded.status === target) {
    const sameIntent =
      outcome.kind !== "succeeded" ||
      !outcome.stripePaymentIntentId ||
      recorded.stripePaymentIntentId === outcome.stripePaymentIntentId
    if (sameIntent) return { ok: true, charge: recorded, applied: false }
  }
  const res = await runChargeTransition(
    client,
    tenantId,
    recorded.id,
    action,
    {
      stripePaymentIntentId:
        "stripePaymentIntentId" in outcome
          ? outcome.stripePaymentIntentId
          : null,
      stripeTransferId:
        outcome.kind === "succeeded" ? outcome.stripeTransferId : null,
    },
    { actorAuthUserId: null, actorType: "system", req: null },
  )
  if (!res.ok) {
    return {
      ok: false,
      error: res.error === "not_found" ? "not_recorded" : "bad_state",
      status: res.status,
    }
  }
  return { ok: true, charge: res.charge, applied: true }
}

// ----------------------------------------------------------------------------
// Reads — the vet's billing (§8.1 vet side + §8.4 vet fees), the owner's
// billing (§8.1 owner side + §8.3 coordination picture), §1.8, admin.
// ----------------------------------------------------------------------------

export interface VetChargeRow {
  charge: SessionCharge
  sessionStatus: string
  scheduledAt: string | null
  petId: string
}

export async function listVetSessionCharges(
  client: pg.Client,
  vet: TelemedVetActor,
): Promise<VetChargeRow[]> {
  const res = await client.query(
    `SELECT p.id, p.tenant_id, p.session_id, p.amount_cents, p.currency,
            p.vet_payout_cents, p.platform_fee_cents,
            p.stripe_payment_intent_id, p.stripe_transfer_id, p.status,
            p.paid_at, p.refunded_at, p.created_at,
            s.status AS session_status, s.scheduled_at, s.pet_id
       FROM clinical.consultation_payments p
       JOIN clinical.consultation_sessions s
         ON s.id = p.session_id AND s.tenant_id = p.tenant_id
      WHERE p.tenant_id = $1 AND s.vet_id = $2::uuid
      ORDER BY p.created_at DESC`,
    [MASTER_TENANT(), vet.id],
  )
  return res.rows.map((r: any) => ({
    charge: shapeCharge(r),
    sessionStatus: r.session_status,
    scheduledAt: r.scheduled_at ?? null,
    petId: String(r.pet_id),
  }))
}

export interface VetFeeSchedule {
  source: "veterinarians.payout_rate_multiplier + consultation_sessions.gross_consult_fee_cents"
  /** The vet's recorded share of the gross consult fee, in [0, 1]. */
  payoutRateMultiplier: number | null
  /** Gross fees recorded on the vet's own sessions, by fee. */
  recordedFees: Array<{ grossConsultFeeCents: number; sessions: number }>
}

export async function getVetFeeSchedule(
  client: pg.Client,
  vet: TelemedVetActor,
): Promise<VetFeeSchedule> {
  const rate = await client.query(
    `SELECT payout_rate_multiplier FROM clinical.veterinarians
      WHERE tenant_id = $1 AND id = $2::uuid`,
    [MASTER_TENANT(), vet.id],
  )
  const fees = await client.query(
    `SELECT gross_consult_fee_cents AS fee, count(*)::int AS n
       FROM clinical.consultation_sessions
      WHERE tenant_id = $1 AND vet_id = $2::uuid
      GROUP BY gross_consult_fee_cents ORDER BY fee ASC`,
    [MASTER_TENANT(), vet.id],
  )
  return {
    source:
      "veterinarians.payout_rate_multiplier + consultation_sessions.gross_consult_fee_cents",
    payoutRateMultiplier:
      rate.rows[0]?.payout_rate_multiplier != null
        ? Number(rate.rows[0].payout_rate_multiplier)
        : null,
    recordedFees: fees.rows.map((r: any) => ({
      grossConsultFeeCents: Number(r.fee),
      sessions: Number(r.n),
    })),
  }
}

export interface VetPayoutSetup {
  source: "veterinarians"
  vetId: string
  /** The vet's Express connected account id, as recorded (null = none recorded). */
  connectedAccountId: string | null
  accountRecorded: boolean
  onboardingComplete: boolean
  /** The vet's recorded share of the gross consult fee, in [0, 1]. */
  payoutRateMultiplier: number | null
  payoutSchedule: {
    recorded: false
    note: string
  }
}

/** §1.8 — the vet's payout account setup state, exactly as recorded. */
export async function getVetPayoutSetup(
  client: pg.Client,
  vet: TelemedVetActor,
): Promise<VetPayoutSetup | null> {
  const res = await client.query(
    `SELECT stripe_connected_account_id, stripe_onboarding_complete,
            payout_rate_multiplier
       FROM clinical.veterinarians
      WHERE tenant_id = $1 AND id = $2::uuid`,
    [MASTER_TENANT(), vet.id],
  )
  const r = res.rows[0]
  if (!r) return null
  return {
    source: "veterinarians",
    vetId: vet.id,
    connectedAccountId: r.stripe_connected_account_id ?? null,
    accountRecorded: Boolean(r.stripe_connected_account_id),
    onboardingComplete: r.stripe_onboarding_complete === true,
    payoutRateMultiplier:
      r.payout_rate_multiplier != null ? Number(r.payout_rate_multiplier) : null,
    payoutSchedule: {
      recorded: false,
      note: "No payout delay is recorded for vets: the payout schedule (delay window) is set on the connected account when onboarding executes in production, from the platform's recorded decision for the vet. No seller policy is borrowed and no default is assumed here.",
    },
  }
}

export interface OwnerChargeRow {
  charge: SessionCharge | null
  sessionId: string
  sessionStatus: string
  scheduledAt: string | null
  grossConsultFeeCents: number
  /** §8.3 coordination picture: the session's insurance claims, as recorded. */
  claims: Array<{
    id: string
    insurerName: string | null
    status: string
    amountClaimedCents: number | null
    amountApprovedCents: number | null
  }>
}

/** The owner's billing read: their consults' charges + claim coordination. */
export async function listOwnerSessionCharges(
  client: pg.Client,
  identity: TelemedIdentity,
): Promise<OwnerChargeRow[]> {
  if (!identity.crmCustomerId) return []
  const res = await client.query(
    `SELECT s.id AS session_id, s.status AS session_status, s.scheduled_at,
            s.gross_consult_fee_cents,
            p.id AS pay_id, p.tenant_id AS pay_tenant, p.amount_cents,
            p.currency, p.vet_payout_cents, p.platform_fee_cents,
            p.stripe_payment_intent_id, p.stripe_transfer_id,
            p.status AS pay_status, p.paid_at, p.refunded_at, p.created_at
       FROM clinical.consultation_sessions s
       LEFT JOIN clinical.consultation_payments p
         ON p.session_id = s.id AND p.tenant_id = s.tenant_id
      WHERE s.tenant_id = $1 AND s.client_id = $2::uuid
      ORDER BY s.created_at DESC`,
    [MASTER_TENANT(), identity.crmCustomerId],
  )
  const claims = await client.query(
    `SELECT id, session_id, insurer_name, status, amount_claimed_cents,
            amount_approved_cents
       FROM clinical.telemed_insurance_claims
      WHERE tenant_id = $1 AND client_id = $2::uuid
      ORDER BY created_at DESC`,
    [MASTER_TENANT(), identity.crmCustomerId],
  )
  const claimsBySession = new Map<string, OwnerChargeRow["claims"]>()
  for (const c of claims.rows) {
    if (!c.session_id) continue
    const list = claimsBySession.get(c.session_id) || []
    list.push({
      id: c.id,
      insurerName: c.insurer_name ?? null,
      status: c.status,
      amountClaimedCents:
        c.amount_claimed_cents != null ? Number(c.amount_claimed_cents) : null,
      amountApprovedCents:
        c.amount_approved_cents != null ? Number(c.amount_approved_cents) : null,
    })
    claimsBySession.set(c.session_id, list)
  }
  return res.rows.map((r: any) => ({
    charge: r.pay_id
      ? shapeCharge({
          id: r.pay_id,
          session_id: r.session_id,
          amount_cents: r.amount_cents,
          currency: r.currency,
          vet_payout_cents: r.vet_payout_cents,
          platform_fee_cents: r.platform_fee_cents,
          stripe_payment_intent_id: r.stripe_payment_intent_id,
          stripe_transfer_id: r.stripe_transfer_id,
          status: r.pay_status,
          paid_at: r.paid_at,
          refunded_at: r.refunded_at,
          created_at: r.created_at,
        })
      : null,
    sessionId: r.session_id,
    sessionStatus: r.session_status,
    scheduledAt: r.scheduled_at ?? null,
    grossConsultFeeCents: Number(r.gross_consult_fee_cents),
    claims: claimsBySession.get(r.session_id) || [],
  }))
}

// ----------------------------------------------------------------------------
// §8.3 — record the insurer→owner payment settling a claim.
// ----------------------------------------------------------------------------

export type SettleClaimResult =
  | { ok: true; claim: InsuranceClaim }
  | { ok: false; error: "not_found" | "bad_state"; status?: string }

/**
 * The filing vet records that the insurer paid the owner (the claim
 * CHECK's 'paid' state — §7.1 left it to this section). From approved
 * or partially_approved only. The settled amount is the recorded
 * amount_approved_cents; no platform money moves (the insurer pays
 * the owner directly — this is the coordination RECORD).
 */
export async function settleInsuranceClaimPaid(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  claimId: string,
): Promise<SettleClaimResult> {
  const current = await getVetInsuranceClaim(client, vet, claimId)
  if (!current) return { ok: false, error: "not_found" }
  if (current.status !== "approved" && current.status !== "partially_approved") {
    return { ok: false, error: "bad_state", status: current.status }
  }
  const ownPredicate = `session_id IN (SELECT id FROM clinical.consultation_sessions
                            WHERE tenant_id = $1 AND vet_id = $3::uuid)`
  const upd = await client.query(
    `UPDATE clinical.telemed_insurance_claims
        SET status = 'paid', updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid AND ${ownPredicate}
        AND status IN ('approved', 'partially_approved')
      RETURNING id`,
    [MASTER_TENANT(), claimId, vet.id],
  )
  if (!upd.rows[0]) {
    const now = await getVetInsuranceClaim(client, vet, claimId)
    return { ok: false, error: "bad_state", status: now?.status }
  }
  const claim = await getVetInsuranceClaim(client, vet, claimId)
  if (!claim) return { ok: false, error: "not_found" }
  await writeTelemedAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: actorAuthUserId,
    actorType: "vet",
    action: "insurance_claim.paid",
    consultationSessionId: claim.sessionId,
    patientRef: claim.petId,
    reason: `insurance coordination settled — ${claim.insurerName} paid the owner the approved amount (${claim.amountApprovedCents} cents), recorded by ${vet.displayName}`,
    details: {
      claimId: claim.id,
      status: claim.status,
      insurer: claim.insurerName,
      claimNumber: claim.claimNumber,
      amountClaimedCents: claim.amountClaimedCents,
      amountApprovedCents: claim.amountApprovedCents,
      settledAmountCents: claim.amountApprovedCents,
    },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  return { ok: true, claim }
}

// ----------------------------------------------------------------------------
// Admin oversight (§8 + §8.4 admin faces — counts of designed stores
// only, every number naming its source; the §20.7/§21 idiom).
// ----------------------------------------------------------------------------

export interface AdminPaymentsOverview {
  source: "consultation_payments"
  chargeModel: "destination_charge"
  platformRole: "merchant_of_record"
  totals: {
    records: number
    byStatus: Array<{
      status: string
      count: number
      amountCents: number
      vetPayoutCents: number
      platformFeeCents: number
    }>
  }
  recent: Array<{
    charge: SessionCharge
    vetId: string | null
    vetName: string | null
    clientId: string
    sessionStatus: string
  }>
}

export async function getAdminPaymentsOverview(
  client: pg.Client,
  tenantId: string,
): Promise<AdminPaymentsOverview> {
  const byStatus = await client.query(
    `SELECT status, count(*)::int AS n,
            COALESCE(sum(amount_cents),0)::bigint AS amount,
            COALESCE(sum(vet_payout_cents),0)::bigint AS payout,
            COALESCE(sum(platform_fee_cents),0)::bigint AS fee
       FROM clinical.consultation_payments
      WHERE tenant_id = $1
      GROUP BY status ORDER BY n DESC, status ASC`,
    [tenantId],
  )
  const recent = await client.query(
    `SELECT p.id, p.tenant_id, p.session_id, p.amount_cents, p.currency,
            p.vet_payout_cents, p.platform_fee_cents,
            p.stripe_payment_intent_id, p.stripe_transfer_id, p.status,
            p.paid_at, p.refunded_at, p.created_at,
            s.vet_id, s.client_id, s.status AS session_status,
            v.display_name AS vet_name
       FROM clinical.consultation_payments p
       JOIN clinical.consultation_sessions s
         ON s.id = p.session_id AND s.tenant_id = p.tenant_id
       LEFT JOIN clinical.veterinarians v
         ON v.id = s.vet_id AND v.tenant_id = p.tenant_id
      WHERE p.tenant_id = $1
      ORDER BY p.created_at DESC
      LIMIT 50`,
    [tenantId],
  )
  const rows = byStatus.rows.map((r: any) => ({
    status: r.status,
    count: Number(r.n),
    amountCents: Number(r.amount),
    vetPayoutCents: Number(r.payout),
    platformFeeCents: Number(r.fee),
  }))
  return {
    source: "consultation_payments",
    chargeModel: "destination_charge",
    platformRole: "merchant_of_record",
    totals: {
      records: rows.reduce((a, c) => a + c.count, 0),
      byStatus: rows,
    },
    recent: recent.rows.map((r: any) => ({
      charge: shapeCharge(r),
      vetId: r.vet_id ?? null,
      vetName: r.vet_name ?? null,
      clientId: String(r.client_id),
      sessionStatus: r.session_status,
    })),
  }
}

export interface AdminFeeSchedule {
  source: "consultation_sessions.gross_consult_fee_cents + veterinarians.payout_rate_multiplier"
  recordedConsultFees: Array<{ grossConsultFeeCents: number; sessions: number }>
  recordedPayoutRates: Array<{ payoutRateMultiplier: number; vets: number }>
  pharmacyMargins: { represented: false; note: string }
}

export async function getAdminFeeSchedule(
  client: pg.Client,
  tenantId: string,
): Promise<AdminFeeSchedule> {
  const fees = await client.query(
    `SELECT gross_consult_fee_cents AS fee, count(*)::int AS n
       FROM clinical.consultation_sessions
      WHERE tenant_id = $1
      GROUP BY gross_consult_fee_cents ORDER BY fee ASC`,
    [tenantId],
  )
  const rates = await client.query(
    `SELECT payout_rate_multiplier AS rate, count(*)::int AS n
       FROM clinical.veterinarians
      WHERE tenant_id = $1
      GROUP BY payout_rate_multiplier ORDER BY rate ASC`,
    [tenantId],
  )
  return {
    source:
      "consultation_sessions.gross_consult_fee_cents + veterinarians.payout_rate_multiplier",
    recordedConsultFees: fees.rows.map((r: any) => ({
      grossConsultFeeCents: Number(r.fee),
      sessions: Number(r.n),
    })),
    recordedPayoutRates: rates.rows.map((r: any) => ({
      payoutRateMultiplier: Number(r.rate),
      vets: Number(r.n),
    })),
    pharmacyMargins: {
      represented: false,
      note: "No pharmacy margin is recorded anywhere: the fulfillment partner's economics are contract terms under the single-partner model (the addendum), and no pricing/margin store exists (§15.3).",
    },
  }
}
