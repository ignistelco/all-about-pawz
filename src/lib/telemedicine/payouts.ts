import "server-only"
import type pg from "pg"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import {
  resolveTelemedVet,
  type TelemedVetActor,
} from "@/lib/telemedicine/prescriptions"
import {
  writeTelemedAudit,
  requestIp,
  requestUserAgent,
} from "@/lib/telemedicine/audit"
import {
  isPayoutDelayDays,
  buildVetPayoutHoldCall,
  buildVetPayoutReleaseCall,
  type PayoutDelayDays,
} from "@/lib/telemedicine/connect-payloads"

export { resolveTelemedVet }
export type { TelemedVetActor }

// ============================================================================
// telemedicine/payouts.ts — Telemedicine §17 PAYOUTS + §14.4 PRICING /
// PACKAGES + §14.6 EARNINGS DASHBOARD — the money program's second
// (final) bite, in the DECIDED Connect architecture (Sunny, 2026-10-14:
// agency model — platform is Merchant of Record; Connect Express
// destination charges; the platform strips its fee and the net passes
// to the vet's connected account, where it sits in a payout delay
// window; a buyer Case freezes that transaction's payout → resolution
// → platform intervenes: release / refund / reverse).
//
// ⚠️ NO live Stripe calls are made or attempted by this module. Live
// processor keys exist ONLY in the production env (Sunny's standing
// rule); execution is production-side. Everything here is RECORDED
// state on the platform's own stores + the call DESCRIPTORS in
// connect-payloads.ts that production execution will consume. NO
// money moves and NO journal entries are posted: the GL treatment of
// telemed money is an accounting-spine decision this program
// deliberately does not make silently — it is named, not taken.
//
// THE TREE (telemedicine-portal-tree.md, quoted verbatim):
//   "17 · Payouts ★ [5]
//    ├── 17.1 Split payments (client → vet / pharmacy / platform) ⚡ M3  P1
//    ├── 17.2 Commission & fee structure                   ⚡ M3        P1
//    ├── 17.3 Payouts & payout schedule                    ⚡ M3        P1
//    ├── 17.4 Tax handling & 1099 reporting                ⚡ M3,M5     P2
//    └── 17.5 Refunds & chargebacks                        ⚡ M3,M13    P1"
//   "14 · SELL & LIST (vets) ★ [6]
//    ├── 14.4 Pricing, packages & follow-up plans          ⚡ M3,M14    P1
//    └── 14.6 Earnings dashboard                           ⚡ M3,M14    P1"
//   "16.5 Auto-refill & subscription orders               ⚡ M3,M14    P2"
//
// CENSUS (live schema read FIRSTHAND via information_schema +
// pg_constraint, 2026-10-14 — never inferred from names):
//
//   17.1 SPLITS — the vet + platform legs are bite 1's charge record
//   (consultation_payments: amount = vet_payout + platform_fee by
//   construction). THE PHARMACY LEG DOES NOT EXIST IN THE CONSULT
//   CHARGE AND IS NOT INVENTED HERE: the rulings addendum reduced
//   pharmacy economics to "a simple partner payout or margin
//   arrangement" — contract terms with the ONE fulfillment partner
//   (§15.3's pricing/margin store likewise does not exist). Product
//   money bills through the commerce spine (§8.5, named in bite 1).
//
//   17.3 THE PAYOUT RECORD — NO vet-keyed payout store existed:
//   seller_payouts is seller-keyed (seller_id NOT NULL), acct_payouts
//   is the accounting spine's actor-less payout ledger (it carries
//   gl_journal_entry_id — the GL seat this program does not take).
//   Per the CODIFY RULE (Sunny, 2026-10-14: his text IS the ruling —
//   a tree-designed store gets designed from the tree and built),
//   clinical.telemed_vet_payouts was CREATED LIVE under bookkeeping
//   number 20261062 (the .sql is a branch RECORD only; schema applies
//   in Supabase), designed from the tree + the platform's own payout
//   precedents (seller_payouts' per-payee grain, acct_payouts'
//   scheduled/status vocabulary) + the decided model's per-
//   transaction Case lock — ONE payout per charge:
//     id uuid PK · tenant_id uuid NOT NULL · vet_id uuid NOT NULL
//     FK → veterinarians · payment_id uuid NOT NULL FK →
//     consultation_payments, UNIQUE(payment_id) · amount_cents int
//     NOT NULL CHECK >= 0 (the charge's recorded vet_payout_cents) ·
//     currency char(3) DEFAULT 'USD' · delay_days int NOT NULL
//     CHECK (3 | 5 | 7) — the ruling's vocabulary; the delay is a
//     RECORDED input per payout (bite 1 verified NO text sets a vet
//     delay policy or tier; the seller 3/5/7 policy_settings scope is
//     NOT borrowed) · status text NOT NULL DEFAULT 'scheduled',
//     CHECK (scheduled | frozen | released | reversed | cancelled) ·
//     scheduled_release_at timestamptz NOT NULL (= the charge's
//     paid_at + delay_days, computed at schedule time from the
//     RECORDED paid_at) · frozen_at / freeze_reason · released_at ·
//     reversed_at · stripe_payout_id text NULL (the connected-
//     account payout id, a recorded input at release) · created_at /
//     updated_at. RLS ENABLED, zero policies (parity: every telemed
//     store reads relrowsecurity = true, not forced; the app reads
//     via the owner-role pool). The lifecycle below is the state
//     machine the CHECK allows:
//       scheduled → frozen (a Case; reason required) → scheduled
//       (unfreeze) · scheduled → released (the window lapsed; staff
//       record the release the account's schedule produced) ·
//       scheduled | frozen → cancelled (the charge was refunded —
//       billing.ts's refund act cancels it in the same transaction;
//       an admin may also cancel with a reason) · released →
//       reversed (a chargeback / post-release refund claws the net
//       back; reason required). A FROZEN payout cannot release —
//       the route guard + the status-guarded UPDATE both refuse.
//     The freeze's execution contract rides its audit row (the
//     transfers.createReversal descriptor on the charge's transfer);
//     the unfreeze's carries the transfers.create descriptor that
//     sends the held net back. A never-frozen release has NO call:
//     the account's payout schedule lapses on its own (Scenario A).
//
//   17.2 COMMISSION & FEE STRUCTURE — the recorded-facts read below:
//   per-vet recorded payout_rate_multiplier beside the vet's recorded
//   charge sums, plus the tenant's recorded rate distribution. The
//   tree names NO rate-setting act ("Commission & fee structure" is
//   a structure, not a verb): the rate itself is recorded by
//   credentialing on the vet record (§14's census: the profile route
//   refuses payout fields outright), so this face is a READ — no new
//   rate-setting act is built and none is implied.
//
//   17.4 TAX HANDLING & 1099 — NO vet tax register existed; the
//   platform's designed payee-register shape is seller_tax_documents
//   (doc_type, tax_year, document_url, status — M4/E3's desk).
//   clinical.telemed_vet_tax_documents was created in the same 20261062
//   step, mirroring that shape vet-keyed (+ the vet FK telemed
//   stores carry). Document vocabulary, following the E3 precedent
//   (the register records the documents the payee relationship
//   actually uses): 'W-9' (collection) and '1099-NEC' (the 1099 form
//   for nonemployee compensation — the vet is a contractor the
//   platform pays; the seller register's 1099-K is the payment-
//   settlement instrument, a different payee relationship).
//   Statuses mirror E3's register: pending | received | verified |
//   issued | rejected; 'issued' requires the artifact URL (E3's
//   rule — the issued form must exist for the record to point at;
//   generating or filing the form is NOT built — no generation
//   machinery, no IRS integration; the register records the issued
//   artifact). The REPORTING read: per vet, per tax year, the
//   amounts this platform PAID OUT — released payouts by
//   released_at year — with reversed amounts reported separately,
//   never silently netted (a reversal is a correction the filing
//   must see). Amounts still scheduled/frozen are NOT paid and are
//   reported as their own block, never merged into paid totals.
//
//   17.5 REFUNDS & CHARGEBACKS — refunds are bite 1's transition on
//   the charge (succeeded → refunded, the refunds.create descriptor
//   on its audit row), and this bite adds their payout consequence:
//   a refunded charge's scheduled/frozen payout is CANCELLED in the
//   same transaction (the money never releases), and a refund or
//   chargeback landing AFTER release REVERSES the payout record
//   (the clawback's descriptor rides the audit row). The chargeback
//   CASE itself has no telemed store: commerce_disputes' payment FK
//   is composite-keyed to commerce_payments (read firsthand — it
//   cannot carry a consultation_payments id), and the dispute case
//   rides the ONE support desk (§13.4 client disputes, built). What
//   §17.5 owns here is the money record's side: freeze on the Case,
//   reverse on the outcome — both recorded, both audited.
//
//   14.4 PRICING, PACKAGES & FOLLOW-UP PLANS — pricing is §8.4's
//   recorded-facts fee schedule (bite 1, WIRED: the vet face at
//   /api/telemed/billing + the admin face). PACKAGES and FOLLOW-UP
//   PLANS are NAMED, not built: a package is a priced bundle of
//   consults and a follow-up plan is a scheduled series — both ride
//   the shape §8.2 left undefined (the tree's text for subscriptions
//   is the single word "Subscriptions": no shape, cadence, or price
//   anywhere in Sunny's text) and the consult-types store §14.2
//   already found absent. Inventing a bundle shape would be
//   fabrication, not codification; §16.5's auto-refill machinery
//   rides the same call and closes by the same census.
//
//   14.6 EARNINGS DASHBOARD — the vet's own face below: computed
//   from the records on every read, never stored counters. Three
//   blocks, each naming its source: the SESSION money columns bite 1
//   stamps (the consult records' recorded fees + splits), the CHARGE
//   records (consultation_payments by their own states — pending is
//   recorded-not-yet-succeeded, succeeded is earned, refunded is
//   returned), and the PAYOUT records (scheduled awaiting its
//   window, frozen under a Case, released = paid out, reversed,
//   cancelled), plus a monthly series (earned by the charge's
//   paid_at month; paid out by the payout's released_at month).
//
//   AUDIT (writeTelemedAudit, HIPAA standard, actor ID-tagged —
//   vocabulary registered in audit.ts): payout.scheduled /
//   payout.frozen / payout.unfrozen / payout.released /
//   payout.reversed / payout.cancelled / vet_tax_document.recorded /
//   vet_tax_document.updated. The acts are PLATFORM acts (staff-
//   gated routes) because execution is production-side: staff record
//   the state the processor reports, exactly as bite 1 records
//   charge states. Refusals are not mutations and write no row.
// ============================================================================

