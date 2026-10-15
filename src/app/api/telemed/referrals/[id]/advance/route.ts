import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  advanceReferral,
  resolveTelemedVet,
  rxSessionUser,
  type AdvanceReferralAction,
} from "@/lib/telemedicine/referrals"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/telemed/referrals/[id]/advance — record the referral's
// progression as the referring vet learns it (§5): the practice accepts
// or declines a sent referral; an accepted referral completes with
// outcome notes. Body: { action: "accept" | "decline" | "complete",
// outcomeNotes? }.

const ACTIONS: AdvanceReferralAction[] = ["accept", "decline", "complete"]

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
    /* validation below answers */
  }
  const action = String(body?.action || "").trim() as AdvanceReferralAction
  if (!ACTIONS.includes(action)) {
    return NextResponse.json(
      { error: "Action must be accept, decline, or complete." },
      { status: 400 },
    )
  }
  const outcomeNotes = body?.outcomeNotes
    ? String(body.outcomeNotes).trim().slice(0, 2000)
    : null
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const advanced = await advanceReferral(
      client,
      vet,
      user.authUserId ?? null,
      req,
      id,
      action,
      outcomeNotes,
    )
    return { kind: "advanced" as const, advanced }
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
  const { advanced } = result
  if (!advanced.ok) {
    if (advanced.error === "not_found") {
      return NextResponse.json({ error: "That referral isn't yours." }, { status: 404 })
    }
    return NextResponse.json(
      {
        error: `A ${advanced.status} referral can't move that way — check its current state.`,
      },
      { status: 409 },
    )
  }
  return NextResponse.json({ referral: advanced.referral })
}
