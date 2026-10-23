import { NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"
import { getActorIdFromRequest } from "@/lib/quick-actions/audit"
import { getStripe } from "@/lib/stripe"
import {
  recordSessionCharge,
  transitionSessionCharge,
  getAdminPaymentsOverview,
  type ChargeTransitionAction,
} from "@/lib/telemedicine/billing"
import { executeConsultRefund } from "@/lib/telemedicine/charge-execution"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET / POST /api/admin/telemed/payments — Telemedicine §8 BILLING
// admin oversight + the charge record's platform acts. Gate:
// telemed module (read for the overview, write for the acts).
//
// GET: the oversight read over consultation_payments (the decided-
// split record): totals by recorded status with amounts from the
// recorded splits, and the recent charge records naming their vet,
// client, and session state. Counts of the designed store ONLY, its
// source named on the shape (the §20.7/§21 idiom); no composite
// monetization score is invented. The model is named on the shape:
// agency destination charges with the platform as Merchant of Record
// (Sunny's 2026-10-14 ruling).
//
// POST: the platform's recorded acts on a charge —
//   action "record"  {sessionId}                → the consult's charge
//     record (consultation_payments' first writer; the split derives
//     from RECORDED facts — billing.ts's header: the session's own
//     recorded split, else the vet's recorded payout rate)
//   action "succeed" {paymentId, stripePaymentIntentId?,
//     stripeTransferId?} / "fail" {paymentId} / "refund" {paymentId}
//     → record the processor-reported state; the refund row's audit
//     carries the refunds.create call descriptor production will
//     execute.
//
// The record/transition acts above make NO live Stripe call — they
// record the state the processor reports. ONE act here executes:
//   action "execute_refund" {paymentId} → BL-2/§17.5: run the
//     recorded refunds.create call against Stripe for real
//     (charge-execution.ts, under the shared money-out mode gate —
//     test mode, or live only production-side), then record the
//     refunded state through the same transition machine. GL
//     treatment of telemed charges is untouched — no journal entries
//     are posted by these acts.
// ============================================================================

export async function GET(req: Request) {
  const denied = await requireModuleApi("telemed", "read")
  if (denied) return denied
  try {
    const tenantId = resolveTenantId(req)
    const payments = await withPg((client) =>
      getAdminPaymentsOverview(client, tenantId),
    ).catch(() => null)
    if (!payments) {
      return NextResponse.json(
        { ok: false, error: "db_unavailable" },
        { status: 503 },
      )
    }
    return NextResponse.json({ ok: true, payments })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: "db_unavailable", message: err instanceof Error ? err.message : "db" },
      { status: 503 },
    )
  }
}

const TRANSITION_ACTIONS: ChargeTransitionAction[] = ["succeed", "fail", "refund"]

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
  if (
    action !== "record" &&
    action !== "execute_refund" &&
    !TRANSITION_ACTIONS.includes(action as ChargeTransitionAction)
  ) {
    return NextResponse.json(
      { ok: false, error: "bad_action", message: "action must be record | succeed | fail | refund | execute_refund." },
      { status: 400 },
    )
  }
  const sessionId = String(body?.sessionId || "").trim()
  const paymentId = String(body?.paymentId || "").trim()
  if (action === "record" && !sessionId) {
    return NextResponse.json(
      { ok: false, error: "missing_session", message: "record needs the consult session id." },
      { status: 400 },
    )
  }
  if (action !== "record" && !paymentId) {
    return NextResponse.json(
      { ok: false, error: "missing_payment", message: "This act needs the charge record id." },
      { status: 400 },
    )
  }
  if (action === "execute_refund") {
    try {
      const tenantId = resolveTenantId(req)
      const executed = await withPg((client) =>
        executeConsultRefund(client, getStripe(), {
          tenantId,
          paymentId,
          actorAuthUserId,
          req,
        }),
      ).catch(() => null)
      if (!executed) {
        return NextResponse.json(
          { ok: false, error: "db_unavailable" },
          { status: 503 },
        )
      }
      if (!executed.ok) {
        const statusByError: Record<string, number> = {
          not_found: 404,
          execution_refused: 403,
          stripe_unconfigured: 503,
          bad_state: 409,
          no_stripe_charge: 409,
          stripe_error: 502,
        }
        return NextResponse.json(
          {
            ok: false,
            error: executed.error,
            message: executed.message || executed.error,
            status: executed.status,
          },
          { status: statusByError[executed.error] || 409 },
        )
      }
      return NextResponse.json({
        ok: true,
        executed: true,
        refundId: executed.refundId,
        charge: executed.charge,
      })
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: "db_unavailable", message: err instanceof Error ? err.message : "db" },
        { status: 503 },
      )
    }
  }
  const actorAuthUserId = await getActorIdFromRequest(req)
  try {
    const tenantId = resolveTenantId(req)
    if (action === "record") {
      const result = await withPg((client) =>
        recordSessionCharge(client, tenantId, actorAuthUserId, req, sessionId),
      ).catch(() => null)
      if (!result) {
        return NextResponse.json(
          { ok: false, error: "db_unavailable" },
          { status: 503 },
        )
      }
      if (!result.ok) {
        if (result.error === "session_not_found") {
          return NextResponse.json(
            { ok: false, error: "session_not_found", message: "No consult session matches that id." },
            { status: 404 },
          )
        }
        if (result.error === "already_recorded") {
          return NextResponse.json(
            {
              ok: false,
              error: "already_recorded",
              message: "This consult already carries its charge record — one payment record per consult.",
              charge: result.charge,
            },
            { status: 409 },
          )
        }
        const messages: Record<string, string> = {
          bad_state: `A consult in state '${result.status}' cannot carry a charge record.`,
          zero_fee: "This consult's recorded fee is zero — there is no charge to record.",
          vet_unassigned:
            "This consult has no assigned vet — a charge record needs the vet whose connected account is the destination.",
          split_mismatch:
            "The session's recorded split does not sum to its recorded fee — the recorded facts are inconsistent; nothing was written.",
          rate_out_of_range:
            "The vet's recorded payout rate is outside [0, 1] — the recorded rate is refused, not corrected.",
        }
        return NextResponse.json(
          { ok: false, error: result.error, message: messages[result.error] || result.error },
          { status: 409 },
        )
      }
      return NextResponse.json({
        ok: true,
        charge: result.charge,
        splitSource: result.splitSource,
      })
    }
    const result = await withPg((client) =>
      transitionSessionCharge(
        client,
        tenantId,
        actorAuthUserId,
        req,
        paymentId,
        action as ChargeTransitionAction,
        {
          stripePaymentIntentId:
            typeof body?.stripePaymentIntentId === "string"
              ? body.stripePaymentIntentId
              : null,
          stripeTransferId:
            typeof body?.stripeTransferId === "string"
              ? body.stripeTransferId
              : null,
        },
      ),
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
          { ok: false, error: "payment_not_found", message: "No charge record matches that id." },
          { status: 404 },
        )
      }
      return NextResponse.json(
        {
          ok: false,
          error: "bad_state",
          message: `A charge in state '${result.status}' cannot take this act.`,
          status: result.status,
        },
        { status: 409 },
      )
    }
    return NextResponse.json({ ok: true, charge: result.charge })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: "db_unavailable", message: err instanceof Error ? err.message : "db" },
      { status: 503 },
    )
  }
}
