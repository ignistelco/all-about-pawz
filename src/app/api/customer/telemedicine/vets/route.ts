import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { listTelemedVets, MASTER_TENANT } from "@/lib/telemedicine/customer"
import { getConsultFeeCents } from "@/lib/telemedicine/pricing"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/customer/telemedicine/vets — the telemedicine provider roster
// (veterinarians): the vets a customer can BOOK. An empty array is an
// honest answer (no vet has onboarded yet) — the booking surface funnels
// to "Request a doc" in that case; it never invents a provider.
// consultFeeCents rides along: the admin-set consult fee in force for a
// new booking (telemedicine/pricing.ts) — the same value booking stamps
// onto the session record, so the price shown before booking is the
// price on the record after it. No second source.
export async function GET() {
  const { user } = await telemedSession()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const data = await withPg(async (client) => {
    const [vets, consultFeeCents] = await Promise.all([
      listTelemedVets(client),
      getConsultFeeCents(client, MASTER_TENANT()),
    ])
    return { vets, consultFeeCents }
  })
  return NextResponse.json({
    vets: data?.vets ?? [],
    consultFeeCents: data?.consultFeeCents ?? null,
  })
}
