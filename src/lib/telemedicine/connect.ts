import "server-only"
import type Stripe from "stripe"
import type pg from "pg"
import { writeTelemedAudit } from "@/lib/telemedicine/audit"
import {
  buildVetAccountCreatePayload,
  buildVetOnboardingLinkPayload,
  isPayoutDelayDays,
  type PayoutDelayDays,
} from "@/lib/telemedicine/connect-payloads"

// ============================================================================
// telemedicine/connect.ts — VET PAYOUTS VIA STRIPE CONNECT EXPRESS
// (owner ruling, 2026-10-16): telemedicine money runs on the SAME rail
// as the marketplace sellers — Connect Express, platform as Merchant
// of Record. This module is the vet side of that rail; it introduces
// NO parallel money code:
//
//   · Account payloads come from telemedicine/connect-payloads.ts (the
//     decided agency-model shapes, mirroring the seller side's).
//   · The account store is public.telemed_vet_stripe_accounts
//     (migration 20261092 — the same wave that built the seller store
//     and the seller payout executor this work mirrors), PLUS the
//     roster record's own seat (clinical.veterinarians
//     .stripe_connected_account_id / stripe_onboarding_complete), which
//     is what §1.8's payout-setup face and §17's release paths read.
//     Both seats are written in one transaction: they are the platform's
//     designed mirrors of one fact, not two sources of truth — reads
//     resolve the store first, then the roster seat.
//   · Status sync is Stripe's own flags (charges_enabled /
//     payouts_enabled / details_submitted) copied onto both seats —
//     from an accounts.retrieve on demand, and from the Stripe
//     account.updated webhook (see syncTelemedVetConnectByStripeId).
//   · Execution lives in telemedicine/payout-execution.ts, built to
//     the seller executor's discipline. Nothing here moves money.
//
// Bank details NEVER touch this app: onboarding is Stripe-hosted
// (accountLinks), exactly like the tenant Connect flow already live.
// ============================================================================

export interface VetConnectState {
  /** The vet's Express account id, when one exists in either seat. */
  stripeAccountId: string | null
  chargesEnabled: boolean
  payoutsEnabled: boolean
  /** details_submitted on the account (Stripe's onboarding-complete fact). */
  onboardingComplete: boolean
  /** The store row's disabled-reason, when Stripe reports one. */
  disabledReason: string | null
  /** Where the state was read from. */
  seat: "store" | "veterinarian" | "none"
}

const EMPTY_STATE: VetConnectState = {
  stripeAccountId: null,
  chargesEnabled: false,
  payoutsEnabled: false,
  onboardingComplete: false,
  disabledReason: null,
  seat: "none",
}

/**
 * Resolve a vet's Connect state: the platform store first (it carries
 * the live Stripe flags), then the roster seat (id + onboarding flag
 * only — the roster record carries no charges/payouts flags, so a
 * roster-only state reports charges/payouts as not-yet-known false and
 * callers that need the flags sync from Stripe).
 */
export async function resolveVetConnectState(
  client: pg.Client,
  tenantId: string,
  vetId: string,
): Promise<VetConnectState> {
  const store = await client.query(
    `SELECT stripe_account_id, charges_enabled, payouts_enabled,
            onboarding_complete, disabled_reason
       FROM public.telemed_vet_stripe_accounts
      WHERE tenant_id = $1 AND vet_id = $2
      LIMIT 1`,
    [tenantId, vetId],
  ).catch(() => null)
  const row = store?.rows[0]
  if (row?.stripe_account_id) {
    return {
      stripeAccountId: String(row.stripe_account_id),
      chargesEnabled: Boolean(row.charges_enabled),
      payoutsEnabled: Boolean(row.payouts_enabled),
      onboardingComplete: Boolean(row.onboarding_complete),
      disabledReason: row.disabled_reason ? String(row.disabled_reason) : null,
      seat: "store",
    }
  }
  const vet = await client.query(
    `SELECT stripe_connected_account_id, stripe_onboarding_complete
       FROM clinical.veterinarians
      WHERE tenant_id = $1 AND id = $2
      LIMIT 1`,
    [tenantId, vetId],
  ).catch(() => null)
  const v = vet?.rows[0]
  if (v?.stripe_connected_account_id) {
    return {
      ...EMPTY_STATE,
      stripeAccountId: String(v.stripe_connected_account_id),
      onboardingComplete: Boolean(v.stripe_onboarding_complete),
      seat: "veterinarian",
    }
  }
  return EMPTY_STATE
}

