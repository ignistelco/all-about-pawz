// verify-kole-adapter.ts — fixture proof for the Kole Imports integration.
//
// The XML below is a FIXTURE constructed from the documented Kole feed
// schema (Kole Support KB, "Product feed field types") — it proves the
// adapter (parser + normalizer + filters), NOT the live feed. The live
// feed pull stays blocked until KOLE_FEED_URL is set in Vercel env.
//
// Run: bun run scripts/verify-kole-adapter.ts
// Exits non-zero if any expectation fails.

// Start from a guaranteed-unconfigured env so the client gating proof is real.
delete process.env.KOLE_ACCOUNT_ID
delete process.env.KOLE_API_KEY
delete process.env.KOLE_FEED_URL

import {
  classifyKoleSubcategory,
  normalizeKoleFeed,
  parseKoleFeed,
  parseXml,
  xmlToValue,
} from "../src/lib/suppliers/kole-feed"
import {
  fetchKoleFeedXml,
  koleConfigured,
  koleFeedConfigured,
  koleMissingConfig,
  KoleNotConfiguredError,
  listKoleProducts,
} from "../src/lib/suppliers/kole"

const FIXTURE_XML = `<?xml version="1.0" encoding="utf-8" ?>
<catalog>
  <meta>
    <customer_id>X00000</customer_id>
    <feed_name>Fixture Feed</feed_name>
    <published>1274266675</published>
    <product_count>6</product_count>
  </meta>
  <products>
    <item>
      <id>AA101</id>
      <md5>aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa</md5>
      <title>Squeaky Rubber Dog Toy</title>
      <description>A durable squeaky toy for dogs.</description>
      <type>import</type>
      <brand>PawPlay Co</brand>
      <colors>red,blue</colors>
      <materials>rubber</materials>
      <attributes>squeaky,assorted sizes</attributes>
      <upc>731015074020</upc>
      <inventory>240</inventory>
      <is_closeout>1</is_closeout>
      <category>pet supplies</category>
      <subcategory>pet toys</subcategory>
      <images>
        <image size="small">http://cdn.example.test/small/AA101.jpg</image>
        <image size="medium">http://cdn.example.test/medium/AA101.jpg</image>
        <image size="large">http://cdn.example.test/large/AA101.jpg</image>
      </images>
      <item_weight>0.25</item_weight>
      <modified>2026-10-01</modified>
      <pricing>
        <tier><pack>12</pack><price>18.00</price></tier>
        <tier><pack>24</pack><price>33.60</price></tier>
        <case><pack>48</pack><price>60.00</price></case>
      </pricing>
      <sale><on_sale>0</on_sale></sale>
    </item>
    <item>
      <id>BK204</id>
      <md5>bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb</md5>
      <title>Patriotic Dog Leash</title>
      <description>44 1/2 inch patriotic dog leash</description>
      <type>import</type>
      <brand>Duke&apos;s</brand>
      <colors>white,blue,red</colors>
      <materials>metal,plastic,nylon</materials>
      <attributes>assorted sizes</attributes>
      <upc>731015074021</upc>
      <inventory>1200</inventory>
      <is_closeout>0</is_closeout>
      <category>pet supplies</category>
      <subcategory>harness/leash/collar/chain</subcategory>
      <images>
        <image size="large">http://cdn.example.test/large/BK204.jpg</image>
      </images>
      <item_weight>0.117</item_weight>
      <modified>2026-10-01</modified>
      <pricing>
        <tier><pack>24</pack><price>26.64</price></tier>
      </pricing>
      <sale><on_sale>0</on_sale></sale>
    </item>
    <item>
      <id>HW310</id>
      <md5>cccccccccccccccccccccccccccccccc</md5>
      <title>Stainless Kitchen Gadget</title>
      <description>Not a pet product.</description>
      <type>import</type>
      <brand>HomeWare</brand>
      <colors>silver</colors>
      <materials>steel</materials>
      <attributes></attributes>
      <upc>731015074022</upc>
      <inventory>500</inventory>
      <is_closeout>0</is_closeout>
      <category>housewares</category>
      <subcategory>kitchen gadgets</subcategory>
      <images>
        <image size="large">http://cdn.example.test/large/HW310.jpg</image>
      </images>
      <item_weight>0.5</item_weight>
      <modified>2026-10-01</modified>
      <pricing>
        <tier><pack>12</pack><price>24.00</price></tier>
      </pricing>
      <sale><on_sale>0</on_sale></sale>
    </item>
    <item>
      <id>DS410</id>
      <md5>dddddddddddddddddddddddddddddddd</md5>
      <title>Pet Toy Floor Display</title>
      <description>Retail display pack — not a consumer product.</description>
      <type>floor display</type>
      <brand>PawPlay Co</brand>
      <colors>assorted</colors>
      <materials>cardboard</materials>
      <attributes></attributes>
      <upc>731015074023</upc>
      <inventory>40</inventory>
      <is_closeout>0</is_closeout>
      <category>pet supplies</category>
      <subcategory>pet toys</subcategory>
      <images>
        <image size="large">http://cdn.example.test/large/DS410.jpg</image>
      </images>
      <item_weight>3.5</item_weight>
      <modified>2026-10-01</modified>
      <pricing>
        <tier><pack>48</pack><price>96.00</price></tier>
      </pricing>
      <sale><on_sale>0</on_sale></sale>
    </item>
    <item>
      <id>CL515</id>
      <md5>eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee</md5>
      <title>Scented Waste Bags</title>
      <description>Case-only cleanup item.</description>
      <type>import</type>
      <brand>CleanPup</brand>
      <colors>green</colors>
      <materials>plastic</materials>
      <attributes>scented</attributes>
      <upc>731015074024</upc>
      <inventory>100</inventory>
      <is_closeout>0</is_closeout>
      <category>pet supplies</category>
      <subcategory>waste disposal</subcategory>
      <images>
        <image size="medium">http://cdn.example.test/medium/CL515.jpg</image>
      </images>
      <item_weight>0.05</item_weight>
      <modified>2026-10-01</modified>
      <pricing>
        <case><pack>36</pack><price>21.60</price></case>
      </pricing>
      <sale><on_sale>0</on_sale></sale>
    </item>
    <item>
      <id>AQ620</id>
      <md5>ffffffffffffffffffffffffffffffff</md5>
      <title>Aquarium Ornament</title>
      <description>Pet item whose subcategory we cannot classify yet.</description>
      <type>import</type>
      <brand>AquaPet</brand>
      <colors>blue</colors>
      <materials>resin</materials>
      <attributes></attributes>
      <upc>731015074025</upc>
      <inventory>80</inventory>
      <is_closeout>0</is_closeout>
      <category>pet supplies</category>
      <subcategory>aquatics</subcategory>
      <images>
        <image size="large">http://cdn.example.test/large/AQ620.jpg</image>
      </images>
      <item_weight>0.4</item_weight>
      <modified>2026-10-01</modified>
      <pricing>
        <tier><pack>12</pack><price>15.00</price></tier>
      </pricing>
      <sale><on_sale>0</on_sale></sale>
    </item>
  </products>
</catalog>`