const PAYOUT_SELECT = `
  SELECT po.id, po.tenant_id, po.vet_id, po.payment_id, po.amount_cents,
         po.currency, po.delay_days, po.status, po.scheduled_release_at,
         po.frozen_at, po.freeze_reason, po.released_at, po.reversed_at,
         po.stripe_payout_id, po.created_at, po.updated_at,
         p.session_id, p.status AS charge_status, p.paid_at AS charge_paid_at,
         p.stripe_transfer_id AS charge_transfer_id,
         s.pet_id, s.client_id
    FROM clinical.telemed_vet_payouts po
    JOIN clinical.consultation_payments p
      ON p.id = po.payment_id AND p.tenant_id = po.tenant_id
    JOIN clinical.consultation_sessions s
      ON s.id = p.session_id AND s.tenant_id = po.tenant_id`

export interface VetPayout {
  id: string
  vetId: string
  paymentId: string
  sessionId: string
  amountCents: number
  currency: string
  delayDays: number
  status: string
  scheduledReleaseAt: string
  /** Computed on read: a scheduled payout whose window has lapsed. */
  releaseDue: boolean
  frozenAt: string | null
  freezeReason: string | null
  releasedAt: string | null
  reversedAt: string | null
  stripePayoutId: string | null
  chargeStatus: string
  createdAt: string
  updatedAt: string
}