/** Write Stripe's account flags onto BOTH seats, in the caller's transaction. */
async function persistConnectState(
  client: pg.Client,
  tenantId: string,
  vetId: string,
  account: Pick<
    Stripe.Account,
    "id" | "charges_enabled" | "payouts_enabled" | "details_submitted"
  > & { requirements?: { disabled_reason?: string | null } | null },
): Promise<void> {
  const disabledReason = account.requirements?.disabled_reason ?? null
  await client.query(
    `INSERT INTO public.telemed_vet_stripe_accounts
       (tenant_id, vet_id, stripe_account_id, charges_enabled,
        payouts_enabled, onboarding_complete, disabled_reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (stripe_account_id) DO UPDATE
       SET charges_enabled = EXCLUDED.charges_enabled,
           payouts_enabled = EXCLUDED.payouts_enabled,
           onboarding_complete = EXCLUDED.onboarding_complete,
           disabled_reason = EXCLUDED.disabled_reason`,
    [
      tenantId,
      vetId,
      account.id,
      Boolean(account.charges_enabled),
      Boolean(account.payouts_enabled),
      Boolean(account.details_submitted),
      disabledReason,
    ],
  )
  await client.query(
    `UPDATE clinical.veterinarians
        SET stripe_connected_account_id = $3,
            stripe_onboarding_complete = $4
      WHERE tenant_id = $1 AND id = $2`,
    [tenantId, vetId, account.id, Boolean(account.details_submitted)],
  )
}

export type VetConnectErrorCode =
  | "VET_NOT_FOUND"
  | "INVALID_DELAY"
  | "STRIPE_UNCONFIGURED"
  | "STRIPE_ERROR"

