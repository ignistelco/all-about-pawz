import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import {
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/patients"
import {
  CareStoreMissingError,
  createLabOrder,
  listLabsForPractice,
} from "@/lib/telemedicine/care-stores"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §4.2 — the care team's lab queue (clinical.lab_results,
// migration 20261083): list the practice's orders and place a new one
// against a real pet (the owner is derived from the pet's record,
// never supplied by the caller).

function notProvisioned() {
  return NextResponse.json(
    {
      error:
        "Lab results aren't available yet — the lab store hasn't been set up.",
      code: "STORE_NOT_PROVISIONED",
    },
    { status: 503 },
  )
}

async function vetGate() {
  const user = await rxSessionUser()
  if (!user) return { error: NextResponse.json({ error: "Sign in required." }, { status: 401 }) }
  return { user }
}

export async function GET() {
  const gate = await vetGate()
  if ("error" in gate) return gate.error
  try {
    const result = await withPg(async (client) => {
      const vet = await resolveTelemedVet(client, gate.user!.authUserId)
      if (!vet) return { kind: "not_a_vet" as const }
      const labs = await listLabsForPractice(client)
      return { kind: "ok" as const, labs }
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
    return NextResponse.json({ labs: result.labs })
  } catch (err) {
    if (err instanceof CareStoreMissingError) return notProvisioned()
    throw err
  }
}

export async function POST(req: NextRequest) {
  const gate = await vetGate()
  if ("error" in gate) return gate.error
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const petId = typeof body?.petId === "string" ? body.petId : ""
  const testName = typeof body?.testName === "string" ? body.testName.trim() : ""
  const sessionId = typeof body?.sessionId === "string" ? body.sessionId : null
  if (!petId || !testName) {
    return NextResponse.json(
      { error: "A pet and a test name are required." },
      { status: 400 },
    )
  }
  try {
    const result = await withPg(async (client) => {
      const vet = await resolveTelemedVet(client, gate.user!.authUserId)
      if (!vet) return { kind: "not_a_vet" as const }
      const pet = await client.query(
        `SELECT id, primary_customer_id FROM public.crm_pets
          WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
        [MASTER_TENANT(), petId],
      )
      if (!pet.rows[0]?.primary_customer_id) return { kind: "no_pet" as const }
      if (sessionId) {
        const sess = await client.query(
          `SELECT id FROM clinical.consultation_sessions
            WHERE tenant_id = $1 AND id = $2::uuid AND pet_id = $3::uuid LIMIT 1`,
          [MASTER_TENANT(), sessionId, petId],
        )
        if (!sess.rows[0]) return { kind: "bad_session" as const }
      }
      const lab = await createLabOrder(client, {
        petId,
        clientId: pet.rows[0].primary_customer_id,
        sessionId,
        orderedByVetId: vet.id,
        testName,
      })
      return { kind: "ok" as const, lab }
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
    if (result.kind === "no_pet") {
      return NextResponse.json({ error: "Patient not found." }, { status: 404 })
    }
    if (result.kind === "bad_session") {
      return NextResponse.json(
        { error: "That consult doesn't belong to this patient." },
        { status: 400 },
      )
    }
    return NextResponse.json({ lab: result.lab }, { status: 201 })
  } catch (err) {
    if (err instanceof CareStoreMissingError) return notProvisioned()
    throw err
  }
}
