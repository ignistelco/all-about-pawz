import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  acknowledgeQualityFlag,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/quality"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/telemed/quality-flags/[id]/acknowledge — the subject vet
// acknowledges a quality flag raised on them (§11.1: open →
// acknowledged). A flag on another vet is invisible here (404), and a
// flag already decided by clinical ops no longer takes the act (409).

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
    const done = await acknowledgeQualityFlag(
      client,
      vet,
      user.authUserId ?? null,
      req,
      id,
    )
    return { kind: "done" as const, done }
  })
  if (!result) {
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 },
    )
  }
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { error: "No veterinarian record is linked to this sign-in." },
      { status: 403 },
    )
  }
  if (!result.done.ok) {
    if (result.done.error === "not_found") {
      return NextResponse.json({ error: "Flag not found." }, { status: 404 })
    }
    return NextResponse.json(
      { error: `This flag is already ${result.done.status}.` },
      { status: 409 },
    )
  }
  return NextResponse.json({ flag: result.done.flag })
}
