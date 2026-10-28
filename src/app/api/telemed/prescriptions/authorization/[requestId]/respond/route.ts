import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTelemedVet, rxSessionUser } from "@/lib/telemedicine/prescriptions"
import { respondToAuthorizationAsVet } from "@/lib/telemedicine/vet-authorization"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/telemed/prescriptions/authorization/[requestId]/respond —
// the platform vet's answer to an authorization request (Sunny,
// 2026-10-28). The request arrived as a notification in their portal
// (public.vet_notifications, channel 'platform'); this is the action
// behind it. Being the addressed vet IS the permission — the lib only
// honors a response from the veterinarian the request names. On
// approval the prescription's chain reads 'approved' and the
// customer's Fill click can route it to the pharmacy partner.
// ============================================================================

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ requestId: string }> },
) {
  const user = await rxSessionUser()
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  const { requestId } = await params
  const body = (await req.json().catch(() => null)) as { decision?: string; note?: string } | null
  const decision = body?.decision === "denied" ? "denied" : body?.decision === "approved" ? "approved" : null
  if (!decision) return NextResponse.json({ error: "Say whether you approve or deny." }, { status: 400 })

  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const res = await respondToAuthorizationAsVet(client, {
      vetId: (vet as any).id,
      requestId,
      decision,
      note: body?.note ?? null,
    })
    return { kind: "done" as const, res }
  })
  if (!result) return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  if (result.kind === "not_a_vet") {
    return NextResponse.json({ error: "This account is not a platform veterinarian." }, { status: 403 })
  }
  if (!result.res.ok) {
    return NextResponse.json({ error: "That request is no longer open." }, { status: 409 })
  }
  return NextResponse.json({ ok: true, status: result.res.status })
}
