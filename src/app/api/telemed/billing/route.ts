import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { rxSessionUser } from "@/lib/telemedicine/prescriptions"
import {
  resolveTelemedVet,
  listVetSessionCharges,
  getVetFeeSchedule,
} from "@/lib/telemedicine/billing"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/telemed/billing — Telemedicine §8 BILLING, the vet's faces
// (tree section 8: "8.1 Sessions ⚡ M3,M11 · 8.4 Fee schedule
// (role-aware: vet fees / pharmacy margins) ✎ ⚡ M3,M11").
//
// Reads the vet's own consult charge records (consultation_payments —
// written by the platform's recorded-charge acts under the decided
// Connect agency model; see billing.ts's header) and the vet's §8.4
// fee schedule as RECORDED facts: their recorded payout rate
// (veterinarians.payout_rate_multiplier) and the gross fees recorded
// on their sessions. Role-aware per the tree: a vet sees VET fees —
// pharmacy margins exist nowhere to show (§15.3 / billing.ts).
//
// NO live Stripe call is made or attempted here; the charges are
// recorded state. Vet-session only; a non-vet is refused.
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
      const charges = await listVetSessionCharges(client, vet)
      const feeSchedule = await getVetFeeSchedule(client, vet)
      return { charges, feeSchedule }
    }).catch(() => null)
    if (!out) {
      return NextResponse.json(
        { ok: false, error: "db_unavailable" },
        { status: 503 },
      )
    }
    if ("notVet" in out) {
      return NextResponse.json(
        { ok: false, error: "not_a_vet", message: "Only veterinarians hold telemedicine billing." },
        { status: 403 },
      )
    }
    return NextResponse.json({ ok: true, ...out })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: "db_unavailable", message: err instanceof Error ? err.message : "db" },
      { status: 503 },
    )
  }
}
