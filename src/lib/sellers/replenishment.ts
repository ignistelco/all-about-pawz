// ---------------------------------------------------------------------------
// sellers/replenishment.ts — the producer leg for tree §3.4.
//
// The replenishment surface (inventory/replenishment) reads
// seller_replenishment_recommendations, but nothing ever wrote a row:
// no job, no route, no computation. This is that writer.
//
// The rule is the platform's own, not an invented forecast: the
// low-stock derivation used by inventory/overview and inventory/
// low-stock flags a SKU when available ≤ LOW_STOCK_THRESHOLD (5). A
// flagged SKU gets an open recommendation to restock to the first
// level above the threshold (threshold + 1), i.e. recommended_qty =
// (threshold + 1) − available. forecast_demand stays NULL — the
// platform records no demand/velocity series for a seller's SKUs, so
// there is no honest number to put there; the reader renders it as
// "—" and the reason states the rule that fired.
//
// Lifecycle: recomputation is idempotent per listing — an existing
// open recommendation for the listing is refreshed in place (never
// duplicated), and one whose SKU has restocked above the threshold
// is closed as 'resolved'. Triggered on read of GET /api/seller/
// inventory (failure-isolated there) and explicitly via POST
// /api/seller/inventory { action: "recompute_recommendations" }.
// ---------------------------------------------------------------------------

import type { SellerQueryFn } from "./attribution"

export type { SellerQueryFn }

export const LOW_STOCK_THRESHOLD = 5

export interface ReplenishmentResult {
  lowCount: number
  created: number
  refreshed: number
  resolved: number
}

export async function computeReplenishmentRecommendations(
  q: SellerQueryFn,
  // threshold: the seller's own low-stock threshold
  // (seller_inventory_settings, migration 20261131) when the caller
  // resolved one; absent/invalid → the platform default. §C.7.
  args: { tenantId: string; sellerId: string; threshold?: number },
): Promise<ReplenishmentResult> {
  const { tenantId, sellerId } = args
  const threshold =
    typeof args.threshold === "number" && Number.isFinite(args.threshold) && args.threshold >= 0
      ? Math.trunc(args.threshold)
      : LOW_STOCK_THRESHOLD

  const stock = await q(
    `SELECT inv.listing_id, inv.sku, inv.available
       FROM public.seller_inventory inv
      WHERE inv.tenant_id = $1 AND inv.seller_id = $2::uuid
        AND inv.available <= $3
      ORDER BY inv.available ASC`,
    [tenantId, sellerId, threshold],
  )

  const open = await q(
    `SELECT id, listing_id, sku, recommended_qty
       FROM public.seller_replenishment_recommendations
      WHERE tenant_id = $1 AND seller_id = $2::uuid AND status = 'open'`,
    [tenantId, sellerId],
  )

  const keyOf = (listingId: unknown, sku: unknown) =>
    listingId ? `listing:${String(listingId)}` : `sku:${String(sku ?? "")}`
  const openByKey = new Map<string, Record<string, unknown>>()
  for (const r of open) openByKey.set(keyOf(r.listing_id, r.sku), r)

  let created = 0
  let refreshed = 0
  const stillLow = new Set<string>()

  for (const row of stock) {
    const available = Math.max(0, Math.trunc(Number(row.available ?? 0)))
    const recommendedQty = threshold + 1 - available
    const reason =
      `Available stock is ${available}, at or below the low-stock threshold of ` +
      `${threshold}. Restock ${recommendedQty} unit${recommendedQty === 1 ? "" : "s"} ` +
      `to bring this SKU back above the threshold.`
    const key = keyOf(row.listing_id, row.sku)
    stillLow.add(key)
    const existing = openByKey.get(key)
    if (existing) {
      if (Number(existing.recommended_qty ?? 0) !== recommendedQty) {
        await q(
          `UPDATE public.seller_replenishment_recommendations
              SET recommended_qty = $1, reason = $2
            WHERE id = $3::uuid`,
          [recommendedQty, reason, String(existing.id)],
        )
        refreshed++
      }
      continue
    }
    await q(
      `INSERT INTO public.seller_replenishment_recommendations
         (tenant_id, seller_id, listing_id, sku, recommended_qty, reason,
          forecast_demand, status)
       VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6, NULL, 'open')`,
      [
        tenantId,
        sellerId,
        row.listing_id ? String(row.listing_id) : null,
        row.sku ? String(row.sku) : null,
        recommendedQty,
        reason,
      ],
    )
    created++
  }

  let resolved = 0
  for (const [key, r] of openByKey) {
    if (stillLow.has(key)) continue
    await q(
      `UPDATE public.seller_replenishment_recommendations
          SET status = 'resolved'
        WHERE id = $1::uuid`,
      [String(r.id)],
    )
    resolved++
  }

  return { lowCount: stock.length, created, refreshed, resolved }
}
