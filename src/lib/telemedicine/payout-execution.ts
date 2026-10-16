import Stripe from "stripe"
import { PayoutExecutionError, payoutModeGate } from "@/lib/payments/execution-gate"

// ---------------------------------------------------------------------------
// TELEMEDICINE VET PAYOUT EXECUTION (§17.3) — the release leg for
// telemed_vet_payouts (migration 20261062), built to the §20.5
// E-SIGNATURE BOUNDARY AND NO FURTHER — deliberately.
//
// The rail as found: consultation_payments carries the §17.1 split;
// telemed_vet_payouts records one payout per succeeded charge with the
// delay window (3/5/7, recorded per payout), the Case freeze lock, and a
// stripe_payout_id column with nothing that ever writes it. The admin
// route's acts are RECORDS; its own header states no live call is made.
//
// This module executes a due release for real:
//   preflight → the payout is 'scheduled' (a 'frozen' payout is under a
//     Case lock and REFUSES — the decided model), its release window has
//     lapsed, the vet has a telemed_vet_stripe_accounts row (migration
//     20261082) with payouts_enabled, and the platform mode gate allows
//     execution (test mode, or live only production-side).
//   transfer → stripe.transfers.create of the recorded amount_cents to
//     the vet's connected account.
//   record → status 'released', released_at, stripe_payout_id — the
//     columns 20261062 already carries. GL treatment of telemed money is
//     a spine decision the §17 build explicitly did not take; this
//     module does not invent one.
//
// THE SIGNATURE BOUNDARY (§20.5, OWNER-GATED): releasing money to a vet
// rides on the consultation's signed documents, and the e-signature
// vendor is the owner's unmade decision — no signature store exists in
// the schema. checkSignatureBoundary() therefore cannot be satisfied
// today: it probes for a signature store and reports the boundary
// UNSATISFIED with the reason, and executeTelemedVetPayout refuses at
// that gate before any transfer. The day the vendor lands and its store
// exists, the gate reads it and this module executes unchanged. Nothing
// here simulates a signature, and no payout is ever marked released
// without the transfer actually happening.
// ---------------------------------------------------------------------------

type PgClient = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }>
}

export interface StripeTransferClient {
  transfers: { create: (params: Record<string, unknown>) => Promise<{ id: string }> }
}

let _stripe: Stripe | null = null
function defaultStripe(): StripeTransferClient {
  if (!_stripe) _stripe = new Stripe(process.env.STRIPE_SECRET_KEY!)
  return _stripe as unknown as StripeTransferClient
}

export interface SignatureBoundary {
  satisfied: boolean
  reason: string
}

/**
 * The §20.5 boundary check. A satisfied boundary requires a signature
 * store the executor can read a signed record from for this payment.
 * None exists (the vendor decision is the owner's, §20.5) — so today
 * this returns unsatisfied with the exact reason, and the executor
 * stops. When a store lands, extend THIS function to read it.
 */
