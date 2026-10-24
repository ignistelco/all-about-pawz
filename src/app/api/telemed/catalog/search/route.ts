import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTelemedVet, rxSessionUser } from "@/lib/telemedicine/patients"
import { searchSellableCatalog } from "@/lib/telemedicine/recommendations"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §22.3 — the vet's product picker for recommendations:
// sellable marketplace catalog items by name (name, brand, live
// RETAIL price, PDP slug). Vet-actor only — this is a clinical
// surface's search, not a public catalog endpoint (the shop's own
// search serves the public).

export async function GET(req: NextRequest) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const q = (req.nextUrl.searchParams.get("q") || "").trim()
  if (q.length < 2) {
    return NextResponse.json({ results: [] })
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const results = await searchSellableCatalog(client, q)
    return { kind: "ok" as const, results }
  })
  if (!result) {
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 },
    )
  }
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { error: "This account is not a telemedicine veterinarian." },
      { status: 403 },
    )
  }
  return NextResponse.json({ results: result.results })
}
