import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  auditPatientRecordEdit,
  getGatedPatient,
  isUuid,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/patients"
import { removeRecommendation } from "@/lib/telemedicine/recommendations"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §22.3 — withdraw one of the vet's own recommendations
// from a patient's record (soft: is_active flips off; the record of
// what was recommended, and when, stays on the chart). The §3.3
// relationship gate applies, and the SQL scopes to the vet's own
// rows — another vet's recommendation is a 404 here.

const SERVER_ERROR = NextResponse.json(
  { error: "Something went wrong. Please try again." },
  { status: 500 },
)

const NOT_FOUND = NextResponse.json(
  { error: "Recommendation not found." },
  { status: 404 },
)

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ petId: string; recommendationId: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { petId, recommendationId } = await params
  if (!isUuid(petId) || !isUuid(recommendationId)) return NOT_FOUND
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const gate = await getGatedPatient(client, vet, petId)
    if (!gate) return { kind: "not_found" as const }
    const removed = await removeRecommendation(client, vet, petId, recommendationId)
    if (removed) {
      await auditPatientRecordEdit(
        client,
        vet,
        user?.authUserId ?? null,
        req,
        petId,
        "patient.recommendation_removed",
        recommendationId,
      )
    }
    return { kind: "done" as const, removed }
  })
  if (!result) return SERVER_ERROR
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { error: "This account is not a telemedicine veterinarian." },
      { status: 403 },
    )
  }
  if (result.kind === "not_found" || !result.removed) return NOT_FOUND
  return NextResponse.json({ ok: true })
}
