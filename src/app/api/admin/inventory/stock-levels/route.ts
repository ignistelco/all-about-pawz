import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"

export const dynamic = "force-dynamic"

// Stock levels are DERIVED from the movement ledger (erp_inventory_movements)
// — the same truth POS, the catalog, and the inventory tab read. This route
// used to run generic CRUD over erp_inventory_balances, a table with no live
// writer and zero rows for the master tenant (and it searched on columns
// that table doesn't have), so it could only ever answer empty.
export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("inventory", "read")
  if (denied) return denied
  const tenant = resolveTenantId(req)
  const sp = req.nextUrl.searchParams
  const q = (sp.get("q") || sp.get("search") || "").trim()
  const limit = Math.min(500, Math.max(1, Number(sp.get("limit") || 100) || 100))
  const offset = Math.max(0, Number(sp.get("offset") || 0) || 0)
  const like = `%${q.replace(/[%_]/g, "")}%`

  const out = await withPg(async (c) => {
    const { rows } = await c.query(
      `SELECT s.id::text AS sku_id, s.sku, s.barcode,
              p.id::text AS product_id, p.name, p.brand,
              COALESCE(mv.on_hand, 0)::float AS on_hand,
              COALESCE(mv.reserved, 0)::float AS reserved,
              p.reorder_point::float AS reorder_point
         FROM public.erp_product_skus s
         JOIN public.erp_products p ON p.id = s.product_id AND p.tenant_id = s.tenant_id
         LEFT JOIN LATERAL (
           SELECT
             SUM(CASE WHEN movement_type IN ('sale','damage','scrap','ship') THEN -quantity ELSE quantity END) AS on_hand,
             SUM(CASE WHEN movement_type = 'reservation' THEN quantity
                      WHEN movement_type = 'reservation_release' THEN -quantity ELSE 0 END) AS reserved
           FROM public.erp_inventory_movements
          WHERE sku_id = s.id AND tenant_id = s.tenant_id
         ) mv ON true
        WHERE s.tenant_id = $1
          AND mv.on_hand IS NOT NULL
          AND ($2 = '%%' OR p.name ILIKE $2 OR s.sku ILIKE $2)
        ORDER BY p.name, s.sku
        LIMIT $3 OFFSET $4`,
      [tenant, like, limit, offset],
    )
    return rows
  })
  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  return NextResponse.json({ rows: out, count: out.length, limit, offset })
}

// Stock is never written directly — every change is a movement on the
// ledger (restock / receive / count correction via set_stock). A direct
// write here would fork the truth, so POST refuses honestly and points
// at the movement-writing paths.
export async function POST() {
  return NextResponse.json(
    {
      error:
        "Stock levels are not written directly — they derive from the inventory movement ledger. Use Restock, Receive Shipment, or the On-hand editor (set_stock) so every change lands as an auditable movement.",
    },
    { status: 405 },
  )
}
