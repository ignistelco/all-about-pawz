import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  auditPatientRecordView,
  getVetPatientDetail,
  isUuid,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/patients"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §3.3 — one patient's detail for the attending vet:
// profile (3.3.1), vaccinations (3.3.2), the prescription record
// and the current medication list (3.3.3), the allergy record
// (3.3.4), history (3.3.5), the VCPR records, and the insurance block — Sunny's
// ruling (2026-10-14): if a customer has insurance, the vet is
// entitled to know it and see it; the block shows the coverage as
// recorded on the pet's insurance claims, the only customer-insurance
// record that exists. Access requires a real clinical link to the
// pet; without one the answer is 404, indistinguishable from a pet
// that doesn't exist. A successful read appends the
// patient.record_viewed disclosure row (the trail's materialization
// rule).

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
    const detail = await getVetPatientDetail(client, vet, petId)
    if (!detail) return { kind: "not_found" as const }
    await auditPatientRecordView(
      client,
      vet,
      user?.authUserId ?? null,
      req,
      petId,
      "patient_detail",
    )
    return { kind: "ok" as const, detail }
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
  return NextResponse.json({ patient: result.detail })
}
