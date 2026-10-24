import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { telemedSession } from "@/lib/telemedicine/session"
import {
  deletePetMedication,
  updatePetMedication,
  type PetMedicationInput,
} from "@/lib/telemedicine/care-stores"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §3.3.3 — update / remove one entry on the owner's
// pets' medication lists (clinical.pet_medications, migration
// 20261176). Owner scoping lives in the lib's SQL (client_id = the
// signed-in customer's CRM id); another owner's entry is
// indistinguishable from a missing one (404) — the §9.3 reminders
// discipline.

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { identity } = await telemedSession()
  if (!identity?.crmCustomerId) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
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
  if (patch.startedOn && patch.endedOn && patch.endedOn < patch.startedOn) {
    return NextResponse.json(
      { error: "The end date can't be before the start date." },
      { status: 400 },
    )
  }

  try {
    const medication = await withPg((client) =>
      updatePetMedication(client, { clientId: identity.crmCustomerId! }, id, patch),
    )
    if (medication === undefined) {
      return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
    }
    if (!medication) {
      return NextResponse.json({ error: "Medication entry not found." }, { status: 404 })
    }
    return NextResponse.json({ medication })
  } catch {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { identity } = await telemedSession()
  if (!identity?.crmCustomerId) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  try {
    const deleted = await withPg((client) =>
      deletePetMedication(client, { clientId: identity.crmCustomerId! }, id),
    )
    if (deleted === undefined) {
      return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
    }
    if (!deleted) {
      return NextResponse.json({ error: "Medication entry not found." }, { status: 404 })
    }
    return NextResponse.json({ success: true })
  } catch {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
}
