import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  auditPatientRecordEdit,
  auditPatientRecordView,
  getGatedPatient,
  isUuid,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/patients"
import {
  createRecommendation,
  listRecommendationsForPet,
} from "@/lib/telemedicine/recommendations"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §22.3 — the vet-recommended OTC & diet products on one
// patient's record (clinical.vet_product_recommendations, migration
// 20261177). The same relationship gate as medications and allergies
// applies: a vet reads and writes recommendations only for a pet
// they hold a real clinical link to (404 otherwise). Reads append
// the patient.record_viewed disclosure row; writes append their own
// audit rows (patients.ts: auditPatientRecordEdit).

const SERVER_ERROR = NextResponse.json(
  { error: "Something went wrong. Please try again." },
  { status: 500 },
)

const NOT_FOUND = NextResponse.json(
  { error: "Patient not found." },
  { status: 404 },
)

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ petId: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { petId } = await params
  if (!isUuid(petId)) return NOT_FOUND
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const gate = await getGatedPatient(client, vet, petId)
    if (!gate) return { kind: "not_found" as const }
    const recommendations = await listRecommendationsForPet(client, petId)
    await auditPatientRecordView(
      client,
      vet,
      user?.authUserId ?? null,
      req,
      petId,
      "recommendations",
    )
    return { kind: "ok" as const, recommendations }
  })
  if (!result) return SERVER_ERROR
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { error: "This account is not a telemedicine veterinarian." },
      { status: 403 },
    )
  }
  if (result.kind === "not_found") return NOT_FOUND
  return NextResponse.json({ recommendations: result.recommendations })
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ petId: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { petId } = await params
  if (!isUuid(petId)) return NOT_FOUND
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const catalogItemId = typeof body?.catalogItemId === "string" ? body.catalogItemId : ""
  if (!isUuid(catalogItemId)) {
    return NextResponse.json(
      { error: "Choose a product from the catalog to recommend." },
      { status: 400 },
    )
  }
  const note =
    typeof body?.note === "string" && body.note.trim()
      ? body.note.trim().slice(0, 1000)
      : null
  const sessionId =
    typeof body?.sessionId === "string" && isUuid(body.sessionId) ? body.sessionId : null
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const gate = await getGatedPatient(client, vet, petId)
    if (!gate) return { kind: "not_found" as const }
    if (!gate.ownerId) return { kind: "no_owner" as const }
    const created = await createRecommendation(client, vet, {
      petId,
      clientId: gate.ownerId,
      catalogItemId,
      sessionId,
      note,
    })
    if (created.ok) {
      await auditPatientRecordEdit(
        client,
        vet,
        user?.authUserId ?? null,
        req,
        petId,
        "patient.recommendation_recorded",
        created.recommendation.id,
      )
    }
    return { kind: "done" as const, created }
  })
  if (!result) return SERVER_ERROR
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { error: "This account is not a telemedicine veterinarian." },
      { status: 403 },
    )
  }
  if (result.kind === "not_found") return NOT_FOUND
  if (result.kind === "no_owner") {
    return NextResponse.json(
      { error: "This patient has no owner record to recommend to." },
      { status: 409 },
    )
  }
  if (!result.created.ok) {
    return NextResponse.json(
      { error: "That product isn't available to recommend right now." },
      { status: 400 },
    )
  }
  return NextResponse.json(
    { recommendation: result.created.recommendation },
    { status: 201 },
  )
}
