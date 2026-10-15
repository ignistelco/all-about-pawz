import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolveTelemedVet,
  rxSessionUser,
  vcprStatusFor,
} from "@/lib/telemedicine/vcprs"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §2.1 — the VCPR viewer: a pet's VCPR status under the
// §19 booking gate's own semantics (active / expired / inactive /
// none), with the establishing facts and the state rule. This is the
// read the consult flow needs before booking. Vet-facing: any roster
// vet may look up a pet (the record names its establishing vet).

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(req: NextRequest) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const clientId = (req.nextUrl.searchParams.get("clientId") || "").trim()
  const petId = (req.nextUrl.searchParams.get("petId") || "").trim()
  const stateCode = (req.nextUrl.searchParams.get("stateCode") || "")
    .trim()
    .toUpperCase()
  if (!UUID_RE.test(clientId) || !UUID_RE.test(petId)) {
    return NextResponse.json(
      { error: "Say which client and pet to look up." },
      { status: 400 },
    )
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const status = await vcprStatusFor(client, {
      clientId,
      petId,
      stateCode: stateCode || null,
    })
    return { kind: "ok" as const, status }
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
  return NextResponse.json(result.status)
}
