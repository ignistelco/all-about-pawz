import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { rxSessionUser } from "@/lib/telemedicine/prescriptions"
import {
  resolveTelemedVet,
  getVetPayoutSetup,
} from "@/lib/telemedicine/billing"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/telemed/payout-setup — Telemedicine §1.8 "Payout account
// setup" (tree: "1.8 Payout account setup ★ ⚡ M3 P1").
//
// The vet's payout state EXACTLY as recorded on their roster record
// (veterinarians): the Express connected account id once onboarding
// has recorded one, the onboarding-complete flag, and their recorded
// payout rate. Setup RECORDS only — the connected account is created
// in production (the payload contract is connect-payloads.ts's
// buildVetAccountCreatePayload); bank details never touch this app.
//
// The payout DELAY is reported as recorded = false: no vet delay is
// recorded anywhere (the 3/5/7 policy is seller-tier-shaped and is
// not borrowed for vets — billing.ts's header). NO live Stripe call
// is made or attempted here. Vet-session only; there is no write
// face: the Stripe fields and the rate are credentialing / execution
// facts, not vet-editable (§14's line).
// ============================================================================

export async function GET() {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
  }
  try {
    const out = await withPg(async (client) => {
      const vet = await resolveTelemedVet(client, user.authUserId)
      if (!vet) return { notVet: true as const }
      const setup = await getVetPayoutSetup(client, vet)
      return { setup }
    }).catch(() => null)
    if (!out) {
      return NextResponse.json(
        { ok: false, error: "db_unavailable" },
        { status: 503 },
      )
    }
    if ("notVet" in out) {
      return NextResponse.json(
        { ok: false, error: "not_a_vet", message: "Only veterinarians hold telemedicine payout setup." },
        { status: 403 },
      )
    }
    if (!out.setup) {
      return NextResponse.json(
        { ok: false, error: "setup_not_found" },
        { status: 404 },
      )
    }
    return NextResponse.json({ ok: true, payoutSetup: out.setup })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: "db_unavailable", message: err instanceof Error ? err.message : "db" },
      { status: 503 },
    )
  }
}
