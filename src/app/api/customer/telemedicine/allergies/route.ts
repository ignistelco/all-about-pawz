import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { telemedSession } from "@/lib/telemedicine/session"
import { ownedCrmPet } from "@/lib/telemedicine/customer"
import {
  createPetAllergy,
  listAllergiesForOwner,
  PET_ALLERGY_SEVERITIES,
  type PetAllergySeverity,
} from "@/lib/telemedicine/care-stores"
import { MASTER_TENANT_ID } from "@/lib/site-tenant-shared"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §3.3.4 — the owner's side of their pets' allergy
// records (clinical.pet_allergies, migration 20261176).
// Owner-scoped in SQL: entries are read and created only against
// the signed-in customer's own CRM record and their own pets.
// Entries the care team recorded for the pet ride the same rows —
// recordedByType says which side wrote each one.

export async function GET() {
  const { identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  if (!identity.crmCustomerId) {
    return NextResponse.json({ allergies: [], pets: [] })
  }
  try {
    const payload = await withPg(async (client) => {
      const allergies = await listAllergiesForOwner(client, identity.crmCustomerId!)
      const pets = await client.query(
        `SELECT id, name FROM public.crm_pets
          WHERE tenant_id = $1 AND primary_customer_id = $2
          ORDER BY name ASC LIMIT 100`,
        [MASTER_TENANT_ID, identity.crmCustomerId],
      )
      return {
        allergies,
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
  const allergen =
    typeof body?.allergen === "string" ? body.allergen.trim().slice(0, 200) : ""
  if (!petId) {
    return NextResponse.json({ error: "Choose which pet this allergy is for." }, { status: 400 })
  }
  if (!allergen) {
    return NextResponse.json({ error: "Allergen is required." }, { status: 400 })
  }
  const str = (v: unknown, cap = 2000) =>
    typeof v === "string" && v.trim() ? v.trim().slice(0, cap) : null
  let severity: PetAllergySeverity | null = null
  if (body?.severity != null && body.severity !== "") {
    if (
      typeof body.severity === "string" &&
      (PET_ALLERGY_SEVERITIES as string[]).includes(body.severity)
    ) {
      severity = body.severity as PetAllergySeverity
    } else {
      return NextResponse.json(
        { error: "Severity must be mild, moderate, severe, or life_threatening." },
        { status: 400 },
      )
    }
  }
  const notedAt =
    typeof body?.notedAt === "string" && body.notedAt.trim()
      ? body.notedAt.trim()
      : null

  try {
    const result = await withPg(async (client) => {
      const pet = await ownedCrmPet(client, identity, petId)
      if (!pet) return { kind: "not_owner" as const }
      const allergy = await createPetAllergy(client, {
        petId,
        clientId: identity.crmCustomerId!,
        recordedByType: "owner",
        recordedById: identity.crmCustomerId!,
        allergen,
        reaction: str(body?.reaction),
        severity,
        notedAt,
      })
      return { kind: "ok" as const, allergy }
    })
    if (!result) {
      return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
    }
    if (result.kind === "not_owner") {
      return NextResponse.json({ error: "That pet isn't on your account." }, { status: 404 })
    }
    return NextResponse.json({ allergy: result.allergy }, { status: 201 })
  } catch {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
}
