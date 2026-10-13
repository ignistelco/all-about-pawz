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
      const { rows } = await c.query(
        `SELECT p.id AS product_id, s.id AS sku_id, s.sku, p.name, p.brand, s.unit_price::float AS unit_price,
                COALESCE(mv.on_hand, 0)::float AS on_hand,
                COALESCE(mv.reserved, 0)::float AS reserved,
                p.reorder_point::float AS reorder_point,
                p.metadata->>'supplier_product_type' AS type,
                NULL::text AS bin_locations
           FROM public.erp_products p
           JOIN public.erp_product_skus s ON s.product_id = p.id AND s.tenant_id = p.tenant_id
           LEFT JOIN LATERAL (
             SELECT
               SUM(CASE WHEN movement_type IN ('sale','damage','scrap','ship') THEN -quantity ELSE quantity END) AS on_hand,
               SUM(CASE WHEN movement_type = 'reservation' THEN quantity
                        WHEN movement_type = 'reservation_release' THEN -quantity ELSE 0 END) AS reserved
             FROM public.erp_inventory_movements
            WHERE sku_id = s.id AND tenant_id = p.tenant_id
           ) mv ON true
          WHERE p.tenant_id = $1
            AND (p.metadata->>'fulfillment_type' = 'in_store' OR mv.on_hand IS NOT NULL)
            AND ($2 = '%%' OR p.name ILIKE $2 OR s.sku ILIKE $2)
          ORDER BY p.name LIMIT ${PAGE} OFFSET ${page * PAGE}`,
        [tenant, like],
      )
      // Bin locations were a balances-table field; per-location/bin stock
      // does not exist in the movements model (single MAIN warehouse), so
      // the column reads null and the UI shows '—' until the per-location
      // stock build lands (Sunny's decision, flagged in B.2.4).
      return { counts, rows }
    }

    const { rows } = await c.query(
      `SELECT p.id AS product_id, s.sku, p.name, p.brand, s.unit_price::float AS unit_price,
              s.standard_cost::float AS cost, v.name AS supplier, p.metadata->>'supplier_product_type' AS type
         FROM public.erp_products p
         JOIN public.erp_product_skus s ON s.product_id = p.id AND s.tenant_id = p.tenant_id
         LEFT JOIN public.vendors v ON v.id::text = p.metadata->>'supplier_id'
        WHERE p.tenant_id = $1 AND p.metadata->>'fulfillment_type' = 'supplier_dropship' AND p.is_active
          AND ($2 = '%%' OR p.name ILIKE $2 OR s.sku ILIKE $2)
        ORDER BY p.name LIMIT ${PAGE} OFFSET ${page * PAGE}`,
      [tenant, like],
    )
    return { counts, rows }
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
      const wh = (await c.query(`SELECT id FROM public.erp_warehouses WHERE tenant_id = $1 AND is_active ORDER BY code = 'MAIN' DESC LIMIT 1`, [tenant])).rows[0]
      if (!wh) return { error: "No active warehouse for this tenant" }
      await c.query("BEGIN")
      try {
        const cur = (await c.query(
          `SELECT COALESCE(SUM(CASE WHEN movement_type IN ('sale','damage','scrap','ship') THEN -quantity ELSE quantity END), 0)::float AS qty
             FROM public.erp_inventory_movements WHERE tenant_id = $1 AND sku_id = $2`,
          [tenant, sku.id],
        )).rows[0]
        const delta = Math.round((onHand - Number(cur?.qty || 0)) * 1000) / 1000
        if (delta !== 0) {
          const removal = delta < 0
          await c.query(
            `INSERT INTO public.erp_inventory_movements
               (tenant_id, movement_type, sku_id, warehouse_id, quantity, unit_cost, source_type, reason, occurred_at)
             VALUES ($1, $2, $3, $4, $5, 0, 'admin', $6, now())`,
            [
              tenant,
              removal ? "sale" : "count_adjustment",
              sku.id, wh.id, Math.abs(delta),
              removal
                ? "Stock count correction (set_stock): negative count_adjustment recorded as a sale-type removal — quantity is always positive, direction lives in movement_type"
                : "Stock count correction (set_stock)",
            ],
          )
        }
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