function shapePayout(r: any): VetPayout {
  return {
    id: r.id,
    vetId: r.vet_id,
    paymentId: r.payment_id,
    sessionId: r.session_id,
    amountCents: Number(r.amount_cents),
    currency: String(r.currency || "USD").trim() || "USD",
    delayDays: Number(r.delay_days),
    status: r.status,
    scheduledReleaseAt: r.scheduled_release_at,
    releaseDue:
      r.status === "scheduled" &&
      r.scheduled_release_at != null &&
      new Date(r.scheduled_release_at).getTime() <= Date.now(),
    frozenAt: r.frozen_at ?? null,
    freezeReason: r.freeze_reason ?? null,
    releasedAt: r.released_at ?? null,
    reversedAt: r.reversed_at ?? null,
    stripePayoutId: r.stripe_payout_id ?? null,
    chargeStatus: r.charge_status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

async function getPayoutById(
  client: pg.Client,
  tenantId: string,
  payoutId: string,
): Promise<(VetPayout & { petId: string; chargeTransferId: string | null }) | null> {
  const res = await client.query(
    `${PAYOUT_SELECT}
      WHERE po.tenant_id = $1 AND po.id = $2::uuid`,
    [tenantId, payoutId],
  )
  if (!res.rows[0]) return null
  const r = res.rows[0]
  return {
    ...shapePayout(r),
    petId: String(r.pet_id),
    chargeTransferId: r.charge_transfer_id ?? null,
  }
}

// ----------------------------------------------------------------------------
// §17.3 — schedule a succeeded charge's payout (the store's first writer).
// ----------------------------------------------------------------------------

export type SchedulePayoutResult =
  | { ok: true; payout: VetPayout }
  | {
      ok: false
      error:
        | "charge_not_found"
        | "charge_not_succeeded"
        | "paid_at_missing"
        | "already_scheduled"
        | "bad_delay"
      status?: string
      payout?: VetPayout
    }

export async function scheduleVetPayout(
  client: pg.Client,
  tenantId: string,
  actorAuthUserId: string | null,
  req: Request,
  paymentId: string,
  delayDays: number,
): Promise<SchedulePayoutResult> {
  if (!isPayoutDelayDays(delayDays)) return { ok: false, error: "bad_delay" }
  const ch = await client.query(
    `SELECT p.id, p.status, p.vet_payout_cents, p.currency, p.paid_at,
            p.session_id, s.vet_id, s.pet_id
       FROM clinical.consultation_payments p
       JOIN clinical.consultation_sessions s
         ON s.id = p.session_id AND s.tenant_id = p.tenant_id
      WHERE p.tenant_id = $1 AND p.id = $2::uuid`,
    [tenantId, paymentId],
  )
  const c = ch.rows[0]
  if (!c) return { ok: false, error: "charge_not_found" }
  if (c.status !== "succeeded") {
    return { ok: false, error: "charge_not_succeeded", status: c.status }
  }
  if (!c.paid_at) return { ok: false, error: "paid_at_missing" }
  const existing = await client.query(
    `SELECT id FROM clinical.telemed_vet_payouts
      WHERE tenant_id = $1 AND payment_id = $2::uuid`,
    [tenantId, paymentId],
  )
  if (existing.rows[0]) {
    const payout = await getPayoutById(client, tenantId, existing.rows[0].id)
    return { ok: false, error: "already_scheduled", payout: payout ?? undefined }
  }
  const releaseAt = new Date(
    new Date(c.paid_at).getTime() + delayDays * 24 * 60 * 60 * 1000,
  ).toISOString()
  const ins = await client.query(
    `INSERT INTO clinical.telemed_vet_payouts
       (tenant_id, vet_id, payment_id, amount_cents, currency, delay_days,
        status, scheduled_release_at)
     VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6, 'scheduled', $7::timestamptz)
     ON CONFLICT (payment_id) DO NOTHING
     RETURNING id`,
    [
      tenantId,
      c.vet_id,
      paymentId,
      Number(c.vet_payout_cents),
      String(c.currency || "USD").trim().slice(0, 3).toUpperCase() || "USD",
      delayDays,
      releaseAt,
    ],
  )
  if (!ins.rows[0]) {
    const raced = await client.query(
      `SELECT id FROM clinical.telemed_vet_payouts
        WHERE tenant_id = $1 AND payment_id = $2::uuid`,
      [tenantId, paymentId],
    )
    const payout = raced.rows[0]
      ? await getPayoutById(client, tenantId, raced.rows[0].id)
      : null
    return { ok: false, error: "already_scheduled", payout: payout ?? undefined }
  }
  const payout = await getPayoutById(client, tenantId, ins.rows[0].id)
  if (!payout) return { ok: false, error: "charge_not_found" }
  await writeTelemedAudit(client, {
    tenantId,
    actorId: actorAuthUserId,
    actorType: "admin",
    action: "payout.scheduled",
    consultationSessionId: c.session_id,
    patientRef: c.pet_id ? String(c.pet_id) : null,
    reason: `vet payout scheduled — ${payout.amountCents} cents release after the recorded ${delayDays}-day window (charge paid ${c.paid_at})`,
    details: {
      payoutId: payout.id,
      paymentId,
      vetId: c.vet_id,
      amountCents: payout.amountCents,
      delayDays,
      scheduledReleaseAt: releaseAt,
    },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  return { ok: true, payout }
}

// ----------------------------------------------------------------------------
// §17.3 / §17.5 — the payout lifecycle acts (freeze / unfreeze / release /
// reverse / cancel). All state-guarded; every act audited.
// ----------------------------------------------------------------------------

export type PayoutAction = "freeze" | "unfreeze" | "release" | "reverse" | "cancel"

export interface PayoutActionInput {
  reason?: string | null
  stripePayoutId?: string | null
}

export type PayoutActionResult =
  | { ok: true; payout: VetPayout }
  | { ok: false; error: "not_found" | "bad_state" | "reason_required"; status?: string }

const PAYOUT_TRANSITIONS: Record<
  PayoutAction,
  { from: string[]; to: string; audit: string }
> = {
  freeze: { from: ["scheduled"], to: "frozen", audit: "payout.frozen" },
  unfreeze: { from: ["frozen"], to: "scheduled", audit: "payout.unfrozen" },
  release: { from: ["scheduled"], to: "released", audit: "payout.released" },
  reverse: { from: ["released"], to: "reversed", audit: "payout.reversed" },
  cancel: { from: ["scheduled", "frozen"], to: "cancelled", audit: "payout.cancelled" },
}

export async function transitionVetPayout(
  client: pg.Client,
  tenantId: string,
  actorAuthUserId: string | null,
  req: Request,
  payoutId: string,
  action: PayoutAction,
  input: PayoutActionInput,
): Promise<PayoutActionResult> {
  const current = await getPayoutById(client, tenantId, payoutId)
  if (!current) return { ok: false, error: "not_found" }
  const rule = PAYOUT_TRANSITIONS[action]
  if (!rule.from.includes(current.status)) {
    return { ok: false, error: "bad_state", status: current.status }
  }
  const reason = (input.reason || "").trim() || null
  if ((action === "freeze" || action === "reverse") && !reason) {
    return { ok: false, error: "reason_required" }
  }
  const upd = await client.query(
    `UPDATE clinical.telemed_vet_payouts
        SET status = $3,
            frozen_at = CASE WHEN $3 = 'frozen' THEN now()
                             WHEN $3 = 'scheduled' THEN NULL ELSE frozen_at END,
            freeze_reason = CASE WHEN $3 = 'frozen' THEN $4
                                 WHEN $3 = 'scheduled' THEN NULL ELSE freeze_reason END,
            released_at = CASE WHEN $3 = 'released' THEN now() ELSE released_at END,
            reversed_at = CASE WHEN $3 = 'reversed' THEN now() ELSE reversed_at END,
            stripe_payout_id = CASE WHEN $3 = 'released' THEN COALESCE($5, stripe_payout_id)
                                    ELSE stripe_payout_id END,
            updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid AND status = $6
      RETURNING id`,
    [
      tenantId,
      payoutId,
      rule.to,
      reason,
      input.stripePayoutId?.trim() || null,
      current.status,
    ],
  )
  if (!upd.rows[0]) {
    const now = await getPayoutById(client, tenantId, payoutId)
    return { ok: false, error: "bad_state", status: now?.status }
  }
  const payout = await getPayoutById(client, tenantId, payoutId)
  if (!payout) return { ok: false, error: "not_found" }
  const details: Record<string, unknown> = {
    payoutId: payout.id,
    paymentId: payout.paymentId,
    vetId: payout.vetId,
    amountCents: payout.amountCents,
    delayDays: payout.delayDays,
    scheduledReleaseAt: payout.scheduledReleaseAt,
  }
  if (reason) details.reason = reason
  if (action === "freeze") {
    // The freeze's execution contract: pull the charge's net back from
    // the vet's connected account while the Case is open.
    details.holdCall = buildVetPayoutHoldCall({
      transferId: current.chargeTransferId,
      tenantId,
      vetId: payout.vetId,
      sessionId: payout.sessionId,
      paymentId: payout.paymentId,
    })
  }
  if (action === "unfreeze") {
    // The release-after-hold contract: send the held net back to the
    // vet's connected account as a fresh transfer.
    const vetRes = await client.query(
      `SELECT stripe_connected_account_id FROM clinical.veterinarians
        WHERE tenant_id = $1 AND id = $2::uuid`,
      [tenantId, payout.vetId],
    )
    details.releaseCall = buildVetPayoutReleaseCall({
      amountCents: payout.amountCents,
      currency: payout.currency,
      destinationAccountId: vetRes.rows[0]?.stripe_connected_account_id ?? null,
      tenantId,
      vetId: payout.vetId,
      sessionId: payout.sessionId,
      paymentId: payout.paymentId,
    })
  }
  if (action === "release") {
    details.execution = {
      mechanism: "connected_account_payout_schedule",
      note: "Scenario A: the account's payout schedule lapses at scheduled_release_at and Stripe pays the vet's bank — there is no platform API call for a never-frozen release; this row records the release the schedule produced, with the connected-account payout id as reported.",
      stripePayoutId: payout.stripePayoutId,
    }
  }
  if (action === "reverse") {
    details.clawbackCall = buildVetPayoutHoldCall({
      transferId: current.chargeTransferId,
      tenantId,
      vetId: payout.vetId,
      sessionId: payout.sessionId,
      paymentId: payout.paymentId,
    })
  }
  await writeTelemedAudit(client, {
    tenantId,
    actorId: actorAuthUserId,
    actorType: "admin",
    action: rule.audit,
    consultationSessionId: payout.sessionId,
    patientRef: current.petId,
    reason:
      action === "freeze"
        ? `vet payout frozen — Case open: ${reason}`
        : action === "unfreeze"
          ? `vet payout unfrozen — Case resolved; the recorded window governs release from the original paid date`
          : action === "release"
            ? `vet payout release recorded — ${payout.amountCents} cents out under the account's payout schedule`
            : action === "reverse"
              ? `vet payout reversed — clawback recorded: ${reason}`
              : `vet payout cancelled${reason ? ` — ${reason}` : ""}`,
    details,
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  return { ok: true, payout }
}

/** The vet's own payout records (§17.3 vet face; rides §14.6's dashboard). */
export async function listVetPayouts(
  client: pg.Client,
  vet: TelemedVetActor,
): Promise<VetPayout[]> {
  const res = await client.query(
    `${PAYOUT_SELECT}
      WHERE po.tenant_id = $1 AND po.vet_id = $2::uuid
      ORDER BY po.created_at DESC`,
    [MASTER_TENANT(), vet.id],
  )
  return res.rows.map(shapePayout)
}

// ----------------------------------------------------------------------------
// §17.2 — commission & fee structure (the recorded-facts read).
// ----------------------------------------------------------------------------

export interface CommissionStructure {
  source: "veterinarians.payout_rate_multiplier + consultation_payments"
  perVet: Array<{
    vetId: string
    vetName: string | null
    credentialStatus: string
    vetStatus: string
    payoutRateMultiplier: number
    chargesRecorded: number
    chargesSucceeded: number
    grossCents: number
    vetPayoutCents: number
    platformFeeCents: number
  }>
  rateDistribution: Array<{ payoutRateMultiplier: number; vets: number }>
  note: string
}

export async function getCommissionStructure(
  client: pg.Client,
  tenantId: string,
): Promise<CommissionStructure> {
  const perVet = await client.query(
    `SELECT v.id, v.display_name, v.credential_status, v.status,
            v.payout_rate_multiplier,
            count(p.id)::int AS charges,
            count(p.id) FILTER (WHERE p.status = 'succeeded')::int AS succeeded,
            COALESCE(sum(p.amount_cents) FILTER (WHERE p.status = 'succeeded'),0)::bigint AS gross,
            COALESCE(sum(p.vet_payout_cents) FILTER (WHERE p.status = 'succeeded'),0)::bigint AS payout,
            COALESCE(sum(p.platform_fee_cents) FILTER (WHERE p.status = 'succeeded'),0)::bigint AS fee
       FROM clinical.veterinarians v
       LEFT JOIN clinical.consultation_sessions s
         ON s.vet_id = v.id AND s.tenant_id = v.tenant_id
       LEFT JOIN clinical.consultation_payments p
         ON p.session_id = s.id AND p.tenant_id = v.tenant_id
      WHERE v.tenant_id = $1
      GROUP BY v.id, v.display_name, v.credential_status, v.status,
               v.payout_rate_multiplier
      ORDER BY v.display_name ASC NULLS LAST, v.id ASC`,
    [tenantId],
  )
  const dist = await client.query(
    `SELECT payout_rate_multiplier AS rate, count(*)::int AS n
       FROM clinical.veterinarians
      WHERE tenant_id = $1
      GROUP BY payout_rate_multiplier ORDER BY rate ASC`,
    [tenantId],
  )
  return {
    source: "veterinarians.payout_rate_multiplier + consultation_payments",
    perVet: perVet.rows.map((r: any) => ({
      vetId: r.id,
      vetName: r.display_name ?? null,
      credentialStatus: r.credential_status,
      vetStatus: r.status,
      payoutRateMultiplier: Number(r.payout_rate_multiplier),
      chargesRecorded: Number(r.charges),
      chargesSucceeded: Number(r.succeeded),
      grossCents: Number(r.gross),
      vetPayoutCents: Number(r.payout),
      platformFeeCents: Number(r.fee),
    })),
    rateDistribution: dist.rows.map((r: any) => ({
      payoutRateMultiplier: Number(r.rate),
      vets: Number(r.n),
    })),
    note: "Recorded facts only: the rate on each vet's roster record (set by credentialing) and the splits on the charges recorded under it. The tree names no rate-setting act in §17.2, so this face sets nothing.",
  }
}

// ----------------------------------------------------------------------------
// §17.4 — the vet tax-document register + 1099 reporting reads.
// ----------------------------------------------------------------------------

export const VET_TAX_DOC_TYPES = ["W-9", "1099-NEC"] as const
export const VET_TAX_DOC_STATUSES = [
  "pending",
  "received",
  "verified",
  "issued",
  "rejected",
] as const

export interface VetTaxDocument {
  id: string
  vetId: string
  docType: string
  taxYear: number | null
  documentUrl: string | null
  status: string
  createdAt: string
}

function shapeTaxDoc(r: any): VetTaxDocument {
  return {
    id: r.id,
    vetId: r.vet_id,
    docType: r.doc_type,
    taxYear: r.tax_year != null ? Number(r.tax_year) : null,
    documentUrl: r.document_url ?? null,
    status: r.status,
    createdAt: r.created_at,
  }
}

export type RecordTaxDocResult =
  | { ok: true; doc: VetTaxDocument }
  | {
      ok: false
      error: "vet_not_found" | "bad_doc_type" | "bad_status" | "issued_needs_url"
    }

export async function recordVetTaxDocument(
  client: pg.Client,
  tenantId: string,
  actorAuthUserId: string | null,
  req: Request,
  input: {
    vetId: string
    docType: string
    taxYear?: number | null
    documentUrl?: string | null
    status?: string | null
  },
): Promise<RecordTaxDocResult> {
  if (!(VET_TAX_DOC_TYPES as readonly string[]).includes(input.docType)) {
    return { ok: false, error: "bad_doc_type" }
  }
  const status = (input.status || "pending").trim()
  if (!(VET_TAX_DOC_STATUSES as readonly string[]).includes(status)) {
    return { ok: false, error: "bad_status" }
  }
  const documentUrl = input.documentUrl?.trim() || null
  if (status === "issued" && !documentUrl) {
    return { ok: false, error: "issued_needs_url" }
  }
  const vet = await client.query(
    `SELECT id FROM clinical.veterinarians WHERE tenant_id = $1 AND id = $2::uuid`,
    [tenantId, input.vetId],
  )
  if (!vet.rows[0]) return { ok: false, error: "vet_not_found" }
  const ins = await client.query(
    `INSERT INTO clinical.telemed_vet_tax_documents
       (tenant_id, vet_id, doc_type, tax_year, document_url, status)
     VALUES ($1, $2::uuid, $3, $4, $5, $6)
     RETURNING id, vet_id, doc_type, tax_year, document_url, status, created_at`,
    [tenantId, input.vetId, input.docType, input.taxYear ?? null, documentUrl, status],
  )
  const doc = shapeTaxDoc(ins.rows[0])
  await writeTelemedAudit(client, {
    tenantId,
    actorId: actorAuthUserId,
    actorType: "admin",
    action: "vet_tax_document.recorded",
    reason: `vet tax document recorded — ${doc.docType}${doc.taxYear ? ` (${doc.taxYear})` : ""} for vet ${input.vetId}, status ${doc.status}`,
    details: {
      documentId: doc.id,
      vetId: input.vetId,
      docType: doc.docType,
      taxYear: doc.taxYear,
      status: doc.status,
      documentUrl: doc.documentUrl,
    },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  return { ok: true, doc }
}

export type UpdateTaxDocResult =
  | { ok: true; doc: VetTaxDocument }
  | {
      ok: false
      error: "not_found" | "bad_status" | "issued_needs_url"
    }

export async function updateVetTaxDocument(
  client: pg.Client,
  tenantId: string,
  actorAuthUserId: string | null,
  req: Request,
  docId: string,
  input: { status: string; documentUrl?: string | null },
): Promise<UpdateTaxDocResult> {
  const status = (input.status || "").trim()
  if (!(VET_TAX_DOC_STATUSES as readonly string[]).includes(status)) {
    return { ok: false, error: "bad_status" }
  }
  const cur = await client.query(
    `SELECT id, vet_id, doc_type, tax_year, document_url, status, created_at
       FROM clinical.telemed_vet_tax_documents
      WHERE tenant_id = $1 AND id = $2::uuid`,
    [tenantId, docId],
  )
  if (!cur.rows[0]) return { ok: false, error: "not_found" }
  const documentUrl =
    input.documentUrl !== undefined
      ? input.documentUrl?.trim() || null
      : cur.rows[0].document_url
  if (status === "issued" && !documentUrl) {
    return { ok: false, error: "issued_needs_url" }
  }
  const upd = await client.query(
    `UPDATE clinical.telemed_vet_tax_documents
        SET status = $3, document_url = $4
      WHERE tenant_id = $1 AND id = $2::uuid
      RETURNING id, vet_id, doc_type, tax_year, document_url, status, created_at`,
    [tenantId, docId, status, documentUrl],
  )
  const doc = shapeTaxDoc(upd.rows[0])
  await writeTelemedAudit(client, {
    tenantId,
    actorId: actorAuthUserId,
    actorType: "admin",
    action: "vet_tax_document.updated",
    reason: `vet tax document ${doc.docType} moved ${cur.rows[0].status} → ${doc.status} for vet ${doc.vetId}`,
    details: {
      documentId: doc.id,
      vetId: doc.vetId,
      docType: doc.docType,
      taxYear: doc.taxYear,
      fromStatus: cur.rows[0].status,
      status: doc.status,
      documentUrl: doc.documentUrl,
    },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  return { ok: true, doc }
}

export async function listVetTaxDocuments(
  client: pg.Client,
  tenantId: string,
  vetId: string,
): Promise<VetTaxDocument[]> {
  const res = await client.query(
    `SELECT id, vet_id, doc_type, tax_year, document_url, status, created_at
       FROM clinical.telemed_vet_tax_documents
      WHERE tenant_id = $1 AND vet_id = $2::uuid
      ORDER BY created_at DESC`,
    [tenantId, vetId],
  )
  return res.rows.map(shapeTaxDoc)
}

export interface VetTaxYearTotals {
  vetId: string
  taxYear: number
  /** Amounts actually paid out in the year (released payouts). */
  paidOutCents: number
  payoutsReleased: number
  /** Of the above, amounts later reversed — reported, never netted silently. */
  reversedCents: number
  /** Recorded but NOT paid: still inside the window or frozen. */
  outstandingCents: number
}

/**
 * The 1099 reporting read: what the platform paid each vet in a tax
 * year, from the payout records' own release stamps. `year` omitted
 * → every recorded year.
 */
export async function getVetTaxYearTotals(
  client: pg.Client,
  tenantId: string,
  opts: { vetId?: string; year?: number } = {},
): Promise<VetTaxYearTotals[]> {
  const params: unknown[] = [tenantId]
  let vetClause = ""
  if (opts.vetId) {
    params.push(opts.vetId)
    vetClause = ` AND po.vet_id = $${params.length}::uuid`
  }
  const paid = await client.query(
    `SELECT po.vet_id,
            EXTRACT(YEAR FROM po.released_at)::int AS yr,
            COALESCE(sum(po.amount_cents),0)::bigint AS paid,
            count(*)::int AS n,
            COALESCE(sum(po.amount_cents) FILTER (WHERE po.status = 'reversed'),0)::bigint AS reversed
       FROM clinical.telemed_vet_payouts po
      WHERE po.tenant_id = $1 AND po.released_at IS NOT NULL${vetClause}
      GROUP BY po.vet_id, yr ORDER BY yr DESC`,
    params,
  )
  const outstanding = await client.query(
    `SELECT po.vet_id,
            EXTRACT(YEAR FROM po.scheduled_release_at)::int AS yr,
            COALESCE(sum(po.amount_cents),0)::bigint AS total
       FROM clinical.telemed_vet_payouts po
      WHERE po.tenant_id = $1 AND po.status IN ('scheduled', 'frozen')${vetClause}
      GROUP BY po.vet_id, yr ORDER BY yr DESC`,
    params,
  )
  const byKey = new Map<string, VetTaxYearTotals>()
  for (const r of paid.rows) {
    if (opts.year != null && Number(r.yr) !== opts.year) continue
    byKey.set(`${r.vet_id}:${r.yr}`, {
      vetId: r.vet_id,
      taxYear: Number(r.yr),
      paidOutCents: Number(r.paid),
      payoutsReleased: Number(r.n),
      reversedCents: Number(r.reversed),
      outstandingCents: 0,
    })
  }
  for (const r of outstanding.rows) {
    if (opts.year != null && Number(r.yr) !== opts.year) continue
    const key = `${r.vet_id}:${r.yr}`
    const row = byKey.get(key) || {
      vetId: r.vet_id,
      taxYear: Number(r.yr),
      paidOutCents: 0,
      payoutsReleased: 0,
      reversedCents: 0,
      outstandingCents: 0,
    }
    row.outstandingCents = Number(r.total)
    byKey.set(key, row)
  }
  return [...byKey.values()].sort(
    (a, b) => b.taxYear - a.taxYear || a.vetId.localeCompare(b.vetId),
  )
}

// ----------------------------------------------------------------------------
// §14.6 — the vet's earnings dashboard (computed on read, three blocks,
// each naming its source; no stored counters anywhere).
// ----------------------------------------------------------------------------

export interface VetEarnings {
  vetId: string
  sessions: {
    source: "consultation_sessions (recorded fee + split columns)"
    consults: number
    grossCents: number
    vetPayoutCents: number
    platformFeeCents: number
  }
  charges: {
    source: "consultation_payments"
    byStatus: Array<{ status: string; count: number; vetPayoutCents: number }>
    pendingCents: number
    earnedCents: number
    refundedCents: number
  }
  payouts: {
    source: "telemed_vet_payouts"
    byStatus: Array<{ status: string; count: number; amountCents: number }>
    awaitingReleaseCents: number
    frozenCents: number
    paidOutCents: number
    nextReleaseAt: string | null
  }
  monthly: Array<{ month: string; earnedCents: number; paidOutCents: number }>
}

export async function getVetEarnings(
  client: pg.Client,
  vet: TelemedVetActor,
): Promise<VetEarnings> {
  const tenantId = MASTER_TENANT()
  const sess = await client.query(
    `SELECT count(*)::int AS n,
            COALESCE(sum(gross_consult_fee_cents),0)::bigint AS gross,
            COALESCE(sum(vet_payout_cents),0)::bigint AS payout,
            COALESCE(sum(platform_fee_cents),0)::bigint AS fee
       FROM clinical.consultation_sessions
      WHERE tenant_id = $1 AND vet_id = $2::uuid`,
    [tenantId, vet.id],
  )
  const charges = await client.query(
    `SELECT p.status, count(*)::int AS n,
            COALESCE(sum(p.vet_payout_cents),0)::bigint AS payout
       FROM clinical.consultation_payments p
       JOIN clinical.consultation_sessions s
         ON s.id = p.session_id AND s.tenant_id = p.tenant_id
      WHERE p.tenant_id = $1 AND s.vet_id = $2::uuid
      GROUP BY p.status ORDER BY p.status ASC`,
    [tenantId, vet.id],
  )
  const payouts = await client.query(
    `SELECT status, count(*)::int AS n,
            COALESCE(sum(amount_cents),0)::bigint AS amount
       FROM clinical.telemed_vet_payouts
      WHERE tenant_id = $1 AND vet_id = $2::uuid
      GROUP BY status ORDER BY status ASC`,
    [tenantId, vet.id],
  )
  const next = await client.query(
    `SELECT min(scheduled_release_at) AS next_at
       FROM clinical.telemed_vet_payouts
      WHERE tenant_id = $1 AND vet_id = $2::uuid AND status = 'scheduled'`,
    [tenantId, vet.id],
  )
  const monthlyEarned = await client.query(
    `SELECT to_char(date_trunc('month', p.paid_at), 'YYYY-MM') AS month,
            COALESCE(sum(p.vet_payout_cents),0)::bigint AS earned
       FROM clinical.consultation_payments p
       JOIN clinical.consultation_sessions s
         ON s.id = p.session_id AND s.tenant_id = p.tenant_id
      WHERE p.tenant_id = $1 AND s.vet_id = $2::uuid
        AND p.status IN ('succeeded', 'refunded') AND p.paid_at IS NOT NULL
      GROUP BY month ORDER BY month ASC`,
    [tenantId, vet.id],
  )
  const monthlyPaid = await client.query(
    `SELECT to_char(date_trunc('month', released_at), 'YYYY-MM') AS month,
            COALESCE(sum(amount_cents),0)::bigint AS paid
       FROM clinical.telemed_vet_payouts
      WHERE tenant_id = $1 AND vet_id = $2::uuid AND released_at IS NOT NULL
      GROUP BY month ORDER BY month ASC`,
    [tenantId, vet.id],
  )
  const chargeRows = charges.rows.map((r: any) => ({
    status: r.status,
    count: Number(r.n),
    vetPayoutCents: Number(r.payout),
  }))
  const sumBy = (rows: typeof chargeRows, status: string) =>
    rows.filter((r) => r.status === status).reduce((a, r) => a + r.vetPayoutCents, 0)
  const payoutRows = payouts.rows.map((r: any) => ({
    status: r.status,
    count: Number(r.n),
    amountCents: Number(r.amount),
  }))
  const pSumBy = (status: string) =>
    payoutRows.filter((r) => r.status === status).reduce((a, r) => a + r.amountCents, 0)
  const months = new Map<string, { month: string; earnedCents: number; paidOutCents: number }>()
  for (const r of monthlyEarned.rows) {
    months.set(r.month, { month: r.month, earnedCents: Number(r.earned), paidOutCents: 0 })
  }
  for (const r of monthlyPaid.rows) {
    const row = months.get(r.month) || { month: r.month, earnedCents: 0, paidOutCents: 0 }
    row.paidOutCents = Number(r.paid)
    months.set(r.month, row)
  }
  const s = sess.rows[0]
  return {
    vetId: vet.id,
    sessions: {
      source: "consultation_sessions (recorded fee + split columns)",
      consults: Number(s?.n ?? 0),
      grossCents: Number(s?.gross ?? 0),
      vetPayoutCents: Number(s?.payout ?? 0),
      platformFeeCents: Number(s?.fee ?? 0),
    },
    charges: {
      source: "consultation_payments",
      byStatus: chargeRows,
      pendingCents: sumBy(chargeRows, "pending"),
      earnedCents: sumBy(chargeRows, "succeeded"),
      refundedCents: sumBy(chargeRows, "refunded"),
    },
    payouts: {
      source: "telemed_vet_payouts",
      byStatus: payoutRows,
      awaitingReleaseCents: pSumBy("scheduled"),
      frozenCents: pSumBy("frozen"),
      paidOutCents: pSumBy("released"),
      nextReleaseAt: next.rows[0]?.next_at ?? null,
    },
    monthly: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
  }
}

// ----------------------------------------------------------------------------
// Admin oversight (§17 — counts of designed stores only, every number
// naming its source; the §20.7/§21 idiom).
// ----------------------------------------------------------------------------

export interface AdminPayoutsOverview {
  source: "telemed_vet_payouts + consultation_payments"
  totals: {
    records: number
    byStatus: Array<{ status: string; count: number; amountCents: number }>
  }
  dueForRelease: number
  unscheduledCharges: number
  recent: Array<{
    payout: VetPayout
    vetName: string | null
    sessionId: string
  }>
}

export async function getAdminPayoutsOverview(
  client: pg.Client,
  tenantId: string,
): Promise<AdminPayoutsOverview> {
  const byStatus = await client.query(
    `SELECT status, count(*)::int AS n,
            COALESCE(sum(amount_cents),0)::bigint AS amount
       FROM clinical.telemed_vet_payouts
      WHERE tenant_id = $1
      GROUP BY status ORDER BY n DESC, status ASC`,
    [tenantId],
  )
  const due = await client.query(
    `SELECT count(*)::int AS n FROM clinical.telemed_vet_payouts
      WHERE tenant_id = $1 AND status = 'scheduled'
        AND scheduled_release_at <= now()`,
    [tenantId],
  )
  const unscheduled = await client.query(
    `SELECT count(*)::int AS n
       FROM clinical.consultation_payments p
       LEFT JOIN clinical.telemed_vet_payouts po
         ON po.payment_id = p.id AND po.tenant_id = p.tenant_id
      WHERE p.tenant_id = $1 AND p.status = 'succeeded' AND po.id IS NULL`,
    [tenantId],
  )
  const recent = await client.query(
    `${PAYOUT_SELECT}
      WHERE po.tenant_id = $1
      ORDER BY po.created_at DESC
      LIMIT 50`,
    [tenantId],
  )
  const vetIds = [...new Set(recent.rows.map((r: any) => r.vet_id))]
  const vetNames = new Map<string, string | null>()
  if (vetIds.length > 0) {
    const vets = await client.query(
      `SELECT id, display_name FROM clinical.veterinarians
        WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, vetIds],
    )
    for (const v of vets.rows) vetNames.set(v.id, v.display_name ?? null)
  }
  const rows = byStatus.rows.map((r: any) => ({
    status: r.status,
    count: Number(r.n),
    amountCents: Number(r.amount),
  }))
  return {
    source: "telemed_vet_payouts + consultation_payments",
    totals: {
      records: rows.reduce((a, c) => a + c.count, 0),
      byStatus: rows,
    },
    dueForRelease: Number(due.rows[0]?.n ?? 0),
    unscheduledCharges: Number(unscheduled.rows[0]?.n ?? 0),
    recent: recent.rows.map((r: any) => {
      const payout = shapePayout(r)
      return {
        payout,
        vetName: vetNames.get(payout.vetId) ?? null,
        sessionId: r.session_id,
      }
    }),
  }
}

export interface AdminTaxOverview {
  source: "telemed_vet_tax_documents + telemed_vet_payouts"
  documents: Array<VetTaxDocument & { vetName: string | null }>
  yearTotals: VetTaxYearTotals[]
}

export async function getAdminTaxOverview(
  client: pg.Client,
  tenantId: string,
  opts: { vetId?: string; year?: number } = {},
): Promise<AdminTaxOverview> {
  const params: unknown[] = [tenantId]
  let clause = ""
  if (opts.vetId) {
    params.push(opts.vetId)
    clause = ` AND d.vet_id = $${params.length}::uuid`
  }
  const docs = await client.query(
    `SELECT d.id, d.vet_id, d.doc_type, d.tax_year, d.document_url,
            d.status, d.created_at, v.display_name AS vet_name
       FROM clinical.telemed_vet_tax_documents d
       LEFT JOIN clinical.veterinarians v
         ON v.id = d.vet_id AND v.tenant_id = d.tenant_id
      WHERE d.tenant_id = $1${clause}
      ORDER BY d.created_at DESC
      LIMIT 200`,
    params,
  )
  const yearTotals = await getVetTaxYearTotals(client, tenantId, opts)
  return {
    source: "telemed_vet_tax_documents + telemed_vet_payouts",
    documents: docs.rows.map((r: any) => ({
      ...shapeTaxDoc(r),
      vetName: r.vet_name ?? null,
    })),
    yearTotals,
  }
}
