import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { respondToAuthorizationByToken } from "@/lib/telemedicine/vet-authorization"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/vet-authorize/[token] — an off-platform vet's response to a
// prescription authorization request (Sunny, 2026-10-28). There is no
// session here BY DESIGN: the vet is not on the platform (that is the
// whole point of the warm-welcome path), and the unguessable token in
// the link we sent them is the credential. The lib honors it only
// while the request is open and inside its 14-day window, and stores
// only the token's hash.
// ============================================================================

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params
  if (!token || token.length < 32) {
    return NextResponse.json({ error: "That link isn’t valid." }, { status: 400 })
  }
  const body = (await req.json().catch(() => null)) as { decision?: string; note?: string } | null
  const decision = body?.decision === "denied" ? "denied" : body?.decision === "approved" ? "approved" : null
  if (!decision) return NextResponse.json({ error: "Say whether you approve or deny." }, { status: 400 })

  const result = await withPg((client) =>
    respondToAuthorizationByToken(client, { token, decision, note: body?.note ?? null }),
  )
  if (!result) return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  if (!result.ok) return NextResponse.json({ error: "That link has already been answered or has expired." }, { status: 409 })
  return NextResponse.json({ ok: true, status: result.status })
}
