import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolveTelemedVet,
  rxSessionUser,
  submitInsuranceClaim,
} from "@/lib/telemedicine/insurance"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/telemed/insurance-claims/[id]/submit — submit a draft claim
// to its insurer (§7.1; submitted_at stamped). Body: { claimNumber? } —
// the insurer's claim reference, when it is assigned at submission.

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  let body: any = {}
  try {
    body = await req.json()
  } catch {
    /* claim number is optional */
  }
  const claimNumber = body?.claimNumber
    ? String(body.claimNumber).trim().slice(0, 100)
    : null
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const submitted = await submitInsuranceClaim(
      client,
      vet,
      user.authUserId ?? null,
      req,
      id,
      claimNumber,
    )
    return { kind: "submitted" as const, submitted }
  })
  if (!result) {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { error: "This account is not a telemedicine veterinarian." },
      { status: 403 },
    )
  }
  const { submitted } = result
  if (!submitted.ok) {
    if (submitted.error === "not_found") {
      return NextResponse.json({ error: "That claim isn't yours." }, { status: 404 })
    }
    return NextResponse.json(
      { error: `A ${submitted.status} claim can't be submitted — check its current state.` },
      { status: 409 },
    )
  }
  return NextResponse.json({ claim: submitted.claim })
}
