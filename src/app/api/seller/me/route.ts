import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"

export const dynamic = "force-dynamic"

// GET /api/seller/me — current seller's profile
// Resolves seller from session email, not admin-gated.
export async function GET(req: NextRequest) {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value
    const payload = verifySessionToken(token)
    if (!payload) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    }

    const email = (payload as any).email || ""
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      // Find seller by email
      const { rows } = await c.query(
        `SELECT id, seller_type, legal_name, display_name, slug, email, phone,
                website, commission_rate::float AS commission_rate, status,
                approved_at, created_at, updated_at
           FROM public.sellers
          WHERE tenant_id = $1 AND LOWER(email) = LOWER($2)
          LIMIT 1`,
        [tenant, email]
      )
      return rows[0] || null
    })

    if (!out) {
      return NextResponse.json({ error: "Seller not found" }, { status: 404 })
    }

    return NextResponse.json({ seller: out })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load seller" },
      { status: 500 }
    )
  }
}
