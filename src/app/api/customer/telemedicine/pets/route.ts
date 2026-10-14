import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { listTelemedPets } from "@/lib/telemedicine/customer"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/customer/telemedicine/pets — the pets a consult can be booked
// for: the customer's crm_pets (the clinical registry consultation_sessions
// references) plus any shop dogs that don't have a crm_pets twin yet (the
// booking POST creates the twin when one is picked). Also returns the
// customer's saved state as the booking form's default patient state.
export async function GET() {
  const { identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const out = await withPg((client) => listTelemedPets(client, identity))
  return NextResponse.json({
    pets: out?.pets ?? [],
    shopOnlyPets: out?.shopOnlyPets ?? [],
    customerState: identity.shopState,
    hasCustomerRecord: Boolean(identity.crmCustomerId),
  })
}
