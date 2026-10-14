import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  auditPatientRecordView,
  isUuid,
  listVetPatientNotes,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/patients"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §4.3 — the visit notes on one patient's record: the
// consult sessions' SOAP (the §2.6 store on consultation_sessions).
// Finalized notes are the shared record (the §19.6 packet's rule); a
// vet additionally sees their OWN unfinalized working notes. The same
// relationship gate as the patient detail applies — no clinical link,
// no notes (404). A successful read appends the patient.record_viewed
// disclosure row with the visit_notes section.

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
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const notes = await listVetPatientNotes(client, vet, petId)
    if (!notes) return { kind: "not_found" as const }
    await auditPatientRecordView(
      client,
      vet,
      user?.authUserId ?? null,
      req,
      petId,
      "visit_notes",
    )
    return { kind: "ok" as const, notes }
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
  return NextResponse.json({ notes: result.notes })
}
