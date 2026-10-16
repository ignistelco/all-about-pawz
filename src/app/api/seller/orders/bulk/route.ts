import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"

export const dynamic = "force-dynamic"

async function authedEmail(): Promise<string | null> {
  const store = await cookies()
  const payload = verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value)
  return payload ? ((payload as any).email || "") : null
}

// POST /api/seller/orders/bulk — bulk acknowledge / bulk ship.
// Body: { ids: string[], action: "acknowledge" | "ship" }
// Sets fulfillment_status on the seller's own orders only.
export async function POST(req: NextRequest) {
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })

    const body = await req.json().catch(() => ({}))
    const ids: string[] = Array.isArray(body.ids) ? body.ids.filter((x: any) => typeof x === "string" && x) : []
    const action = body.action === "ship" ? "ship" : body.action === "acknowledge" ? "acknowledge" : null
    if (!ids.length || !action) {
      return NextResponse.json({ error: "Provide ids[] and action ('acknowledge' | 'ship')" }, { status: 400 })
    }
    const newStatus = action === "acknowledge" ? "acknowledged" : "shipped"
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sr = await c.query(
        `SELECT id FROM public.sellers WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1`,
        [tenant, email]
      )
      const sellerId = sr.rows[0]?.id
      if (!sellerId) return { error: "Seller not found", status: 404 }

      const r = await c.query(
        `UPDATE public.commerce_orders
            SET fulfillment_status = $1,
                metadata = CASE WHEN $1 = 'shipped'
                                THEN COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
                                       'shipped_at', now()::text,
                                       'shipped_by', 'seller')
                                ELSE metadata END,
                updated_at = now()
          WHERE id::text = ANY($2::text[])
            AND metadata->>'seller_id' = $3`,
        [newStatus, ids, String(sellerId)]
      )
      return { updated: r.rowCount ?? 0, action, status: newStatus }
    })

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error)
      return NextResponse.json({ error: (out as any).error }, { status: (out as any).status || 500 })
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Bulk update failed" },
      { status: 500 }
    )
  }
}
