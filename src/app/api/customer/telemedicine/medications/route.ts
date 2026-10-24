import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { telemedSession } from "@/lib/telemedicine/session"
import { ownedCrmPet } from "@/lib/telemedicine/customer"
import {
  createPetMedication,
  listMedicationsForOwner,
} from "@/lib/telemedicine/care-stores"
import { MASTER_TENANT_ID } from "@/lib/site-tenant-shared"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §3.3.3 — the owner's side of their pets' current
// medication lists (clinical.pet_medications, migration 20261176).
// Owner-scoped in SQL: entries are read and created only against
// the signed-in customer's own CRM record and their own pets (the
// §9.3 reminders discipline). Entries the care team recorded for
// the pet ride the same rows — recordedByType says which side
// wrote each one.

export async function GET() {
  const { identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  if (!identity.crmCustomerId) {
    return NextResponse.json({ medications: [], pets: [] })
  }
  try {
    const payload = await withPg(async (client) => {
      const medications = await listMedicationsForOwner(client, identity.crmCustomerId!)
      const pets = await client.query(
        `SELECT id, name FROM public.crm_pets
          WHERE tenant_id = $1 AND primary_customer_id = $2
          ORDER BY name ASC LIMIT 100`,
        [MASTER_TENANT_ID, identity.crmCustomerId],
      )
      return {
        medications,
        pets: pets.rows.map((r: any) => ({ id: r.id, name: r.name })),
      }
    })
    if (!payload) {
      return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
    }
    return NextResponse.json(payload)
  } catch {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const { identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  if (!identity.crmCustomerId) {
    return NextResponse.json(
      { error: "We couldn't find your customer record." },
      { status: 400 },
    )
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const petId = typeof body?.petId === "string" ? body.petId : ""
  const medicationName =
    typeof body?.medicationName === "string" ? body.medicationName.trim().slice(0, 200) : ""
  if (!petId) {
    return NextResponse.json({ error: "Choose which pet this medication is for." }, { status: 400 })
  }
  if (!medicationName) {
    return NextResponse.json({ error: "Medication name is required." }, { status: 400 })
  }
  const str = (v: unknown, cap = 2000) =>
    typeof v === "string" && v.trim() ? v.trim().slice(0, cap) : null
  const date = (v: unknown) =>
    typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null
  const startedOn = date(body?.startedOn)
  const endedOn = date(body?.endedOn)
  if (startedOn && endedOn && endedOn < startedOn) {
    return NextResponse.json(
      { error: "The end date can't be before the start date." },
      { status: 400 },
    )
  }

  try {
    const result = await withPg(async (client) => {
      const pet = await ownedCrmPet(client, identity, petId)
      if (!pet) return { kind: "not_owner" as const }
      const medication = await createPetMedication(client, {
        petId,
        clientId: identity.crmCustomerId!,
        recordedByType: "owner",
        recordedById: identity.crmCustomerId!,
        medicationName,
        dose: str(body?.dose),
        frequency: str(body?.frequency),
        startedOn,
        endedOn,
        prescriberNote: str(body?.prescriberNote),
      })
      return { kind: "ok" as const, medication }
    })
    if (!result) {
      return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
    }
    if (result.kind === "not_owner") {
      return NextResponse.json({ error: "That pet isn't on your account." }, { status: 404 })
    }
    return NextResponse.json({ medication: result.medication }, { status: 201 })
  } catch {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
}
