import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { getStripe } from "@/lib/stripe"
import { rxSessionUser } from "@/lib/telemedicine/prescriptions"
import { resolveTelemedVet } from "@/lib/telemedicine/billing"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import {
  requestIp,
  requestUserAgent,
} from "@/lib/telemedicine/audit"
import {
  startVetConnectOnboarding,
  VetConnectError,
} from "@/lib/telemedicine/connect"
import { isPayoutDelayDays } from "@/lib/telemedicine/connect-payloads"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/telemed/payout-setup/connect — §1.8's write face, added by
// the owner's 2026-10-16 ruling (telemed money = Stripe Connect
// Express, the same rail as sellers): the signed-in VET starts or
// resumes their Express onboarding. Body: { delayDays: 3 | 5 | 7 } —
// the payout window the account is born with, a recorded choice made
// at this act (the payload contract carries no default). Returns
// Stripe's hosted onboarding URL; bank details are entered on Stripe
// only and never touch this app. When Stripe is not configured the
// honest answer is 503 — never a fake success.
// ============================================================================

export async function POST(req: NextRequest) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
  }
  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_body" }, { status: 400 })
  }
  if (!isPayoutDelayDays(body?.delayDays)) {
    return NextResponse.json(
      {
        ok: false,
        error: "invalid_delay",
        message: "Choose a payout window of 3, 5, or 7 days.",
      },
      { status: 400 },
    )
  }
  const base = (
    req.nextUrl.origin ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    "https://www.aapawz.com"
  ).replace(/\/$/, "")
  const stripe = getStripe()
  try {
    const out = await withPg(async (client) => {
      const vet = await resolveTelemedVet(client, user.authUserId)
      if (!vet) return { notVet: true as const }
      const started = await startVetConnectOnboarding(client, stripe, {
        tenantId: MASTER_TENANT(),
        vetId: vet.id,
        delayDays: body.delayDays,
        refreshUrl: `${base}/telemed/profile?payout=refresh`,
        returnUrl: `${base}/telemed/profile?payout=return`,
        actorId: user.authUserId,
        ipAddress: requestIp(req),
        userAgent: requestUserAgent(req),
      })
      return { started }
    }).catch((e) => {
      if (e instanceof VetConnectError) throw e
      return null
    })
    if (!out) {
      return NextResponse.json(
        { ok: false, error: "db_unavailable" },
        { status: 503 },
      )
    }
    if ("notVet" in out) {
      return NextResponse.json(
        {
          ok: false,
          error: "not_a_vet",
          message: "Only veterinarians hold telemedicine payout setup.",
        },
        { status: 403 },
      )
    }
    return NextResponse.json({
      ok: true,
      url: out.started.url,
      stripeAccountId: out.started.stripeAccountId,
      accountCreated: out.started.created,
    })
  } catch (e) {
    if (e instanceof VetConnectError) {
      const status =
        e.code === "STRIPE_UNCONFIGURED"
          ? 503
          : e.code === "VET_NOT_FOUND"
            ? 404
            : e.code === "INVALID_DELAY"
              ? 400
              : 502
      return NextResponse.json(
        { ok: false, error: e.code.toLowerCase(), message: e.message },
        { status },
      )
    }
    return NextResponse.json(
      { ok: false, error: "db_unavailable" },
      { status: 503 },
    )
  }
}
