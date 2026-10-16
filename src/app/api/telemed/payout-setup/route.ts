import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { rxSessionUser } from "@/lib/telemedicine/prescriptions"
import {
  resolveTelemedVet,
  getVetPayoutSetup,
} from "@/lib/telemedicine/billing"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import { resolveVetConnectState } from "@/lib/telemedicine/connect"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/telemed/payout-setup — Telemedicine §1.8 "Payout account
// setup" (tree: "1.8 Payout account setup ★ ⚡ M3 P1").
//
// The vet's payout state in two recorded views:
//   payoutSetup — §1.8's recorded state on the roster record
//     (veterinarians): the connected account id once onboarding has
//     recorded one, the onboarding-complete flag, the recorded payout
//     rate, and the payout delay reported as recorded = false (no vet
//     delay is recorded until onboarding sets the account's schedule —
//     the 3/5/7 policy is seller-tier-shaped and is not borrowed).
//   connect — the Connect account state (telemedicine/connect.ts):
//     Stripe's own flags (charges / payouts enabled, onboarding
//     complete, disabled reason) as last synced onto the recorded
//     seats. This GET makes NO live Stripe call; POST
//     /api/telemed/payout-setup/sync refreshes from Stripe, and
//     POST /api/telemed/payout-setup/connect starts or resumes
//     hosted onboarding (owner ruling 2026-10-16: Connect Express,
//     the same rail as sellers). Bank details never touch this app.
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
      const connect = await resolveVetConnectState(
        client,
        MASTER_TENANT(),
        vet.id,
      )
      return { setup, connect }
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
    return NextResponse.json({
      ok: true,
      payoutSetup: out.setup,
      connect: out.connect,
    })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: "db_unavailable", message: err instanceof Error ? err.message : "db" },
      { status: 503 },
    )
  }
}
