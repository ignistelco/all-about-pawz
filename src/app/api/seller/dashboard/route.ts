import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"

export const dynamic = "force-dynamic"

// GET /api/seller/dashboard — seller dashboard stats
// Returns real counts where available, zeros where tables don't exist.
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
      // Resolve seller
      const sellerRes = await c.query(
        `SELECT id, display_name, status FROM public.sellers
          WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1`,
        [tenant, email]
      )
      const seller = sellerRes.rows[0]
      if (!seller) return { error: "Seller not found", status: 404 }

      // Product count (seller's catalog items — filtered by seller_id in metadata if present)
      let productCount = 0
      try {
        const pr = await c.query(
          `SELECT count(*)::int AS c FROM public.commerce_catalog_items
            WHERE metadata->>'seller_id' = $1`,
          [seller.id]
        )
        productCount = pr.rows[0]?.c || 0
      } catch { /* table or column missing */ }

      // Order count (seller's orders)
      let orderCount = 0
      let revenueCents = 0
      try {
        const or = await c.query(
          `SELECT count(*)::int AS c, COALESCE(sum(total_cents),0)::int AS rev
             FROM public.commerce_orders
            WHERE metadata->>'seller_id' = $1`,
          [seller.id]
        )
        orderCount = or.rows[0]?.c || 0
        revenueCents = or.rows[0]?.rev || 0
      } catch { /* column missing */ }

      return {
        seller: {
          id: seller.id,
          display_name: seller.display_name,
          status: seller.status,
        },
        stats: {
          productCount,
          orderCount,
          revenueCents,
          revenue: `$${(revenueCents / 100).toFixed(2)}`,
        },
      }
    })

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    }
    if ((out as any).error) {
      return NextResponse.json(out, { status: (out as any).status || 500 })
    }

    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load dashboard" },
      { status: 500 }
    )
  }
}
