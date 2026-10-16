// ---------------------------------------------------------------------------
// sellers/lateness.ts — THE seller_orders.is_late producer (tree §5.3).
//
// The Late page merges COALESCE(so.is_late, false) from seller_orders into
// the seller orders read — but nothing ever computed is_late: the
// attribution writer records attribution, not lateness (its contract says
// so), and no other code touched the flag, so the Late surface (and the
// fulfillment report's late count, and the late_shipment_rate KPI
// denominator data) were permanently false/zero.
//
// This leg computes lateness from REAL records only, on the path the
// design intends — the seller orders read refreshes it before merging —
// and persists it back onto seller_orders so every other reader of the
// flag (analytics, admin activity) sees the same truth:
//
//   - The promise: the seller's own seller_delivery_promises. A leg is
//     judged against the promise that applies to it — a per-listing
//     promise (listing_id = the seller's governed listing for one of
//     the order's items) when one exists, else the seller's default
//     promise (listing_id IS NULL). Where a seller saved a promise
//     more than once (the promise writer inserts a row per save), the
//     LATEST row is the current promise. The binding deadline for an
//     order is the EARLIEST applicable promise across its lines (each
//     line's promise had to be met by the shipment). No promise on file for
//     an order → lateness cannot be judged → is_late stays false.
//     Nothing is invented: no platform default is substituted for a
//     promise the seller never made.
//   - The ship moment: the order's own stamps — metadata.shipped_at
//     (the stamp the admin ship transition writes), else
//     metadata.label_purchased_at (the seller bulk-ship label stamp),
//     else the earliest commerce_fulfillment_events row logged for
//     the order with new_status='shipped'.
//   - An order is late when it shipped after order.created_at +
//     promised_days, or when it is still unshipped (and not cancelled)
//     past that deadline. A shipped/delivered order with NO real ship
//     stamp cannot be judged and stays not-late — its lateness is
//     unknown, never guessed from updated_at (later tracking edits
//     move updated_at and would fabricate lateness).
//   - Cancelled orders are never late.
//
// The same UPDATE keeps seller_orders.status in step with the commerce
// order's real fulfillment state (the bridge row is born 'unshipped'
// and no §5.5 action ever advanced it, so the fulfillment report's
// shipped/delivered counts read a frozen snapshot): cancelled →
// 'cancelled', delivered → 'delivered', shipped → 'shipped', anything
// else stays 'unshipped'.
// ---------------------------------------------------------------------------

import type { SellerQueryFn } from "./attribution"

/**
 * Recompute is_late (and the fulfillment status mirror) for every
 * seller_orders row belonging to one seller. Returns how many rows
 * changed. Runs inside the seller orders read; callers failure-isolate
 * it — a lateness refresh must never break the orders list.
 */
export async function computeSellerOrderLateness(
  q: SellerQueryFn,
  tenantId: string,
  sellerId: string,
): Promise<number> {
  const rows = await q(
    `WITH ship_moment AS (
       SELECT o.id,
              COALESCE(
                CASE WHEN o.metadata->>'shipped_at' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'
                     THEN (o.metadata->>'shipped_at')::timestamptz END,
                CASE WHEN o.metadata->>'label_purchased_at' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'
                     THEN (o.metadata->>'label_purchased_at')::timestamptz END,
                (SELECT MIN(fe.created_at)
                   FROM public.commerce_fulfillment_events fe
                  WHERE (fe.payload::jsonb)->>'commerce_order_id' = o.id::text
                    AND fe.new_status = 'shipped')
              ) AS shipped_at,
              (SELECT MIN(applicable_days)
                 FROM (
                   SELECT COALESCE(
                     (SELECT lp.promised_days
                        FROM public.seller_delivery_promises lp
                       WHERE lp.listing_id = sl.id
                         AND lp.seller_id = $2::uuid
                         AND lp.tenant_id = $1
                       ORDER BY lp.created_at DESC LIMIT 1),
                     (SELECT dp.promised_days
                        FROM public.seller_delivery_promises dp
                       WHERE dp.listing_id IS NULL
                         AND dp.seller_id = $2::uuid
                         AND dp.tenant_id = $1
                       ORDER BY dp.created_at DESC LIMIT 1)
                   ) AS applicable_days
                   FROM public.commerce_order_items oi
                   LEFT JOIN public.commerce_catalog_items ci
                     ON ci.id::text = oi.product_id::text
                     OR ci.sku_id IN (SELECT es.id FROM public.erp_product_skus es
                                       WHERE es.product_id::text = oi.product_id::text)
                   LEFT JOIN public.seller_listings sl
                     ON sl.product_id = ci.id
                    AND sl.seller_id = $2::uuid
                    AND sl.tenant_id = $1
                  WHERE oi.order_id::text = o.id::text
                 ) per_line
                WHERE applicable_days IS NOT NULL
              ) AS promised_days
         FROM public.commerce_orders o
         JOIN public.seller_orders so0
           ON so0.order_id::text = o.id::text AND so0.seller_id = $2::uuid
        WHERE o.tenant_id = $1
     )
     UPDATE public.seller_orders so
        SET is_late = computed.is_late,
            status = computed.mirror_status,
            updated_at = now()
       FROM (
         SELECT so2.id,
                CASE
                  WHEN COALESCE(LOWER(o.status), '') = 'cancelled'
                    OR COALESCE(LOWER(o.fulfillment_status), '') = 'cancelled'
                  THEN false
                  WHEN sm.promised_days IS NULL THEN false
                  WHEN sm.shipped_at IS NOT NULL
                  THEN sm.shipped_at > o.created_at + (sm.promised_days || ' days')::interval
                  WHEN COALESCE(LOWER(o.fulfillment_status), '') IN
                       ('shipped', 'delivered', 'fulfilled', 'complete', 'completed')
                  THEN false
                  ELSE now() > o.created_at + (sm.promised_days || ' days')::interval
                END AS is_late,
                CASE
                  WHEN COALESCE(LOWER(o.status), '') = 'cancelled'
                    OR COALESCE(LOWER(o.fulfillment_status), '') = 'cancelled'
                  THEN 'cancelled'
                  WHEN COALESCE(LOWER(o.fulfillment_status), '') = 'delivered'
                  THEN 'delivered'
                  WHEN COALESCE(LOWER(o.fulfillment_status), '') = 'shipped'
                  THEN 'shipped'
                  ELSE 'unshipped'
                END AS mirror_status
           FROM public.seller_orders so2
           JOIN public.commerce_orders o ON o.id::text = so2.order_id::text
           JOIN ship_moment sm ON sm.id = o.id
          WHERE so2.tenant_id = $1 AND so2.seller_id = $2::uuid
       ) computed
      WHERE so.id = computed.id
        AND (so.is_late IS DISTINCT FROM computed.is_late
             OR so.status IS DISTINCT FROM computed.mirror_status)
      RETURNING so.id`,
    [tenantId, sellerId],
  )
  return rows.length
}
