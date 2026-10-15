import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  cancelPrescription,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/telemed/prescriptions/[id]/cancel — the authoring vet cancels
// their own written or transmitted prescription (status vocabulary:
// cancelled). The cancellation and its reason land in pharmacy_audit_log.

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
    /* reason is optional */
  }
  const reason = body?.reason ? String(body.reason).slice(0, 500) : null
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const cancelled = await cancelPrescription(
      client,
      vet,
      user.authUserId ?? null,
      req,
      id,
      reason,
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
    if (cancelled.error === "not_cancellable") {
      return NextResponse.json(
        { error: `A ${cancelled.status} prescription can't be cancelled.` },
        { status: 409 },
      )
    }
    return NextResponse.json({ error: "That prescription isn't yours." }, { status: 404 })
  }
  return NextResponse.json({ ok: true })
}
