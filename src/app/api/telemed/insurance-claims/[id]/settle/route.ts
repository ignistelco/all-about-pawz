import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { rxSessionUser } from "@/lib/telemedicine/prescriptions"
import {
  resolveTelemedVet,
  settleInsuranceClaimPaid,
} from "@/lib/telemedicine/billing"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/telemed/insurance-claims/[id]/settle — Telemedicine §8.3
// "Insurance coordination" (tree: "8.3 Insurance coordination
// ⚡ M3,M11").
//
// The filing vet records that the insurer paid the OWNER — the
// telemed_insurance_claims CHECK's 'paid' state, which §7.1's claims
// writer deliberately left to this section. From approved /
// partially_approved only; the settled amount is the claim's recorded
// approved amount (the store carries no paid-amount column). NO
// platform money moves: the insurer pays the owner directly; this is
// the coordination RECORD, audited as insurance_claim.paid.
// Vet-session only — a claim another vet's consults carry is
// indistinguishable from nonexistent.
// ============================================================================

export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
  }
  const { id } = await ctx.params
  if (!id || typeof id !== "string") {
    return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 })
  }
  try {
    const out = await withPg(async (client) => {
      const vet = await resolveTelemedVet(client, user.authUserId)
      if (!vet) return { notVet: true as const }
      const result = await settleInsuranceClaimPaid(
        client,
        vet,
        user.authUserId ?? null,
        req,
        id,
      )
      return { result }
    }).catch(() => null)
    if (!out) {
      return NextResponse.json(
        { ok: false, error: "db_unavailable" },
        { status: 503 },
      )
    }
    if ("notVet" in out) {
      return NextResponse.json(
        { ok: false, error: "not_a_vet", message: "Only veterinarians record insurance coordination." },
        { status: 403 },
      )
    }
    const r = out.result
    if (!r.ok) {
      if (r.error === "not_found") {
        return NextResponse.json(
          { ok: false, error: "claim_not_found", message: "No insurance claim of yours matches that id." },
          { status: 404 },
        )
      }
      return NextResponse.json(
        {
          ok: false,
          error: "bad_state",
          message: `A claim in state '${r.status}' cannot be settled as paid — only an approved or partially approved claim can.`,
          status: r.status,
        },
        { status: 409 },
      )
    }
    return NextResponse.json({ ok: true, claim: r.claim })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: "db_unavailable", message: err instanceof Error ? err.message : "db" },
      { status: 503 },
    )
  }
}
