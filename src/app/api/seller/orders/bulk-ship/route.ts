import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import { shipSellerOrder, type BulkShipResult } from "@/lib/sellers/bulk-ship"
import { operationsPaused, PAUSED_ERROR } from "@/app/api/seller/orders/paused"
import { sellerSectionGuard } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic"

async function authedEmail(): Promise<string | null> {
  const store = await cookies()
  const payload = verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value)
  return payload ? ((payload as any).email || "") : null
}

// POST /api/seller/orders/bulk-ship — bulk shipping over the seller's own
// orders. Body: { ids: string[], provider?: "shippo" | "usps", weight_lb? }
//
// Each order runs the single-order label path (lib/sellers/bulk-ship.ts —
// the same machinery POST /api/admin/orders/[id]/label uses): a REAL
// carrier label is bought per order and only a real label is persisted
// and marked shipped. Results are per order — one order's failure (no
// carrier credential, no usable address, already labeled) never blocks
// or falsifies another's. This replaces the old bulk "ship" action for
// this surface, which flipped fulfillment_status to shipped with no
// label, no tracking, and no carrier involved.
export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("orders");
  if (denied) return denied;
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })

    const body = await req.json().catch(() => ({}))
    const rawIds: unknown[] = Array.isArray(body.ids) ? body.ids : []
    const ids: string[] = [
      ...new Set(rawIds.filter((x): x is string => typeof x === "string" && x.length > 0)),
    ]
    if (!ids.length) {
      return NextResponse.json({ error: "Provide ids[] of orders to ship" }, { status: 400 })
    }
    if (ids.length > 50) {
      return NextResponse.json({ error: "Bulk ship is limited to 50 orders per batch" }, { status: 400 })
    }
    const provider =
      body.provider === "usps" || body.provider === "shippo" ? body.provider : undefined
    const weightLb = Number(body.weight_lb) || undefined
    const tenant = TENANT_ID()

    const resolved = await withPg(async (c) => {
      const sr = await c.query(
        `SELECT id FROM public.sellers WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1`,
        [tenant, email]
      )
      return sr.rows[0]?.id
        ? { sellerId: String(sr.rows[0].id) }
        : { missing: true as const }
    })
    if (!resolved) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ("missing" in resolved) return NextResponse.json({ error: "Seller not found" }, { status: 404 })
    const sellerId = resolved.sellerId

    // E.8: label purchases are fulfillment — refused while paused, for
    // the whole batch, before any carrier is charged.
    const paused = await withPg((c) => operationsPaused(c, sellerId))
    if (paused) return NextResponse.json({ error: PAUSED_ERROR }, { status: 409 })

    const results: BulkShipResult[] = []
    for (const id of ids) {
      const r = await withPg((c) =>
        shipSellerOrder(c, { tenant, sellerId, orderId: id, provider, weightLb })
      )
      results.push(
        r ?? { id, ok: false as const, error: "db_unavailable", message: "Database unavailable — nothing was saved for this order." }
      )
    }

    return NextResponse.json({
      results,
      shipped: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
    })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Bulk ship failed" },
      { status: 500 }
    )
  }
}
