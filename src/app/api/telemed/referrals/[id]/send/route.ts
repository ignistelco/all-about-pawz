import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolveTelemedVet,
  rxSessionUser,
  sendReferral,
} from "@/lib/telemedicine/referrals"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/telemed/referrals/[id]/send — send one of the vet's own draft
// referrals to its practice (§5). The send is recorded on the referral
// (status + sent_at); delivery to the practice itself is out-of-band —
// directory practices hold no platform account.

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
    const sent = await sendReferral(client, vet, user.authUserId ?? null, req, id)
    return { kind: "sent" as const, sent }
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
  const { sent } = result
  if (!sent.ok) {
    if (sent.error === "not_found") {
      return NextResponse.json({ error: "That referral isn't yours." }, { status: 404 })
    }
    return NextResponse.json(
      { error: `Only a draft referral can be sent — this one is ${sent.status}.` },
      { status: 409 },
    )
  }
  return NextResponse.json({ referral: sent.referral })
}
