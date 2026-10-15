import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  cancelReferral,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/referrals"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/telemed/referrals/[id]/cancel — cancel one of the vet's own
// referrals while it is still in their hands (draft or sent).

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const cancelled = await cancelReferral(
      client,
      vet,
      user.authUserId ?? null,
      req,
      id,
    )
    return { kind: "cancelled" as const, cancelled }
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
  const { cancelled } = result
  if (!cancelled.ok) {
    if (cancelled.error === "not_found") {
      return NextResponse.json({ error: "That referral isn't yours." }, { status: 404 })
    }
    return NextResponse.json(
      {
        error: `A ${cancelled.status} referral can no longer be cancelled.`,
      },
      { status: 409 },
    )
  }
  return NextResponse.json({ referral: cancelled.referral })
}
