import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"

export const dynamic = "force-dynamic"

// GET /api/seller/orders — seller's orders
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
    const sp = req.nextUrl.searchParams
    const status = (sp.get("status") || "").trim()

    const out = await withPg(async (c) => {
      const sellerRes = await c.query(
        `SELECT id FROM public.sellers WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1`,
        [tenant, email]
      )
      const seller = sellerRes.rows[0]
      if (!seller) return { orders: [] }

      // seller_orders carries the fulfillment record the platform keeps per
      // seller order (fraud score, lateness against the delivery promise);
      // merge its is_late flag so the Late Shipments surface reads truth
      // instead of guessing from dates.
      const { rows } = await c.query(
        `SELECT o.id,
                (ROUND((regexp_match(COALESCE(NULLIF(o.total_amount, ''), o.subtotal, ''), '[0-9]+(?:\\.[0-9]+)?'))[1]::numeric * 100))::int AS total_cents,
                o.status, o.payment_status, o.fulfillment_status,
                o.created_at, o.customer_email,
                COALESCE(so.is_late, false) AS is_late
           FROM public.commerce_orders o
           LEFT JOIN public.seller_orders so
             ON so.order_id::text = o.id::text AND so.seller_id = $1::uuid
          WHERE o.metadata->>'seller_id' = $1
            AND ($2 = '' OR o.status = $2 OR o.fulfillment_status = $2)
          ORDER BY o.created_at DESC
          LIMIT 100`,
        [seller.id, status]
      )
      return { orders: rows }
    })

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    }
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: "Failed to load orders" },
      { status: 500 }
    )
  }
}
