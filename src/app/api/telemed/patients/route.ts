import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  listVetPatients,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/patients"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §3.1 — the vet's patient list. A patient is a pet tied
// to this vet by a real clinical link (their consults, a handoff they
// sent or received, a VCPR they hold, a referral they authored — the
// predicate lives in patients.ts and is enforced in SQL). The whole
// CRM is never exposed; a vet with no links gets an empty list.

export async function GET() {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const patients = await listVetPatients(client, vet)
    return { kind: "ok" as const, patients }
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
  return NextResponse.json({ patients: result.patients })
}