export async function checkSignatureBoundary(
  client: PgClient,
  _paymentId: string,
): Promise<SignatureBoundary> {
  const { rows } = await client.query(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name LIKE '%signature%'`,
  )
  if (!rows.length) {
    return {
      satisfied: false,
      reason: "No signature store exists in the schema: the §20.5 e-signature vendor is owner-gated and unselected, so no signed record can exist for this consultation. Execution stops at the signature boundary.",
    }
  }
  return {
    satisfied: false,
    reason: "A signature-shaped store exists but the §20.5 vendor contract is not wired into this gate yet — refusing rather than assuming a record means signed.",
  }
}

export interface TelemedPayoutExecutionResult {
  payoutId: string
  vetId: string
  amountCents: number
  transferId: string
  mode: "test" | "live"
}

export async function executeTelemedVetPayout(
  client: PgClient,
  tenant: string,
  payoutId: string,
  opts: { stripe?: StripeTransferClient } = {},
): Promise<TelemedPayoutExecutionResult> {
  const gate = payoutModeGate()
  if (!gate.allowed) throw new PayoutExecutionError("MODE_GATE", gate.reason || "Payout execution is not allowed in this environment")
  const mode = gate.mode as "test" | "live"
  const stripe = opts.stripe ?? defaultStripe()

  const { rows } = await client.query(
    `SELECT id::text AS id, vet_id::text AS vet_id, payment_id::text AS payment_id,
            amount_cents, status, scheduled_release_at, stripe_payout_id
       FROM public.telemed_vet_payouts
      WHERE tenant_id = $1 AND id = $2::uuid`,
    [tenant, payoutId],
  )
  const payout = rows[0]
  if (!payout) throw new PayoutExecutionError("NOT_FOUND", "Telemed vet payout not found in this tenant")
  if (payout.status === "released") {
    throw new PayoutExecutionError("ALREADY_RELEASED", "Payout is already released — execution is idempotent by refusal")
  }
  if (payout.status === "frozen") {
    throw new PayoutExecutionError("FROZEN", "Payout is frozen by an open Case — the decided model's lock. The Case must resolve (unfreeze) before any release can execute")
  }
  if (payout.status !== "scheduled") {
    throw new PayoutExecutionError("NOT_SCHEDULED", `Payout is "${payout.status}"; only a scheduled payout can execute`)
  }
  if (new Date(payout.scheduled_release_at).getTime() > Date.now()) {
    throw new PayoutExecutionError("NOT_DUE", `Payout releases at ${payout.scheduled_release_at} — the delay window has not lapsed`)
  }
  const amountCents = Number(payout.amount_cents)
  if (!(amountCents > 0)) throw new PayoutExecutionError("BAD_AMOUNT", "Payout amount must be positive")

  const { rows: acctRows } = await client.query(
    `SELECT stripe_account_id, payouts_enabled FROM public.telemed_vet_stripe_accounts
      WHERE tenant_id = $1 AND vet_id = $2::uuid LIMIT 1`,
    [tenant, payout.vet_id],
  )
  const connect = acctRows[0]
  if (!connect) {
    throw new PayoutExecutionError("NO_CONNECT_ACCOUNT", "Vet has no Stripe Connect account on file (telemed_vet_stripe_accounts) — onboarding must complete before a payout can execute")
  }
  if (!connect.payouts_enabled) {
    throw new PayoutExecutionError("PAYOUTS_NOT_ENABLED", "The vet's connected account does not have payouts_enabled")
  }

  // THE BOUNDARY — checked last, after every executable precondition, so
  // a refusal here means the rail is otherwise ready and only the
  // owner-gated signature leg is missing.
  const boundary = await checkSignatureBoundary(client, String(payout.payment_id))
  if (!boundary.satisfied) {
    throw new PayoutExecutionError("SIGNATURE_BOUNDARY", boundary.reason)
  }

  const transfer = await stripe.transfers.create({
    amount: amountCents,
    currency: "usd",
    destination: String(connect.stripe_account_id),
    transfer_group: `telemed_payout_${payoutId}`,
    description: `Telemed vet payout ${payoutId}`,
    metadata: { payout_id: payoutId, vet_id: String(payout.vet_id), tenant_id: tenant, payment_id: String(payout.payment_id) },
  })

  const { rows: upd } = await client.query(
    `UPDATE public.telemed_vet_payouts
        SET status = 'released', released_at = now(), stripe_payout_id = $3, updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid AND status = 'scheduled'
      RETURNING id`,
    [tenant, payoutId, transfer.id],
  )
  if (!upd.length) {
    throw new PayoutExecutionError("RACE", `Payout state changed under execution — Stripe transfer ${transfer.id} exists and is recorded here for reconciliation`)
  }
  return { payoutId, vetId: String(payout.vet_id), amountCents, transferId: transfer.id, mode }
}
