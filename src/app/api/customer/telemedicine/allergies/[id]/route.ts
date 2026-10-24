import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { telemedSession } from "@/lib/telemedicine/session"
import {
  deletePetAllergy,
  updatePetAllergy,
  PET_ALLERGY_SEVERITIES,
  type PetAllergyInput,
  type PetAllergySeverity,
} from "@/lib/telemedicine/care-stores"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §3.3.4 — update / remove one entry on the owner's
// pets' allergy records (clinical.pet_allergies, migration
// 20261176). Owner scoping lives in the lib's SQL (client_id = the
// signed-in customer's CRM id); another owner's entry is
// indistinguishable from a missing one (404).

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

  try {
    const allergy = await withPg((client) =>
      updatePetAllergy(client, { clientId: identity.crmCustomerId! }, id, patch),
    )
    if (allergy === undefined) {
      return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
    }
    if (!allergy) {
      return NextResponse.json({ error: "Allergy entry not found." }, { status: 404 })
    }
    return NextResponse.json({ allergy })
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
      deletePetAllergy(client, { clientId: identity.crmCustomerId! }, id),
    )
    if (deleted === undefined) {
      return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
    }
    if (!deleted) {
      return NextResponse.json({ error: "Allergy entry not found." }, { status: 404 })
    }
    return NextResponse.json({ success: true })
  } catch {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
}
