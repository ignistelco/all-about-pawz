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
  createPetMedication,
  listMedicationsForPet,
} from "@/lib/telemedicine/care-stores"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §3.3.3 — the current medication list on one
// patient's record (clinical.pet_medications, migration 20261176).
// The same relationship gate as the patient detail applies: a vet
// reads and writes the list only for a pet they hold a real
// clinical link to (404 otherwise). Reads append the
// patient.record_viewed disclosure row; writes append their own
// audit rows (patients.ts: auditPatientRecordEdit). No action
// permission gates these writes — chart upkeep is case-note-class
// work (action-gate.ts: vet.write_case_notes is native); the
// relationship predicate is the gate.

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
    const medications = await listMedicationsForPet(client, petId)
    await auditPatientRecordView(
      client,
      vet,
      user?.authUserId ?? null,
      req,
      petId,
      "medications",
    )
    return { kind: "ok" as const, medications }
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
  return NextResponse.json({ medications: result.medications })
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
  const date = (v: unknown) =>
    typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null
  const medicationName = str(body?.medicationName, 200)
  if (!medicationName) {
    return NextResponse.json({ error: "Name the medication." }, { status: 400 })
  }
  const startedOn = date(body?.startedOn)
  const endedOn = date(body?.endedOn)
  if (startedOn && endedOn && endedOn < startedOn) {
    return NextResponse.json(
      { error: "The end date can't be before the start date." },
      { status: 400 },
    )
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const gate = await getGatedPatient(client, vet, petId)
    if (!gate) return { kind: "not_found" as const }
    if (!gate.ownerId) return { kind: "no_owner" as const }
    const medication = await createPetMedication(client, {
      petId,
      clientId: gate.ownerId,
      recordedByType: "vet",
      recordedById: vet.id,
      medicationName,
      dose: str(body?.dose),
      frequency: str(body?.frequency),
      startedOn,
      endedOn,
      prescriberNote: str(body?.prescriberNote),
    })
    await auditPatientRecordEdit(
      client,
      vet,
      user?.authUserId ?? null,
      req,
      petId,
      "patient.medication_recorded",
      medication.id,
    )
    return { kind: "ok" as const, medication }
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
      { error: "This patient has no owner record to file the medication under." },
      { status: 400 },
    )
  }
  return NextResponse.json({ medication: result.medication }, { status: 201 })
}
