import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import { rxSessionUser } from "@/lib/telemedicine/prescriptions"
import {
  resolveTelemedVet,
  listVetTaxDocuments,
  getVetTaxYearTotals,
} from "@/lib/telemedicine/payouts"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/telemed/tax-documents — Telemedicine §17.4 TAX HANDLING &
// 1099 REPORTING, the vet's own face: their tax-document register
// records (W-9 collection state, 1099-NEC records — written by the
// admin register desk; the vet's side is a READ, the documents are
// the platform's filings about the vet) and their per-year paid-out
// totals from the payout records (the amounts a 1099-NEC reports:
// what the platform actually paid the vet in the year, released
// payouts by released_at; reversals shown separately, never netted
// silently; scheduled/frozen amounts are NOT paid and ride their own
// block).
//
// Vet-session only; a non-vet is refused. NO live Stripe call is made
// or attempted here.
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
      const documents = await listVetTaxDocuments(client, MASTER_TENANT(), vet.id)
      const yearTotals = await getVetTaxYearTotals(client, MASTER_TENANT(), {
        vetId: vet.id,
      })
      return { documents, yearTotals }
    }).catch(() => null)
    if (!out) {
      return NextResponse.json(
        { ok: false, error: "db_unavailable" },
        { status: 503 },
      )
    }
    if ("notVet" in out) {
      return NextResponse.json(
        { ok: false, error: "not_a_vet", message: "Only veterinarians hold telemedicine tax records." },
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
