import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { listTelemedVets } from "@/lib/telemedicine/customer"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/customer/telemedicine/vets — the telemedicine provider roster
// (veterinarians): the vets a customer can BOOK. An empty array is an
// honest answer (no vet has onboarded yet) — the booking surface funnels
// to "Request a doc" in that case; it never invents a provider.
export async function GET() {
  const { user } = await telemedSession()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const vets = await withPg((client) => listTelemedVets(client))
  return NextResponse.json({ vets: vets ?? [] })
}
