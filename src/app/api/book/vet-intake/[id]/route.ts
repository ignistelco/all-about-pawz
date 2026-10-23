import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/book/vet-intake/[id] — the §19 book form's half of the
// Journey L20 carry. The public /book/vet/book stepper files its
// intake as a clinical.vet_leads row and its step-8 door carries the
// lead id into the portal book form; this read hands that form the
// traveler's OWN intake (pet + the composed workup) so the consult
// opens with the story already told instead of a blank form.
//
// The lead was filed publicly, so possession of the id is not enough:
// the read requires a session AND the lead's owner_email must match
// the signed-in account's email — the same identity stitching My
// Orders runs on (Journey L8). A mismatch answers 404, exactly like a
// lead that doesn't exist: nothing about anyone else's intake leaks.
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id || "")) {
    return NextResponse.json({ error: "Intake not found." }, { status: 404 })
  }
  const { user, identity } = await telemedSession()
  if (!identity || !user?.email) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const rows = await pgQuery<{
    id: string
    owner_email: string | null
    pet_name: string | null
    pet_species: string | null
    symptoms_summary: string | null
    urgency: string | null
  }>(
    `SELECT id, owner_email, pet_name, pet_species, symptoms_summary, urgency
       FROM clinical.vet_leads
      WHERE id = $1::uuid
      LIMIT 1`,
    [id],
  ).catch(() => [])
  const lead = rows[0]
  const ownerEmail = (lead?.owner_email || "").trim().toLowerCase()
  if (!lead || !ownerEmail || ownerEmail !== String(user.email).trim().toLowerCase()) {
    return NextResponse.json({ error: "Intake not found." }, { status: 404 })
  }
  return NextResponse.json({
    intake: {
      id: String(lead.id),
      petName: lead.pet_name,
      petSpecies: lead.pet_species,
      symptomsSummary: lead.symptoms_summary,
      urgency: lead.urgency,
    },
  })
}
