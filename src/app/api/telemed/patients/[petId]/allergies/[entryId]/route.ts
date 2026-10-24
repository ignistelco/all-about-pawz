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
  deletePetAllergy,
  updatePetAllergy,
  PET_ALLERGY_SEVERITIES,
  type PetAllergyInput,
  type PetAllergySeverity,
} from "@/lib/telemedicine/care-stores"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §3.3.4 — update / remove one entry on a patient's
// allergy record (clinical.pet_allergies, migration 20261176).
// The update is scoped to the gated pet in SQL (care-stores.ts);
// an entry on another patient's record is indistinguishable from
// a missing one (404). Both acts append their audit rows.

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
  const patch: Partial<PetAllergyInput> = {}
  if (typeof body.allergen === "string" && body.allergen.trim()) {
    patch.allergen = body.allergen.trim().slice(0, 200)
  }
  if ("reaction" in body) patch.reaction = str(body.reaction) ?? null
  if ("severity" in body) {
    const sev = body.severity
    if (sev == null || sev === "") {
      patch.severity = null
    } else if (
      typeof sev === "string" &&
      (PET_ALLERGY_SEVERITIES as string[]).includes(sev)
    ) {
      patch.severity = sev as PetAllergySeverity
    } else {
      return NextResponse.json(
        { error: "Severity must be mild, moderate, severe, or life_threatening." },
        { status: 400 },
      )
    }
  }
  if ("notedAt" in body) {
    patch.notedAt =
      typeof body.notedAt === "string" && body.notedAt.trim()
        ? body.notedAt.trim()
        : null
  }

  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, gate0.user!.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const gate = await getGatedPatient(client, vet, petId)
    if (!gate) return { kind: "not_found" as const }
    const allergy = await updatePetAllergy(client, { petId }, entryId, patch)
    if (!allergy) return { kind: "no_entry" as const }
    await auditPatientRecordEdit(
      client,
      vet,
      gate0.user?.authUserId ?? null,
      req,
      petId,
      "patient.allergy_updated",
      entryId,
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
  if (result.kind === "no_entry") {
    return NextResponse.json({ error: "Allergy entry not found." }, { status: 404 })
  }
  return NextResponse.json({ allergy: result.allergy })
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
    const removed = await deletePetAllergy(client, { petId }, entryId)
    if (!removed) return { kind: "no_entry" as const }
    await auditPatientRecordEdit(
      client,
      vet,
      gate0.user?.authUserId ?? null,
      req,
      petId,
      "patient.allergy_removed",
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
    return NextResponse.json({ error: "Allergy entry not found." }, { status: 404 })
  }
  return NextResponse.json({ success: true })
}