let failures = 0
function check(label: string, cond: boolean, detail?: unknown) {
  if (cond) {
    console.log(`PASS  ${label}`)
  } else {
    failures++
    console.log(`FAIL  ${label}${detail !== undefined ? ` — got: ${JSON.stringify(detail)}` : ""}`)
  }
}

async function main() {
  // ---- Parser + normalizer over the fixture -------------------------------
  const items = parseKoleFeed(FIXTURE_XML)
  check("parses all 6 fixture items", items.length === 6, items.length)

  const { products, excluded } = normalizeKoleFeed(items)
  check("3 products survive the filters", products.length === 3, products.map((p) => p.source_product_id))
  check(
    "3 excluded (non-pet, display, unclassified)",
    excluded.length === 3 &&
      excluded.some((e) => e.sku === "HW310" && e.reason === "non_pet_category") &&
      excluded.some((e) => e.sku === "DS410" && e.reason === "display_pack") &&
      excluded.some((e) => e.sku === "AQ620" && e.reason === "unclassified_subcategory"),
    excluded,
  )

  const toy = products.find((p) => p.source_product_id === "AA101")!
  check("brand carried to the real vendor field", toy.vendor === "PawPlay Co", toy.vendor)
  check("group = pet toys", toy.kole.group === "pet toys" && toy.product_type === "pet toys")
  check("pack qty preserved (Tier Pack 1 = 12)", toy.kole.pack_qty === 12, toy.kole.pack_qty)
  check("variant price is the PACK price (18.00)", toy.variants[0].price === 18, toy.variants[0].price)
  check("unit cost per piece = 1.50", toy.kole.unit_cost === 1.5, toy.kole.unit_cost)
  check("stock in whole packs = 240/12 = 20", toy.variants[0].stock_quantity === 20, toy.variants[0].stock_quantity)
  check("listing image is the LARGE variant", toy.images[0] === "http://cdn.example.test/large/AA101.jpg", toy.images)
  check("closeout flag carried", toy.kole.is_closeout === true)
  check(
    "colors/materials/attributes carried",
    toy.kole.colors.join() === "red,blue" && toy.kole.materials[0] === "rubber" && toy.kole.attributes[0] === "squeaky",
  )
  check("all tiers preserved", toy.kole.tiers.length === 2 && toy.kole.case_pack?.pack === 48, toy.kole.tiers)

  const leash = products.find((p) => p.source_product_id === "BK204")!
  check("entity decoding (Duke's)", leash.vendor === "Duke's", leash.vendor)
  check(
    "descriptor subcategory classifies to collars group",
    leash.kole.group === "collars leashes and harnesses",
    leash.kole.group,
  )
  check("leash unit cost 26.64/24 = 1.11", leash.kole.unit_cost === 1.11, leash.kole.unit_cost)

  const bags = products.find((p) => p.source_product_id === "CL515")!
  check("case-only pricing becomes the pack (36)", bags.kole.pack_qty === 36, bags.kole.pack_qty)
  check("cleanup group from 'waste disposal'", bags.kole.group === "pet cleanup", bags.kole.group)
  check("stock floors to whole packs (100/36 = 2)", bags.variants[0].stock_quantity === 2, bags.variants[0].stock_quantity)

  check("classifier: 'pet furniture' → furniture", classifyKoleSubcategory("pet furniture") === "pet furniture")
  check("classifier: unknown → null", classifyKoleSubcategory("aquatics") === null)

  console.log("\nNormalized products (the shape the enterprise upsert consumes):")
  console.log(JSON.stringify(products, null, 2))

  // ---- API response XML fallback parser -----------------------------------
  const shipment = xmlToValue(
    parseXml(
      `<shipment><order_id>9001</order_id><carrier>FEDEX</carrier><master_tracking>TRK1</master_tracking>` +
        `<packages><package><weight>2</weight><tracking>TRK1</tracking></package></packages></shipment>`,
    ),
  ) as any
  check(
    "API XML fallback parses a shipment shape",
    shipment.order_id === "9001" && shipment.master_tracking === "TRK1" && shipment.packages.package.tracking === "TRK1",
    shipment,
  )

  // ---- Not-configured gating (no network may be attempted) ----------------
  check("koleConfigured() false without env", koleConfigured() === false)
  check("koleFeedConfigured() false without env", koleFeedConfigured() === false)
  check(
    "missing list names both API vars",
    JSON.stringify(koleMissingConfig()) === JSON.stringify(["KOLE_ACCOUNT_ID", "KOLE_API_KEY"]),
    koleMissingConfig(),
  )
  const realFetch = globalThis.fetch
  globalThis.fetch = (() => {
    throw new Error("NETWORK ATTEMPTED")
  }) as typeof fetch
  try {
    let apiErr: unknown = null
    try {
      await listKoleProducts()
    } catch (e) {
      apiErr = e
    }
    check(
      "listKoleProducts throws KoleNotConfiguredError before any fetch",
      apiErr instanceof KoleNotConfiguredError,
      String(apiErr),
    )
    let feedErr: unknown = null
    try {
      await fetchKoleFeedXml()
    } catch (e) {
      feedErr = e
    }
    check(
      "fetchKoleFeedXml throws KoleNotConfiguredError naming KOLE_FEED_URL",
      feedErr instanceof KoleNotConfiguredError && (feedErr as KoleNotConfiguredError).missing.includes("KOLE_FEED_URL"),
      String(feedErr),
    )
  } finally {
    globalThis.fetch = realFetch
  }

  console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error("Fixture run crashed:", e)
  process.exit(1)
})
