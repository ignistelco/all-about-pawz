import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"
import { markReferralViewed } from "@/lib/telemedicine/referral-delivery"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ============================================================================
// POST /api/telemed/referral-inbox/[id]/view — a referral partner marks
// one of THEIR delivered leads as viewed (delivery lifecycle sent →
// viewed). The delivery row is the authorization: only the vet it was
// delivered to can mark it, and no other grant is required — receiving
// referrals is what the referral path is.
// ============================================================================

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: "That referral id isn't valid." }, { status: 400 })
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const out = await markReferralViewed(client, vet, id)
    return { kind: "act" as const, out }
  })
  if (!result) {
    return NextResponse.json({ ok: false, error: "Database unavailable." }, { status: 503 })
  }
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { ok: false, error: "This account is not a telemedicine veterinarian." },
      { status: 403 },
    )
  }
  if (!result.out.ok) {
    return NextResponse.json({ ok: false, error: "That referral isn't in your inbox." }, { status: 404 })
  }
  return NextResponse.json({ ok: true, changed: result.out.changed })
}
