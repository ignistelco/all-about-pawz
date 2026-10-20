/* eslint-disable */
const url = process.env.SUPABASE_SESSION_POOLER!
const { Client } = await import("pg")
const c = new Client({ connectionString: url })
await c.connect()
const r0 = await c.query("SELECT count(*)::int AS n FROM product_attribute_values")
console.log("product_attribute_values:", r0.rows[0].n)
const r1 = await c.query("SELECT count(*)::int AS n FROM attribute_values")
console.log("attribute_values:", r1.rows[0].n)
const r2 = await c.query("SELECT count(*)::int AS n FROM attributes")
console.log("attributes:", r2.rows[0].n)
const r3 = await c.query("SELECT pav.product_id FROM product_attribute_values pav LIMIT 3")
console.log("pav product_id type sample:", r3.rows)
// does pav.product_id join to commerce_catalog_items?
const r4 = await c.query("SELECT count(*)::int AS n FROM product_attribute_values pav JOIN commerce_catalog_items ci ON ci.id::text = pav.product_id::text")
console.log("pav → commerce_catalog_items matches:", r4.rows[0].n)
// erp_product_variants.attributes shape
const r5 = await c.query("SELECT attributes FROM erp_product_variants WHERE attributes IS NOT NULL AND attributes::text <> '{}' LIMIT 2")
console.log("erp_product_variants.attributes:", JSON.stringify(r5.rows).slice(0, 400))
// commerce_catalog_items metadata keys
const r6 = await c.query("SELECT metadata FROM commerce_catalog_items WHERE metadata IS NOT NULL LIMIT 2")
console.log("ci.metadata keys:", r6.rows.map((r:any)=>Object.keys(r.metadata||{})))
await c.end()
process.exit(0)