export class VetConnectError extends Error {
  code: VetConnectErrorCode
  constructor(code: VetConnectErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export interface StartVetOnboardingInput {
  tenantId: string
  vetId: string
  /**
   * The payout delay the account is BORN with — a recorded platform
   * input chosen at this act (the ruling's {3,5,7}); the payload
   * contract has no default, and neither does this function.
   */
  delayDays: PayoutDelayDays
  refreshUrl: string
  returnUrl: string
  actorId?: string | null
  ipAddress?: string | null
  userAgent?: string | null
}

/**
 * Start (or resume) a vet's Express onboarding: create the account on
 * first use — persisted to both seats BEFORE the link is minted, so a
 * vet who abandons hosted onboarding resumes the same account — then
 * return Stripe's hosted onboarding URL. Re-running with an existing
 * account simply mints a fresh link (account links are single-use).
 */
export async function startVetConnectOnboarding(
  client: pg.Client,
  stripe: Stripe | null,
  input: StartVetOnboardingInput,
): Promise<{ url: string; stripeAccountId: string; created: boolean }> {
  if (!stripe) {
    throw new VetConnectError(
      "STRIPE_UNCONFIGURED",
      "Stripe is not configured — payout setup is unavailable until Stripe is configured.",
    )
  }
  if (!isPayoutDelayDays(input.delayDays)) {
    throw new VetConnectError(
      "INVALID_DELAY",
      "Choose a payout window of 3, 5, or 7 days.",
    )
  }
  const vetRes = await client.query(
    `SELECT id FROM clinical.veterinarians
      WHERE tenant_id = $1 AND id = $2 LIMIT 1`,
    [input.tenantId, input.vetId],
  )
  const vet = vetRes.rows[0]
  if (!vet) {
    throw new VetConnectError(
      "VET_NOT_FOUND",
      "No veterinarian record is attached to this sign-in.",
    )
  }

  const existing = await resolveVetConnectState(client, input.tenantId, input.vetId)
  let accountId = existing.stripeAccountId
  let created = false
  if (!accountId) {
    let account: Stripe.Account
    try {
      account = await stripe.accounts.create(
        buildVetAccountCreatePayload({
          vetId: input.vetId,
          tenantId: input.tenantId,
          // The roster record carries no email column; Stripe's hosted
          // onboarding collects the account email itself.
          email: null,
          delayDays: input.delayDays,
        }),
      )
    } catch (e) {
      throw new VetConnectError(
        "STRIPE_ERROR",
        e instanceof Error ? e.message : "Stripe could not create the payout account.",
      )
    }
    accountId = account.id
    created = true
    await persistConnectState(client, input.tenantId, input.vetId, account)
  }

  let link: Stripe.AccountLink
  try {
    link = await stripe.accountLinks.create(
      buildVetOnboardingLinkPayload({
        accountId,
        refreshUrl: input.refreshUrl,
        returnUrl: input.returnUrl,
      }),
    )
  } catch (e) {
    throw new VetConnectError(
      "STRIPE_ERROR",
      e instanceof Error ? e.message : "Stripe could not start onboarding.",
    )
  }

  await writeTelemedAudit(client, {
    tenantId: input.tenantId,
    actorId: input.actorId ?? null,
    actorType: "vet",
    action: "connect.onboarding_started",
    reason: created
      ? "Vet Stripe Connect Express account created; hosted onboarding started"
      : "Vet Stripe Connect hosted onboarding resumed",
    details: {
      vetId: input.vetId,
      stripeAccountId: accountId,
      delayDays: input.delayDays,
      accountCreated: created,
    },
    ipAddress: input.ipAddress ?? null,
    userAgent: input.userAgent ?? null,
  })
  return { url: link.url, stripeAccountId: accountId, created }
}

/**
 * Refresh a vet's Connect state from Stripe (accounts.retrieve) and
 * persist the flags to both seats. Returns the fresh state. A vet with
 * no account gets the honest empty state — sync never creates one.
 */
export async function syncVetConnectStatus(
  client: pg.Client,
  stripe: Stripe | null,
  tenantId: string,
  vetId: string,
): Promise<VetConnectState> {
  if (!stripe) {
    throw new VetConnectError(
      "STRIPE_UNCONFIGURED",
      "Stripe is not configured — payout status cannot be refreshed.",
    )
  }
  const current = await resolveVetConnectState(client, tenantId, vetId)
  if (!current.stripeAccountId) return current
  let account: Stripe.Account
  try {
    account = await stripe.accounts.retrieve(current.stripeAccountId)
  } catch (e) {
    throw new VetConnectError(
      "STRIPE_ERROR",
      e instanceof Error ? e.message : "Stripe could not return the payout account.",
    )
  }
  await persistConnectState(client, tenantId, vetId, account)
  return resolveVetConnectState(client, tenantId, vetId)
}

/**
 * Webhook leg (account.updated): sync whichever telemed vet owns the
 * Stripe account, by account id, across both seats. Best-effort by
 * contract — the webhook handler calls this inside its own try/catch;
 * an account that belongs to no vet is a no-op.
 */
export async function syncTelemedVetConnectByStripeId(
  client: pg.Client,
  account: Stripe.Account,
): Promise<boolean> {
  const store = await client.query(
    `SELECT tenant_id, vet_id FROM public.telemed_vet_stripe_accounts
      WHERE stripe_account_id = $1 LIMIT 1`,
    [account.id],
  ).catch(() => null)
  let tenantId = store?.rows[0]?.tenant_id as string | undefined
  let vetId = store?.rows[0]?.vet_id as string | undefined
  if (!vetId) {
    const vet = await client.query(
      `SELECT tenant_id, id FROM clinical.veterinarians
        WHERE stripe_connected_account_id = $1 LIMIT 1`,
      [account.id],
    ).catch(() => null)
    tenantId = vet?.rows[0]?.tenant_id as string | undefined
    vetId = vet?.rows[0]?.id as string | undefined
  }
  if (!tenantId || !vetId) return false
  await persistConnectState(client, String(tenantId), String(vetId), account)
  return true
}
