import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  auditPatientRecordEdit,
  getGatedPatient,
  isUuid,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/patients"
import {
  deletePetMedication,
  updatePetMedication,
  type PetMedicationInput,
} from "@/lib/telemedicine/care-stores"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §3.3.3 — update / remove one entry on a patient's
// medication list (clinical.pet_medications, migration 20261176).
// The update is scoped to the gated pet in SQL (care-stores.ts), so
// an entry on another patient's list is indistinguishable from a
// missing one (404). Stopping a medication is an update
// (isActive = false, with its end date); DELETE removes the entry
// outright. Both acts append their audit rows.

async function gateFor(petId: string, entryId: string) {
  const user = await rxSessionUser()
  if (!user) {
    return {
      error: NextResponse.json({ error: "Sign in required." }, { status: 401 }),
    }
  }
  if (!isUuid(petId) || !isUuid(entryId)) {
    return {
      error: NextResponse.json({ error: "Patient not found." }, { status: 404 }),
    }
  }
  return { user }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ petId: string; entryId: string }> },
) {
  const { petId, entryId } = await params
  const gate0 = await gateFor(petId, entryId)
  if ("error" in gate0) return gate0.error
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) {
    return NextResponse.json({ error: "Nothing to update." }, { status: 400 })
  }
  const str = (v: unknown, cap = 2000) =>
    typeof v === "string" ? v.trim().slice(0, cap) || null : undefined
  const date = (v: unknown) =>
    typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null
  const patch: Partial<PetMedicationInput> & { isActive?: boolean } = {}
  if (typeof body.medicationName === "string" && body.medicationName.trim()) {
    patch.medicationName = body.medicationName.trim().slice(0, 200)
  }
  if ("dose" in body) patch.dose = str(body.dose) ?? null
  if ("frequency" in body) patch.frequency = str(body.frequency) ?? null
  if ("prescriberNote" in body) patch.prescriberNote = str(body.prescriberNote) ?? null
  if ("startedOn" in body) patch.startedOn = date(body.startedOn)
  if ("endedOn" in body) patch.endedOn = date(body.endedOn)
  if (typeof body.isActive === "boolean") patch.isActive = body.isActive
  if (
    patch.startedOn &&
    patch.endedOn &&
    patch.endedOn < patch.startedOn
  ) {
    return NextResponse.json(
      { error: "The end date can't be before the start date." },
      { status: 400 },
    )
  }

  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, gate0.user!.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const gate = await getGatedPatient(client, vet, petId)
    if (!gate) return { kind: "not_found" as const }
    const medication = await updatePetMedication(
      client,
      { petId },
      entryId,
      patch,
    )
    if (!medication) return { kind: "no_entry" as const }
    await auditPatientRecordEdit(
      client,
      vet,
      gate0.user?.authUserId ?? null,
      req,
      petId,
      "patient.medication_updated",
      entryId,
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
  if (result.kind === "no_entry") {
    return NextResponse.json({ error: "Medication entry not found." }, { status: 404 })
  }
  return NextResponse.json({ medication: result.medication })
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ petId: string; entryId: string }> },
) {
  const { petId, entryId } = await params
  const gate0 = await gateFor(petId, entryId)
  if ("error" in gate0) return gate0.error
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, gate0.user!.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const gate = await getGatedPatient(client, vet, petId)
    if (!gate) return { kind: "not_found" as const }
    const removed = await deletePetMedication(client, { petId }, entryId)
    if (!removed) return { kind: "no_entry" as const }
    await auditPatientRecordEdit(
      client,
      vet,
      gate0.user?.authUserId ?? null,
      req,
      petId,
      "patient.medication_removed",
      entryId,
    )
    return { kind: "ok" as const }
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
  if (result.kind === "no_entry") {
    return NextResponse.json({ error: "Medication entry not found." }, { status: 404 })
  }
  return NextResponse.json({ success: true })
}
