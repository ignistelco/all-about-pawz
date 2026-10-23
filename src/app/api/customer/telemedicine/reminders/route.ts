import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { telemedSession } from "@/lib/telemedicine/session"
import { ownedCrmPet } from "@/lib/telemedicine/customer"
import {
  CareStoreMissingError,
  createReminder,
  listRemindersForOwner,
} from "@/lib/telemedicine/care-stores"
import { MASTER_TENANT_ID } from "@/lib/site-tenant-shared";

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §9.3 — the owner's medication reminders
// (clinical.med_reminders, migration 20261082). Owner-scoped in SQL:
// a reminder can only ever be read or created against the signed-in
// customer's own CRM record and their own pets.

function notProvisioned() {
  return NextResponse.json(
    {
      error:
        "Medication reminders aren't available yet — the reminder store hasn't been set up. Please check back soon.",
      code: "STORE_NOT_PROVISIONED",
    },
    { status: 503 },
  )
}

export async function GET() {
  const { identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  if (!identity.crmCustomerId) {
    return NextResponse.json({ reminders: [], pets: [] })
  }
  try {
    const payload = await withPg(async (client) => {
      const reminders = await listRemindersForOwner(client, identity.crmCustomerId!)
      const pets = await client.query(
        `SELECT id, name FROM public.crm_pets
          WHERE tenant_id = $1 AND primary_customer_id = $2
          ORDER BY name ASC LIMIT 100`,
        [MASTER_TENANT_ID, identity.crmCustomerId],
      )
      return {
        reminders,
        pets: pets.rows.map((r: any) => ({ id: r.id, name: r.name })),
      }
    })
    if (!payload) {
      return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
    }
    return NextResponse.json(payload)
  } catch (err) {
    if (err instanceof CareStoreMissingError) return notProvisioned()
    throw err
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
    typeof body?.medicationName === "string" ? body.medicationName.trim() : ""
  if (!petId) {
    return NextResponse.json({ error: "Choose which pet this reminder is for." }, { status: 400 })
  }
  if (!medicationName) {
    return NextResponse.json({ error: "Medication name is required." }, { status: 400 })
  }
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null)
  const timesOfDay = Array.isArray(body?.timesOfDay)
    ? body.timesOfDay.filter(
        (t): t is string => typeof t === "string" && /^\d{2}:\d{2}$/.test(t),
      )
    : []

  try {
    const result = await withPg(async (client) => {
      const pet = await ownedCrmPet(client, identity, petId)
      if (!pet) return { kind: "not_owner" as const }
      const reminder = await createReminder(client, identity.crmCustomerId!, petId, {
        medicationName,
        dosage: str(body?.dosage),
        frequency: str(body?.frequency),
        timesOfDay,
        startsOn: str(body?.startsOn),
        endsOn: str(body?.endsOn),
        notes: str(body?.notes),
      })
      return { kind: "ok" as const, reminder }
    })
    if (!result) {
      return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
    }
    if (result.kind === "not_owner") {
      return NextResponse.json({ error: "That pet isn't on your account." }, { status: 404 })
    }
    return NextResponse.json({ reminder: result.reminder }, { status: 201 })
  } catch (err) {
    if (err instanceof CareStoreMissingError) return notProvisioned()
    throw err
  }
}
