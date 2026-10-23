import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"

export const dynamic = "force-dynamic"

const PAGE = 50

// In-store = stocked on our shelves. Stock truth is the movement ledger
// (erp_inventory_movements): quantities are stored positive and direction
// lives in movement_type — reads subtract the outbound types
// ('sale','damage','scrap','ship'). erp_inventory_balances has NO live
// writer and zero rows for the master tenant; the old GET read on_hand
// from it, so every stocked product showed 0 forever.
// Dropship = the supplier ships it; we hold no stock.
export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("inventory", "read")
  if (denied) return denied
  const sp = req.nextUrl.searchParams
  const tab = sp.get("tab") === "dropship" ? "dropship" : "instore"
  const q = (sp.get("q") || "").trim()
  const page = Math.max(0, Number(sp.get("page") || 0) || 0)
  const tenant = resolveTenantId(req)
  const warehouseParam = (sp.get("warehouse_id") || "").trim()

  const out = await withPg(async (c) => {
    // "In store" membership: flagged in_store (the Stock-in-store action)
    // OR stocked in fact — the product has movement-ledger history. The
    // opening stock load wrote 'opening' movements for the 1,526 shelf
    // products without setting the metadata flag, so a flag-only filter
    // showed an empty store while the ledger held the real stock.
    const counts = (
      await c.query(
        `SELECT
           count(*) FILTER (WHERE p.metadata->>'fulfillment_type' = 'in_store'
                              OR p.id IN (SELECT s.product_id FROM public.erp_product_skus s
                                           JOIN public.erp_inventory_movements m
                                             ON m.sku_id = s.id AND m.tenant_id = s.tenant_id
                                          WHERE s.tenant_id = $1))::int AS instore,
           count(*) FILTER (WHERE p.metadata->>'fulfillment_type' = 'supplier_dropship' AND p.is_active)::int AS dropship
         FROM public.erp_products p WHERE p.tenant_id = $1`,
        [tenant],
      )
    ).rows[0]
    const like = `%${q.replace(/[%_]/g, "")}%`

    if (tab === "instore") {
      // Per-location stock (20261021): quantities derive from
      // erp_stock_levels (the movement-ledger view) scoped to ONE
      // warehouse — the caller's warehouse_id, defaulting to the
      // tenant's MAIN. Every movement resolves to MAIN today, so the
      // default numbers match the old global derivation exactly.
      const whRow = (
        await c.query(
          `SELECT id FROM public.erp_warehouses
            WHERE tenant_id = $1 AND is_active AND ($2 = '' OR id::text = $2)
            ORDER BY (code = 'MAIN') DESC, created_at LIMIT 1`,
          [tenant, warehouseParam],
        )
      ).rows[0]
      const whId = whRow?.id ?? null
      const { rows } = await c.query(
        `SELECT p.id AS product_id, s.id AS sku_id, s.sku, p.name, p.brand, s.unit_price::float AS unit_price,
                COALESCE(mv.on_hand, 0)::float AS on_hand,
                COALESCE(mv.reserved, 0)::float AS reserved,
                p.reorder_point::float AS reorder_point,
                p.metadata->>'supplier_product_type' AS type,
                mv.bin_locations AS bin_locations,
                cat.catalog_item_id, cat.slug, cat.image, cat.media, cat.seller_id, cat.seller_name
           FROM public.erp_products p
           JOIN public.erp_product_skus s ON s.product_id = p.id AND s.tenant_id = p.tenant_id
           LEFT JOIN LATERAL (
             SELECT SUM(sl.on_hand) AS on_hand, SUM(sl.reserved) AS reserved,
                    string_agg(DISTINCT loc.code, ', ' ORDER BY loc.code)
                      FILTER (WHERE sl.on_hand <> 0) AS bin_locations
               FROM public.erp_stock_levels sl
               LEFT JOIN public.erp_warehouse_locations loc
                 ON loc.id = sl.location_id AND loc.tenant_id = sl.tenant_id
              WHERE sl.sku_id = s.id AND sl.tenant_id = s.tenant_id
                AND sl.warehouse_id = $3::uuid
           ) mv ON true
           LEFT JOIN LATERAL (
             SELECT ci.id AS catalog_item_id,
                    ci.metadata->>'slug' AS slug,
                    ci.metadata->>'seller_id' AS seller_id,
                    (SELECT s2.display_name FROM public.sellers s2
                      WHERE s2.id::text = ci.metadata->>'seller_id') AS seller_name,
                    (SELECT m.url FROM public.commerce_product_media m
                      WHERE m.catalog_item_id = ci.id
                      ORDER BY m.is_primary DESC, m.sort_order ASC NULLS LAST LIMIT 1) AS image,
                    COALESCE(jsonb_agg(jsonb_build_object(
                      'id', m.id, 'url', m.url, 'altText', m.alt_text,
                      'sortOrder', m.sort_order, 'isPrimary', m.is_primary)
                      ORDER BY m.is_primary DESC, m.sort_order ASC NULLS LAST)
                      FILTER (WHERE m.id IS NOT NULL), '[]'::jsonb) AS media
               FROM public.commerce_catalog_items ci
               LEFT JOIN public.commerce_product_media m ON m.catalog_item_id = ci.id
              WHERE ci.sku_id = s.id AND ci.tenant_id = s.tenant_id
              GROUP BY ci.id
              LIMIT 1
           ) cat ON true
          WHERE p.tenant_id = $1
            AND (p.metadata->>'fulfillment_type' = 'in_store' OR mv.on_hand IS NOT NULL)
            AND ($2 = '%%' OR p.name ILIKE $2 OR s.sku ILIKE $2 OR p.brand ILIKE $2
              OR EXISTS (SELECT 1 FROM public.commerce_catalog_items ci2
                           JOIN public.sellers sel ON sel.id::text = ci2.metadata->>'seller_id'
                          WHERE ci2.sku_id = s.id AND ci2.tenant_id = p.tenant_id
                            AND sel.display_name ILIKE $2))
          ORDER BY p.name LIMIT ${PAGE} OFFSET ${page * PAGE}`,
        [tenant, like, whId],
      )
      const total = (
        await c.query(
          `SELECT count(*)::int AS n
             FROM public.erp_products p
             JOIN public.erp_product_skus s ON s.product_id = p.id AND s.tenant_id = p.tenant_id
             LEFT JOIN LATERAL (
               SELECT SUM(sl.on_hand) AS on_hand
                 FROM public.erp_stock_levels sl
                WHERE sl.sku_id = s.id AND sl.tenant_id = s.tenant_id AND sl.warehouse_id = $3::uuid
             ) mv ON true
            WHERE p.tenant_id = $1
              AND (p.metadata->>'fulfillment_type' = 'in_store' OR mv.on_hand IS NOT NULL)
              AND ($2 = '%%' OR p.name ILIKE $2 OR s.sku ILIKE $2 OR p.brand ILIKE $2
              OR EXISTS (SELECT 1 FROM public.commerce_catalog_items ci2
                           JOIN public.sellers sel ON sel.id::text = ci2.metadata->>'seller_id'
                          WHERE ci2.sku_id = s.id AND ci2.tenant_id = p.tenant_id
                            AND sel.display_name ILIKE $2))`,
          [tenant, like, whId],
        )
      ).rows[0]?.n ?? rows.length
      // Bin locations are real erp_warehouse_locations codes now
      // (the bins holding nonzero stock for that SKU at this warehouse). per-location/bin stock
      // does not exist in the movements model (single MAIN warehouse), so
      // the column reads null and the UI shows '—' until the per-location
      // stock build lands (Sunny's decision, flagged in B.2.4).
      return { counts, rows, warehouseId: whId, total }
    }

    const { rows } = await c.query(
      `SELECT p.id AS product_id, s.id AS sku_id, s.sku, p.name, p.brand, s.unit_price::float AS unit_price,
              s.standard_cost::float AS cost, 'Supplier direct' AS supplier, p.metadata->>'supplier_product_type' AS type,
              cat.catalog_item_id, cat.slug, cat.image, cat.media, cat.seller_id, cat.seller_name
         FROM public.erp_products p
         JOIN public.erp_product_skus s ON s.product_id = p.id AND s.tenant_id = p.tenant_id
         LEFT JOIN LATERAL (
           SELECT ci.id AS catalog_item_id,
                  ci.metadata->>'slug' AS slug,
                    ci.metadata->>'seller_id' AS seller_id,
                    (SELECT s2.display_name FROM public.sellers s2
                      WHERE s2.id::text = ci.metadata->>'seller_id') AS seller_name,
                  (SELECT m.url FROM public.commerce_product_media m
                    WHERE m.catalog_item_id = ci.id
                    ORDER BY m.is_primary DESC, m.sort_order ASC NULLS LAST LIMIT 1) AS image,
                  COALESCE(jsonb_agg(jsonb_build_object(
                    'id', m.id, 'url', m.url, 'altText', m.alt_text,
                    'sortOrder', m.sort_order, 'isPrimary', m.is_primary)
                    ORDER BY m.is_primary DESC, m.sort_order ASC NULLS LAST)
                    FILTER (WHERE m.id IS NOT NULL), '[]'::jsonb) AS media
             FROM public.commerce_catalog_items ci
             LEFT JOIN public.commerce_product_media m ON m.catalog_item_id = ci.id
            WHERE ci.sku_id = s.id AND ci.tenant_id = s.tenant_id
            GROUP BY ci.id
            LIMIT 1
         ) cat ON true
        WHERE p.tenant_id = $1 AND p.metadata->>'fulfillment_type' = 'supplier_dropship' AND p.is_active
          AND ($2 = '%%' OR p.name ILIKE $2 OR s.sku ILIKE $2 OR p.brand ILIKE $2
              OR EXISTS (SELECT 1 FROM public.commerce_catalog_items ci2
                           JOIN public.sellers sel ON sel.id::text = ci2.metadata->>'seller_id'
                          WHERE ci2.sku_id = s.id AND ci2.tenant_id = p.tenant_id
                            AND sel.display_name ILIKE $2))
        ORDER BY p.name LIMIT ${PAGE} OFFSET ${page * PAGE}`,
      [tenant, like],
    )
    const dropshipTotal = (
      await c.query(
        `SELECT count(*)::int AS n
           FROM public.erp_products p
           JOIN public.erp_product_skus s ON s.product_id = p.id AND s.tenant_id = p.tenant_id
          WHERE p.tenant_id = $1 AND p.metadata->>'fulfillment_type' = 'supplier_dropship' AND p.is_active
            AND ($2 = '%%' OR p.name ILIKE $2 OR s.sku ILIKE $2 OR p.brand ILIKE $2
              OR EXISTS (SELECT 1 FROM public.commerce_catalog_items ci2
                           JOIN public.sellers sel ON sel.id::text = ci2.metadata->>'seller_id'
                          WHERE ci2.sku_id = s.id AND ci2.tenant_id = p.tenant_id
                            AND sel.display_name ILIKE $2))`,
        [tenant, like],
      )
    ).rows[0]?.n ?? rows.length
    return { counts, rows, total: dropshipTotal }
  })
  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  return NextResponse.json({ tab, page, pageSize: PAGE, ...out })
}

