import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { telemedSession } from "@/lib/telemedicine/session"
import { listRecommendationsForOwner } from "@/lib/telemedicine/recommendations"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §22.3 — the owner's side of vet-recommended OTC &
// diet products (clinical.vet_product_recommendations, migration
// 20261177): what their vets recommended for their pets, with the
// product's live name, brand, RETAIL price, and PDP slug read from
// the commerce tables at read time. Owner-scoped in SQL by
// client_id — the §3.3.3 medications discipline.

export async function GET() {
  const { identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  if (!identity.crmCustomerId) {
    return NextResponse.json({ recommendations: [] })
  }
  try {
    const payload = await withPg(async (client) => {
      const recommendations = await listRecommendationsForOwner(
        client,
        identity.crmCustomerId!,
      )
      return { recommendations }
    })
    if (!payload) {
      return NextResponse.json(
        { error: "Something went wrong. Please try again." },
        { status: 500 },
      )
    }
    return NextResponse.json(payload)
  } catch {
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 },
    )
  }
}
