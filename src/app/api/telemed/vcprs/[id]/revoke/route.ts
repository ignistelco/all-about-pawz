import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolveTelemedVet,
  revokeVcpr,
  rxSessionUser,
} from "@/lib/telemedicine/vcprs"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §2.1 — revoke one of the vet's OWN VCPR records
// (is_active flips to false; the §19 gate stops honoring it at once).
// The reason rides the audit row — the store carries no reason column.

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
  const reason = body?.reason
    ? String(body.reason).trim().slice(0, 1000)
    : null
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const revoked = await revokeVcpr(client, vet, user?.authUserId ?? null, req, {
      vcprId: id,
      reason,
    })
    return { kind: "done" as const, revoked }
  })
  if (!result) {
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 },
    )
  }
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { error: "This account is not a telemedicine veterinarian." },
      { status: 403 },
    )
  }
  const { revoked } = result
  if (!revoked.ok) {
    return NextResponse.json(
      { error: "That VCPR record isn't yours." },
      { status: 404 },
    )
  }
  return NextResponse.json({
    vcpr: revoked.vcpr,
    alreadyInactive: revoked.alreadyInactive,
  })
}
