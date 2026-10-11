import { pgQuery } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { ensureDims } from "./image-probe"

// Probes primary photos of best-seller / on-sale items so ShopHero can pick
// sharp ones at render time without fetching images.
//   NODE_OPTIONS="-r /tmp/loadenv.cjs" npx tsx --conditions=react-server scripts/warm-image-dims.ts
async function main() {
  const rows = await pgQuery<{ url: string }>(
    `SELECT DISTINCT (SELECT m.url FROM commerce_product_media m WHERE m.catalog_item_id = ci.id
                        ORDER BY m.is_primary DESC, m.sort_order ASC NULLS LAST LIMIT 1) AS url
       FROM commerce_catalog_items ci
       JOIN erp_product_skus es ON es.id = ci.sku_id
       JOIN erp_products ep ON ep.id = es.product_id
       LEFT JOIN commerce_prices cp ON cp.catalog_item_id = ci.id AND cp.compare_at_price IS NOT NULL
      WHERE ci.tenant_id = $1::uuid AND ci.active AND ci.sellable AND ci.ecommerce_enabled
        AND (COALESCE((ep.metadata->>'is_best_seller')::bool,(ci.metadata->>'is_best_seller')::bool,false)
             OR cp.compare_at_price IS NOT NULL)`,
    [TENANT_ID()],
  )
  console.log("candidates", rows.length)
  const d = await ensureDims(rows.map((r) => r.url).filter((u) => u?.startsWith("https://")), 12)
  console.log("probed", d.size)
  process.exit(0)
}
main()