export async function POST(req: NextRequest) {
  const denied = await requireModuleApi("inventory", "write")
  if (denied) return denied
  const b = await req.json().catch(() => ({}))
  const tenant = resolveTenantId(req)
  const num = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null)

  const result = await withPg(async (c) => {
    if (b.action === "add_in_store") {
      const r = await c.query(
        `UPDATE public.erp_products SET metadata = jsonb_set(metadata, '{fulfillment_type}', '"in_store"'), updated_at = now()
          WHERE tenant_id = $1 AND id = $2 RETURNING id`,
        [tenant, b.productId],
      )
      return r.rowCount ? { ok: true } : { error: "Product not found" }
    }
    if (b.action === "make_dropship") {
      const r = await c.query(
        `UPDATE public.erp_products SET metadata = jsonb_set(metadata, '{fulfillment_type}', '"supplier_dropship"'), updated_at = now()
          WHERE tenant_id = $1 AND id = $2 AND metadata ? 'supplier_id' RETURNING id`,
        [tenant, b.productId],
      )
      return r.rowCount ? { ok: true } : { error: "Only supplier products can return to dropship" }
    }
    if (b.action === "set_stock") {
      // Set stock = a count correction against the movement ledger (the
      // ONLY stock system: POS, catalog, and exports all derive from it).
      // The old body upserted erp_inventory_balances — a table nothing
      // else reads — so the edit appeared to save and changed nothing
      // anywhere stock is actually shown. Now: compute the derived
      // on-hand, write ONE movement for the delta (positive delta as
      // 'count_adjustment'; negative delta as a positive-quantity removal
      // under 'sale', the adjustInventory convention — movements.quantity
      // has CHECK > 0 and direction lives in movement_type).
      const onHand = num(b.onHand)
      const reorder = b.reorderPoint === undefined ? undefined : num(b.reorderPoint)
      if (onHand === null || reorder === null) return { error: "Quantities must be 0 or more" }
      const sku = (await c.query(`SELECT id, product_id FROM public.erp_product_skus WHERE tenant_id = $1 AND id = $2`, [tenant, b.skuId])).rows[0]
      if (!sku) return { error: "SKU not found" }
      const wh = (await c.query(
        `SELECT id FROM public.erp_warehouses
          WHERE tenant_id = $1 AND is_active AND ($2::text IS NULL OR id::text = $2)
          ORDER BY (code = 'MAIN') DESC, created_at LIMIT 1`,
        [tenant, b.warehouseId ? String(b.warehouseId) : null],
      )).rows[0]
      if (!wh) return { error: "No active warehouse for this tenant" }
      const whBin = (await c.query(
        `SELECT id FROM public.erp_warehouse_locations
          WHERE tenant_id = $1 AND warehouse_id = $2 AND code = 'DEFAULT' AND is_active LIMIT 1`,
        [tenant, wh.id],
      )).rows[0]
      await c.query("BEGIN")
      try {
        const cur = (await c.query(
          `SELECT COALESCE(SUM(on_hand), 0)::float AS qty
             FROM public.erp_stock_levels
            WHERE tenant_id = $1 AND sku_id = $2 AND warehouse_id = $3`,
          [tenant, sku.id, wh.id],
        )).rows[0]
        const delta = Math.round((onHand - Number(cur?.qty || 0)) * 1000) / 1000
        if (delta !== 0) {
          const removal = delta < 0
          await c.query(
            `INSERT INTO public.erp_inventory_movements
               (tenant_id, movement_type, sku_id, warehouse_id, from_location_id, to_location_id, quantity, unit_cost, source_type, reason, occurred_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 'admin', $8, now())`,
            [
              tenant,
              removal ? "sale" : "count_adjustment",
              sku.id, wh.id,
              removal ? (whBin?.id ?? null) : null,
              removal ? null : (whBin?.id ?? null),
              Math.abs(delta),
              removal
                ? "Stock count correction (set_stock): negative count_adjustment recorded as a sale-type removal — quantity is always positive, direction lives in movement_type"
                : "Stock count correction (set_stock)",
            ],
          )
        }
        await c.query(
          `SELECT public.erp_rebuild_stock_balances($1::uuid, $2::uuid, $3::uuid)`,
          [tenant, sku.id, wh.id],
        ).catch(() => null)
        if (reorder !== undefined) {
          await c.query(`UPDATE public.erp_products SET reorder_point = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2`, [tenant, sku.product_id, reorder])
        }
        await c.query("COMMIT")
      } catch (e) {
        await c.query("ROLLBACK")
        throw e
      }
      return { ok: true }
    }
    return { error: "Unknown action" }
  })
  if (!result) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  return NextResponse.json(result, { status: "error" in result ? 400 : 200 })
}
