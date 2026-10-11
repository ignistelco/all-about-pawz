import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import { shippoIsTest, shippoRates } from "@/lib/shippo"

// GET /api/shipping/quote?slug=&zip= — the baked-in tier next to the live cheapest carrier rate.
// Used to audit whether the tiers cover real shipping; checkout still charges the tier.
export const dynamic = "force-dynamic"

// Carrier rates move slowly; cache per weight+zip so PDP views don't each hit Shippo.
const cache = new Map<string, { at: number; rates: Awaited<ReturnType<typeof shippoRates>> }>()
const TTL = 6 * 3600_000

export async function GET(req: NextRequest) {
  const slug = (req.nextUrl.searchParams.get("slug") || "").slice(0, 200)
  const zip = (req.nextUrl.searchParams.get("zip") || "").trim()
  if (!slug || !/^\d{5}$/.test(zip)) return NextResponse.json({ error: "slug_and_zip_required" }, { status: 400 })

  const rows = await pgQuery<{ ship: string; lb: string }>(
    `SELECT cp.shipping_cost AS ship, sku_weight_lb(es.weight, es.weight_uom) AS lb
       FROM commerce_catalog_items ci
       JOIN erp_product_skus es ON es.id = ci.sku_id
       JOIN commerce_prices cp ON cp.catalog_item_id = ci.id
      WHERE ci.metadata->>'slug' = $1 LIMIT 1`,
    [slug],
  )
  if (!rows[0]) return NextResponse.json({ error: "not_found" }, { status: 404 })
  const tierCents = Math.round(Number(rows[0].ship) * 100)
  const weightLb = Number(rows[0].lb) || 1

  try {
    const key = `${Math.ceil(weightLb)}:${zip}`
    let hit = cache.get(key)
    if (!hit || Date.now() - hit.at > TTL) {
      hit = { at: Date.now(), rates: await shippoRates({ toZip: zip, weightLb }) }
      cache.set(key, hit)
    }
    const rates = hit.rates
    const best = rates[0] || null
    return NextResponse.json({
      test_mode: shippoIsTest(), weight_lb: weightLb, tier_cents: tierCents,
      cheapest: best, covered: best ? tierCents >= best.cents : null,
      shortfall_cents: best ? Math.max(0, best.cents - tierCents) : null,
      rates: rates.slice(0, 6),
    })
  } catch (e: any) {
    return NextResponse.json({ test_mode: shippoIsTest(), weight_lb: weightLb, tier_cents: tierCents, error: e.message }, { status: 502 })
  }
}
