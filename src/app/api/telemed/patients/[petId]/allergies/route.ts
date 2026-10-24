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
  createPetAllergy,
  listAllergiesForPet,
  PET_ALLERGY_SEVERITIES,
  type PetAllergySeverity,
} from "@/lib/telemedicine/care-stores"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §3.3.4 — the allergy record on one patient's chart
// (clinical.pet_allergies, migration 20261176). The same
// relationship gate as the patient detail applies (404 without a
// real clinical link). Reads append the patient.record_viewed
// disclosure row; writes append their own audit rows. Severity is
// the store's vocabulary: mild | moderate | severe |
// life_threatening.

function severityOf(v: unknown): PetAllergySeverity | null | "invalid" {
  if (v == null || v === "") return null
  return typeof v === "string" &&
    (PET_ALLERGY_SEVERITIES as string[]).includes(v)
    ? (v as PetAllergySeverity)
    : "invalid"
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ petId: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { petId } = await params
  if (!isUuid(petId)) {
    return NextResponse.json({ error: "Patient not found." }, { status: 404 })
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const gate = await getGatedPatient(client, vet, petId)
    if (!gate) return { kind: "not_found" as const }
    const allergies = await listAllergiesForPet(client, petId)
    await auditPatientRecordView(
      client,
      vet,
      user?.authUserId ?? null,
      req,
      petId,
      "allergies",
    )
    return { kind: "ok" as const, allergies }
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
  if (result.kind === "not_found") {
    return NextResponse.json({ error: "Patient not found." }, { status: 404 })
  }
  return NextResponse.json({ allergies: result.allergies })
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
  if (!isUuid(petId)) {
    return NextResponse.json({ error: "Patient not found." }, { status: 404 })
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const str = (v: unknown, cap = 2000) =>
    typeof v === "string" && v.trim() ? v.trim().slice(0, cap) : null
  const allergen = str(body?.allergen, 200)
  if (!allergen) {
    return NextResponse.json({ error: "Name the allergen." }, { status: 400 })
  }
  const severity = severityOf(body?.severity)
  if (severity === "invalid") {
    return NextResponse.json(
      { error: "Severity must be mild, moderate, severe, or life_threatening." },
      { status: 400 },
    )
  }
  const notedAt =
    typeof body?.notedAt === "string" && body.notedAt.trim()
      ? body.notedAt.trim()
      : null
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const gate = await getGatedPatient(client, vet, petId)
    if (!gate) return { kind: "not_found" as const }
    if (!gate.ownerId) return { kind: "no_owner" as const }
    const allergy = await createPetAllergy(client, {
      petId,
      clientId: gate.ownerId,
      recordedByType: "vet",
      recordedById: vet.id,
      allergen,
      reaction: str(body?.reaction),
      severity,
      notedAt,
    })
    await auditPatientRecordEdit(
      client,
      vet,
      user?.authUserId ?? null,
      req,
      petId,
      "patient.allergy_recorded",
      allergy.id,
    )
    return { kind: "ok" as const, allergy }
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
  if (result.kind === "not_found") {
    return NextResponse.json({ error: "Patient not found." }, { status: 404 })
  }
  if (result.kind === "no_owner") {
    return NextResponse.json(
      { error: "This patient has no owner record to file the allergy under." },
      { status: 400 },
    )
  }
  return NextResponse.json({ allergy: result.allergy }, { status: 201 })
}
