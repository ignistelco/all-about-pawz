import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"

export const dynamic = "force-dynamic"

const PAGE = 50

// In-store = stocked on our shelves (counted in erp_inventory_balances).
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
    const counts = (
      await c.query(
        `SELECT
           count(*) FILTER (WHERE metadata->>'fulfillment_type' = 'in_store')::int AS instore,
           count(*) FILTER (WHERE metadata->>'fulfillment_type' = 'supplier_dropship' AND is_active)::int AS dropship
         FROM public.erp_products WHERE tenant_id = $1`,
        [tenant],
      )
    ).rows[0]
    const like = `%${q.replace(/[%_]/g, "")}%`

    if (tab === "instore") {
      const { rows } = await c.query(
        `SELECT p.id AS product_id, s.id AS sku_id, s.sku, p.name, p.brand, s.unit_price::float AS unit_price,
                COALESCE(sum(b.on_hand),0)::float AS on_hand, COALESCE(sum(b.reserved),0)::float AS reserved,
                p.reorder_point::float AS reorder_point,
                p.metadata->>'supplier_product_type' AS type,
                string_agg(DISTINCT l.code, ', ') AS bin_locations
           FROM public.erp_products p
           JOIN public.erp_product_skus s ON s.product_id = p.id AND s.tenant_id = p.tenant_id
           LEFT JOIN public.erp_inventory_balances b ON b.sku_id = s.id
           LEFT JOIN public.erp_warehouse_locations l ON l.id = b.location_id
          WHERE p.tenant_id = $1 AND p.metadata->>'fulfillment_type' = 'in_store'
            AND ($2 = '%%' OR p.name ILIKE $2 OR s.sku ILIKE $2)
          GROUP BY p.id, s.id
          ORDER BY p.name LIMIT ${PAGE} OFFSET ${page * PAGE}`,
        [tenant, like],
      )
      // bin_location text column is added by a later migration; read it defensively
      // so the page keeps working before/after the ALTER TABLE runs.
      let textBins: Record<string, string> = {}
      try {
        const br = await c.query(
          `SELECT sku_id::text AS sku_id, string_agg(DISTINCT bin_location, ', ') AS bins
             FROM public.erp_inventory_balances
            WHERE tenant_id = $1 AND bin_location IS NOT NULL AND bin_location <> ''
            GROUP BY sku_id`,
          [tenant],
        )
        for (const r of br.rows) textBins[r.sku_id] = r.bins
      } catch { /* column not yet migrated — location codes above still show */ }
      for (const r of rows) {
        const tb = textBins[r.sku_id]
        if (tb) r.bin_locations = [r.bin_locations, tb].filter(Boolean).join(', ')
      }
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
      const onHand = num(b.onHand)
      const reorder = b.reorderPoint === undefined ? undefined : num(b.reorderPoint)
      if (onHand === null || reorder === null) return { error: "Quantities must be 0 or more" }
      const sku = (await c.query(`SELECT id, product_id FROM public.erp_product_skus WHERE tenant_id = $1 AND id = $2`, [tenant, b.skuId])).rows[0]
      if (!sku) return { error: "SKU not found" }
      const wh = (await c.query(`SELECT id FROM public.erp_warehouses WHERE tenant_id = $1 AND is_active ORDER BY code = 'MAIN' DESC LIMIT 1`, [tenant])).rows[0]
      if (!wh) return { error: "No active warehouse for this tenant" }
      const loc =
        (await c.query(`SELECT id FROM public.erp_warehouse_locations WHERE tenant_id = $1 AND warehouse_id = $2 AND code = 'FLOOR'`, [tenant, wh.id])).rows[0] ||
        (await c.query(
          `INSERT INTO public.erp_warehouse_locations (tenant_id, warehouse_id, code, name) VALUES ($1,$2,'FLOOR','Sales floor') RETURNING id`,
          [tenant, wh.id],
        )).rows[0]
      await c.query("BEGIN")
      try {
        await c.query(
          `INSERT INTO public.erp_inventory_balances (tenant_id, sku_id, warehouse_id, location_id, on_hand)
           VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (sku_id, location_id, inventory_status) DO UPDATE SET on_hand = EXCLUDED.on_hand, updated_at = now()`,
          [tenant, sku.id, wh.id, loc.id, onHand],
        )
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
