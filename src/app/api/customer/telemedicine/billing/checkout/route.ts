import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { getStripe } from "@/lib/stripe"
import { telemedSession } from "@/lib/telemedicine/session"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import { startConsultCheckout } from "@/lib/telemedicine/charge-execution"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/customer/telemedicine/billing/checkout — Telemedicine §8.1
// / BL-2: the owner pays for their consult. The LIVE destination
// charge: charge-execution.ts records the consult's charge (the split
// from recorded facts; the gross is the admin-set fee the booking
// stamped) and opens Stripe Checkout against the vet's Connect
// account — the platform is Merchant of Record, its fee is the
// application fee, the net transfers to the vet. The charge settles
// when Stripe reports the completed checkout to the webhook, which
// applies the succeeded outcome through the same transition machine
// as the admin desk's recorded acts.
//
// Ownership is enforced HERE: the consult must be the caller's own
// (consultation_sessions.client_id = the caller's CRM identity)
// before any charge is recorded or opened.
// ============================================================================

export async function POST(req: Request) {
  const session = await telemedSession()
  if (!session.user) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
  }
  const identity = session.identity
  if (!identity?.crmCustomerId) {
    return NextResponse.json(
      { ok: false, error: "no_customer_identity", message: "Your sign-in is not linked to a customer record." },
      { status: 403 },
    )
  }
  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: "bad_json" }, { status: 400 })
  }
  const sessionId = String(body?.sessionId || "").trim()
  if (!sessionId) {
    return NextResponse.json(
      { ok: false, error: "missing_session", message: "sessionId is required." },
      { status: 400 },
    )
  }
  const origin = new URL(req.url).origin
  const billingUrl = `${origin}/customer/health/telemedicine/billing`
  try {
    const owned = await withPg(async (client) => {
      const res = await client.query(
        `SELECT id FROM clinical.consultation_sessions
          WHERE tenant_id = $1 AND id = $2::uuid AND client_id = $3::uuid
          LIMIT 1`,
        [MASTER_TENANT(), sessionId, identity.crmCustomerId],
      )
      return res.rows.length > 0
    }).catch(() => null)
    if (owned === null) {
      return NextResponse.json({ ok: false, error: "db_unavailable" }, { status: 503 })
    }
    if (!owned) {
      return NextResponse.json(
        { ok: false, error: "session_not_found", message: "No consult of yours matches that id." },
        { status: 404 },
      )
    }
    const result = await withPg((client) =>
      startConsultCheckout(client, getStripe(), {
        tenantId: MASTER_TENANT(),
        sessionId,
        ownerAuthUserId: session.user?.authUserId ?? null,
        ownerEmail: identity.email ?? null,
        successUrl: `${billingUrl}?paid=1&session=${encodeURIComponent(sessionId)}`,
        cancelUrl: `${billingUrl}?cancelled=1&session=${encodeURIComponent(sessionId)}`,
        req,
      }),
    ).catch(() => null)
    if (!result) {
      return NextResponse.json({ ok: false, error: "db_unavailable" }, { status: 503 })
    }
    if (!result.ok) {
      const statusByError: Record<string, number> = {
        stripe_unconfigured: 503,
        stripe_error: 502,
        session_not_found: 404,
        bad_state: 409,
        already_paid: 409,
        zero_fee: 409,
        vet_unassigned: 409,
        split_mismatch: 409,
        rate_out_of_range: 409,
        vet_not_connected: 409,
        vet_charges_disabled: 409,
      }
      const messages: Record<string, string> = {
        zero_fee: "This consult carries no fee — there is nothing to pay.",
        vet_unassigned:
          "Your consult is still awaiting a vet match — payment opens once your vet is matched.",
        already_paid: "This consult has already been paid.",
        vet_not_connected:
          "Your vet has not finished payout account setup, so this consult cannot be charged yet. We'll let you know when it opens.",
        vet_charges_disabled:
          "Your vet's payment account is not ready to accept charges yet. We'll let you know when it opens.",
        split_mismatch:
          "This consult's recorded amounts are inconsistent — the care team has been notified; nothing was charged.",
        rate_out_of_range:
          "This consult's recorded amounts are inconsistent — the care team has been notified; nothing was charged.",
      }
      return NextResponse.json(
        {
          ok: false,
          error: result.error,
          message: result.message || messages[result.error] || result.error,
        },
        { status: statusByError[result.error] || 409 },
      )
    }
    return NextResponse.json({
      ok: true,
      url: result.url,
      checkoutSessionId: result.checkoutSessionId,
      charge: result.charge,
    })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: "db_unavailable", message: err instanceof Error ? err.message : "db" },
      { status: 503 },
    )
  }
}
