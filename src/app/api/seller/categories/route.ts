import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import { listPublishedTaxonomy } from "@/lib/sellers/taxonomy"
import { sellerSectionGuard } from "@/lib/sellers/api-context"

export const dynamic = "force-dynamic"

// GET /api/seller/categories — the published taxonomy tree a seller files
// a product under. Same store the public shop renders its category pages
// from (taxonomy_nodes): picking a node here is what makes the product
// appear on that node's shop page.
export async function GET(_req: NextRequest) {
  const denied = await sellerSectionGuard("catalog")
  if (denied) return denied
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value
    const payload = verifySessionToken(token)
    if (!payload) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    }
    const out = await withPg(async (c) => ({
      categories: await listPublishedTaxonomy(c as any),
    }))
    if (!out) {
      return NextResponse.json(
        { error: "Database unavailable" },
        { status: 503 },
      )
    }
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: "Failed to load categories" },
      { status: 500 },
    )
  }
}
