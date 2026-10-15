import { NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"
import { getActorIdFromRequest } from "@/lib/quick-actions/audit"
import {
  scheduleVetPayout,
  transitionVetPayout,
  getAdminPayoutsOverview,
  type PayoutAction,
} from "@/lib/telemedicine/payouts"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET / POST /api/admin/telemed/payouts — Telemedicine §17 PAYOUTS
// admin oversight + the payout record's platform acts. Gate: telemed
// module (read for the overview, write for the acts).
//
// GET: the oversight read over telemed_vet_payouts (created live
// 20261062 from the tree — payouts.ts's header): totals by recorded
// status, how many scheduled payouts are due for release, how many
// succeeded charges still carry NO payout record (the scheduling
// queue's work), and the recent payout records naming their vet and
// charge state. Sources named on the shape; no composite score.
//
// POST: the platform's recorded acts —
//   action "schedule" {paymentId, delayDays} → create the payout
//     record for a SUCCEEDED charge: amount = the charge's recorded
//     vet leg; release = the charge's recorded paid_at + the recorded
//     delay (3 | 5 | 7 — the ruling's vocabulary; no vet delay policy
//     exists in Sunny's text, so the delay is this act's recorded
//     input, never a borrowed seller policy)
//   action "freeze" {payoutId, reason} → a Case opens on the charge:
//     the payout freezes (its audit row carries the
//     transfers.createReversal descriptor production will execute)
//   action "unfreeze" {payoutId} → the Case resolved for the vet:
//     back to scheduled (the audit row carries the transfers.create
//     descriptor that sends the held net back)
//   action "release" {payoutId, stripePayoutId?} → record the
//     release the connected account's payout schedule produced when
//     the window lapsed (Scenario A — no platform call exists for a
//     never-frozen release). REFUSED from 'frozen'.
//   action "reverse" {payoutId, reason} → a chargeback / post-
//     release refund claws the net back (recorded; descriptor on the
//     audit row)
//   action "cancel" {payoutId, reason?} → the payout will not
//     release (a refunded charge cancels automatically in billing.ts;
//     this is the manual record)
//
// ⚠️ NO live Stripe call is made or attempted here and NO money
// moves: execution is production-side (live keys exist only in the
// production env). GL treatment of telemed money is untouched — no
// journal entries are posted by these acts.
// ============================================================================

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const PAYOUT_ACTIONS: PayoutAction[] = [
  "freeze",
  "unfreeze",
  "release",
  "reverse",
  "cancel",
]

export async function GET(req: Request) {
  const denied = await requireModuleApi("telemed", "read")
  if (denied) return denied
  try {
    const tenantId = resolveTenantId(req)
    const payouts = await withPg((client) =>
      getAdminPayoutsOverview(client, tenantId),
    ).catch(() => null)
    if (!payouts) {
      return NextResponse.json(
        { ok: false, error: "db_unavailable" },
        { status: 503 },
      )
    }
    return NextResponse.json({ ok: true, payouts })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: "db_unavailable", message: err instanceof Error ? err.message : "db" },
      { status: 503 },
    )
  }
}

export async function POST(req: Request) {
  const denied = await requireModuleApi("telemed", "write")
  if (denied) return denied
  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: "bad_json" }, { status: 400 })
  }
  const action = String(body?.action || "").trim()
  if (action !== "schedule" && !PAYOUT_ACTIONS.includes(action as PayoutAction)) {
    return NextResponse.json(
      { ok: false, error: "bad_action", message: "action must be schedule | freeze | unfreeze | release | reverse | cancel." },
      { status: 400 },
    )
  }
  const paymentId = String(body?.paymentId || "").trim()
  const payoutId = String(body?.payoutId || "").trim()
  if (action === "schedule" && !UUID_RE.test(paymentId)) {
    return NextResponse.json(
      { ok: false, error: "missing_payment", message: "schedule needs the charge record id (uuid)." },
      { status: 400 },
    )
  }
  if (action !== "schedule" && !UUID_RE.test(payoutId)) {
    return NextResponse.json(
      { ok: false, error: "missing_payout", message: "This act needs the payout record id (uuid)." },
      { status: 400 },
    )
  }
  const actorAuthUserId = await getActorIdFromRequest(req)
  try {
    const tenantId = resolveTenantId(req)
    if (action === "schedule") {
      const delayDays = Number(body?.delayDays)
      const result = await withPg((client) =>
        scheduleVetPayout(client, tenantId, actorAuthUserId, req, paymentId, delayDays),
      ).catch(() => null)
      if (!result) {
        return NextResponse.json(
          { ok: false, error: "db_unavailable" },
          { status: 503 },
        )
      }
      if (!result.ok) {
        if (result.error === "charge_not_found") {
          return NextResponse.json(
            { ok: false, error: "charge_not_found", message: "No charge record matches that id." },
            { status: 404 },
          )
        }
        if (result.error === "bad_delay") {
          return NextResponse.json(
            { ok: false, error: "bad_delay", message: "delayDays must be one of 3, 5, 7 — the ruling's payout-delay vocabulary." },
            { status: 400 },
          )
        }
        if (result.error === "already_scheduled") {
          return NextResponse.json(
            { ok: false, error: "already_scheduled", message: "This charge already carries its payout record — one payout per charge.", payout: result.payout },
            { status: 409 },
          )
        }
        return NextResponse.json(
          {
            ok: false,
            error: result.error,
            message:
              result.error === "charge_not_succeeded"
                ? `A charge in state '${result.status}' has no payout to schedule — only a succeeded charge pays out.`
                : "The charge carries no recorded paid_at — a payout window cannot be computed from an unstamped charge.",
          },
          { status: 409 },
        )
      }
      return NextResponse.json({ ok: true, payout: result.payout })
    }
    const result = await withPg((client) =>
      transitionVetPayout(client, tenantId, actorAuthUserId, req, payoutId, action as PayoutAction, {
        reason: typeof body?.reason === "string" ? body.reason : null,
        stripePayoutId:
          typeof body?.stripePayoutId === "string" ? body.stripePayoutId : null,
      }),
    ).catch(() => null)
    if (!result) {
      return NextResponse.json(
        { ok: false, error: "db_unavailable" },
        { status: 503 },
      )
    }
    if (!result.ok) {
      if (result.error === "not_found") {
        return NextResponse.json(
          { ok: false, error: "payout_not_found", message: "No payout record matches that id." },
          { status: 404 },
        )
      }
      if (result.error === "reason_required") {
        return NextResponse.json(
          { ok: false, error: "reason_required", message: `${action} needs a reason — it is recorded on the payout's audit row.` },
          { status: 400 },
        )
      }
      return NextResponse.json(
        {
          ok: false,
          error: "bad_state",
          message:
            action === "release" && result.status === "frozen"
              ? "This payout is FROZEN under an open Case — it cannot release until the Case resolves (unfreeze)."
              : `A payout in state '${result.status}' cannot take this act.`,
          status: result.status,
        },
        { status: 409 },
      )
    }
    return NextResponse.json({ ok: true, payout: result.payout })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: "db_unavailable", message: err instanceof Error ? err.message : "db" },
      { status: 503 },
    )
  }
}
