import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { ownedCrmPet } from "@/lib/telemedicine/customer"
import { telemedSession } from "@/lib/telemedicine/session"
import { captureVetOfRecord } from "@/lib/telemedicine/vet-authorization"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/customer/telemedicine/vet-of-record — notate a pet's vet
// (Sunny, 2026-10-28). This is the capture seam for the document-history
// path: when a customer uploads their pet's history (or names the vet
// anywhere in the records flow), the client posts who that vet is and
// the engine takes it from there — registry row, platform match, pet
// record stamped, and the warm welcome if the vet is new to us and not
// on the platform. No authorization request fires from here; that is
// the prescription upload's job.
// Body: { petId, vetName, vetClinic?, vetEmail?, vetPhone? }
// ============================================================================

export async function POST(req: NextRequest) {
  const { user, identity } = await telemedSession()
  if (!identity?.crmCustomerId || !user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const petId = String(body?.petId || "").trim()
  const vetName = String(body?.vetName || "").trim()
  if (!petId || !vetName) {
    return NextResponse.json({ error: "Your pet and the vet’s name are required." }, { status: 400 })
  }
  const result = await withPg(async (client) => {
    const pet = await ownedCrmPet(client, identity, petId)
    if (!pet) return { kind: "no_pet" as const }
    const customerName =
      (user as any)?.name || (user.email ? user.email.split("@")[0] : null) || "Your client"
    const capture = await captureVetOfRecord(client, {
      petId,
      customerName,
      petName: pet.name,
      vetName,
      clinicName: (body?.vetClinic as string) || null,
      email: (body?.vetEmail as string) || null,
      phone: (body?.vetPhone as string) || null,
      source: "document_upload",
    })
    return { kind: "ok" as const, capture }
  })
  if (!result) return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  if (result.kind === "no_pet") return NextResponse.json({ error: "That pet isn’t on your account." }, { status: 404 })
  return NextResponse.json({
    vet: result.capture.vet,
    created: result.capture.created,
    onPlatform: Boolean(result.capture.vet.matchedVeterinarianId),
    welcomed: result.capture.welcomed,
  })
}
