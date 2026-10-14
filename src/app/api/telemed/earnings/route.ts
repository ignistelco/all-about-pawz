import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { rxSessionUser } from "@/lib/telemedicine/prescriptions"
import {
  resolveTelemedVet,
  getVetEarnings,
  listVetPayouts,
} from "@/lib/telemedicine/payouts"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/telemed/earnings — Telemedicine §14.6 EARNINGS DASHBOARD,
// the vet's own face (tree: "14.6 Earnings dashboard ⚡ M3,M14 P1"),
// with the vet's §17.3 payout records beside it.
//
// Computed on read from the records — three blocks, each naming its
// source (payouts.ts's header): the session money columns (the
// consult records' recorded fees + splits), the charge records by
// their own states (pending = recorded, not yet succeeded · succeeded
// = earned · refunded = returned), and the payout records (scheduled
// inside its delay window · frozen under a Case · released = paid
// out), plus a monthly earned/paid-out series. NO stored counters.
//
// ⚠️ NO live Stripe call is made or attempted here; every figure is
// recorded state under the decided Connect agency model. Vet-session
// only; a non-vet is refused.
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
      const earnings = await getVetEarnings(client, vet)
      const payouts = await listVetPayouts(client, vet)
      return { earnings, payouts }
    }).catch(() => null)
    if (!out) {
      return NextResponse.json(
        { ok: false, error: "db_unavailable" },
        { status: 503 },
      )
    }
    if ("notVet" in out) {
      return NextResponse.json(
        { ok: false, error: "not_a_vet", message: "Only veterinarians hold telemedicine earnings." },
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
