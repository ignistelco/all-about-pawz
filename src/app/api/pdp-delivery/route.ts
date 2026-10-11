import { NextRequest, NextResponse } from "next/server"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { deliveryWindow, isUsZip, leadTimeFor } from "@/lib/delivery"

// GET /api/pdp-delivery?slug=<product slug>&zip=<5-digit>
export const dynamic = "force-dynamic"

export async function GET(req: NextRequest) {
  const slug = (req.nextUrl.searchParams.get("slug") || "").slice(0, 200)
  const zip = (req.nextUrl.searchParams.get("zip") || "").trim()
  if (!slug) return NextResponse.json({ error: "slug_required" }, { status: 400 })
  if (zip && !isUsZip(zip)) return NextResponse.json({ error: "invalid_zip" }, { status: 400 })

  const row = await withPg(async (c) => {
    const r = await c.query(
      `SELECT ep.metadata->>'supplier_id' AS supplier_id, s.name AS supplier_name,
              COALESCE((ev.attributes->>'in_stock')::bool, true) AS in_stock,
              COALESCE((SELECT cp.shipping_cost FROM commerce_prices cp WHERE cp.catalog_item_id = ci.id ORDER BY cp.valid_from DESC LIMIT 1), 0) AS ship,
              COALESCE((ep.metadata->>'autoship_eligible')::bool, false) AS consumable,
              (SELECT value FROM app_settings WHERE key = 'fulfillment.daily_cutoff_hour' LIMIT 1) AS cutoff
         FROM commerce_catalog_items ci
         JOIN erp_product_skus es ON es.id = ci.sku_id
         JOIN erp_products ep ON ep.id = es.product_id
         LEFT JOIN erp_product_variants ev ON ev.id = es.variant_id
         LEFT JOIN commerce_suppliers s ON s.id::text = ep.metadata->>'supplier_id'
        WHERE ci.tenant_id = $1 AND ci.metadata->>'slug' = $2
        LIMIT 1`,
      [TENANT_ID(), slug],
    ).catch(() => ({ rows: [] as any[] }))
    return r.rows[0] || null
  })
  if (!row) return NextResponse.json({ error: "not_found" }, { status: 404 })

  const lead = leadTimeFor(row.supplier_id, row.supplier_name)
  const cutoff = Number(typeof row.cutoff === "string" ? row.cutoff.replace(/"/g, "") : row.cutoff)
  const win = deliveryWindow(lead, Number.isFinite(cutoff) && cutoff > 0 ? cutoff : 14)
  return NextResponse.json(
    {
      supplier: row.supplier_id ? row.supplier_name || null : "All About Pawz",
      ships_from_store: !row.supplier_id,
      lead_time_days: { min: lead.min, max: lead.max },
      get_it_by: win,
      needs_review: !lead.reviewed,
      shipping_cents: Math.round(Number(row.ship || 0) * 100),
      club_eligible: row.consumable === true,
      verified_stock: Boolean(row.in_stock),
      zip: zip || null,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}
