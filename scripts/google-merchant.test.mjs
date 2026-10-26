// ---------------------------------------------------------------------------
// google-merchant.test.mjs — automated evidence for the Merchant API
// v1 product sync (lib/google-merchant), against its PURE decision
// core: the mapping the cron pushes, and the plan the engine
// executes with the API client at its boundary:
//
//   node --test scripts/google-merchant.test.mjs
//
//   offerId rule: a slug at/under the API's 50-char limit passes
//     through (it is the feed's <g:id>); longer slugs cap at 47
//     chars — slug[0:38] + "-" + sha256(slug)[0:8]. The proven case
//     is the coordinator's live proof insert: the Wondercide collar
//     slug maps to exactly the offerId already live at Google, so
//     the first sync ADOPTS that product instead of duplicating it.
//   Mapping: the v1 wire shape (productAttributes — title,
//     description with HTML stripped and the feed's fallbacks,
//     canonical link, image + deduped additional images, in/out of
//     stock, price as a micros string, condition new, brand only
//     when present, itemGroupId only for real variant families).
//   Plan (client mocked at the boundary — the plan IS the sync's
//     decision logic): unchanged hash -> skip; changed hash ->
//     update; new / failed / replaced row -> insert; departed ->
//     delete; already-deleted departed -> nothing; full mode
//     pushes everything and still deletes the departed.
//   Retry posture: 429/5xx retry with the core's backoff; 4xx does
//     not.
//   Gate: the content-scope token is minted by the ONE credential
//     gate's JWT builder (lib/google-indexing) — no second path.
// ---------------------------------------------------------------------------

import { test } from "node:test"
import assert from "node:assert/strict"

import {
  GOOGLE_MERCHANT_CONTENT_SCOPE,
  KNOWN_MERCHANT_ACCOUNT_ID,
  KNOWN_MERCHANT_DATA_SOURCE_ID,
  availabilityFor,
  catalogItemToProductInput,
  familyMemberCounts,
  isRetryableMerchantStatus,
  mapCatalogItems,
  merchantItemGroupId,
  merchantOfferId,
  merchantRetryBackoffMs,
  parseProcessedProductsPage,
  parseProductInputResult,
  planMerchantSync,
  priceToMicros,
  productInputContentHash,
} from "../src/lib/google-merchant/core.ts"

import { buildServiceAccountJwtParts } from "../src/lib/google-indexing/core.ts"

const SITE = "https://www.aapawz.com"

function item(overrides = {}) {
  return {
    id: "item-1",
    slug: "blue-chew-toy",
    name: "Blue Chew Toy",
    brand: "Pawz Co",
    description: "<p>A <b>durable</b> toy.</p>",
    shortDescription: "Short.",
    price: 16.99,
    inStock: true,
    image: "https://cdn.example.com/blue.jpg",
    additionalImages: [],
    familyKey: null,
    ...overrides,
  }
}

// ------------------------------------------------------------------
// offerId rule
// ------------------------------------------------------------------

test("offerId: short slugs pass through — the feed's <g:id>", () => {
  assert.equal(merchantOfferId("blue-chew-toy"), "blue-chew-toy")
  const fifty = "a".repeat(50)
  assert.equal(merchantOfferId(fifty), fifty)
})

test("offerId: >50 slugs cap at 47 chars, deterministically", () => {
  const slug = "wonder-band-extra-long-product-name-for-very-good-dogs-and-cats"
  const id = merchantOfferId(slug)
  assert.equal(id.length, 47)
  assert.ok(id.startsWith(`${slug.slice(0, 38)}-`))
  assert.equal(merchantOfferId(slug), id) // stable across calls
  assert.notEqual(merchantOfferId(`${slug}-v2`), id) // hash separates near-twins
})

test("offerId: the proven live insert is adopted, not duplicated", () => {
  // The coordinator proved the v1 insert path live with this
  // product; this exact offerId is what Google already holds.
  assert.equal(
    merchantOfferId(
      "wondercide-dog-flea-tick-peppermint-collar-with-natural-essential-oils-3-pack",
    ),
    "wondercide-dog-flea-tick-peppermint-co-00d9faab",
  )
})

// ------------------------------------------------------------------
// Price / availability primitives
// ------------------------------------------------------------------

test("priceToMicros: dollars -> micros string, rounded, clamped", () => {
  assert.equal(priceToMicros(67.46), "67460000")
  assert.equal(priceToMicros(16.99), "16990000")
  assert.equal(priceToMicros(0.1), "100000")
  assert.equal(priceToMicros(19.999), "19999000")
  assert.equal(priceToMicros(0), "0")
  assert.equal(priceToMicros(-5), "0")
  assert.equal(priceToMicros(Number.NaN), "0")
})

test("availability maps the feed's in-stock flag", () => {
  assert.equal(availabilityFor(true), "in_stock")
  assert.equal(availabilityFor(false), "out_of_stock")
})

// ------------------------------------------------------------------
// Mapping
// ------------------------------------------------------------------

test("mapping: the full v1 productAttributes shape", () => {
  const input = catalogItemToProductInput(item(), { siteBase: SITE })
  assert.equal(input.offerId, "blue-chew-toy")
  assert.equal(input.contentLanguage, "en")
  assert.equal(input.feedLabel, "US")
  const a = input.productAttributes
  assert.equal(a.title, "Blue Chew Toy")
  assert.equal(a.description, "A durable toy.") // HTML stripped
  assert.equal(a.link, "https://www.aapawz.com/products/blue-chew-toy")
  assert.equal(a.imageLink, "https://cdn.example.com/blue.jpg")
  assert.equal(a.availability, "in_stock")
  assert.deepEqual(a.price, { amountMicros: "16990000", currencyCode: "USD" })
  assert.equal(a.condition, "new")
  assert.equal(a.brand, "Pawz Co")
  assert.equal(a.itemGroupId, undefined)
  assert.equal(a.additionalImageLinks, undefined)
})

test("mapping: description falls back short -> name; brand/image omitted when absent", () => {
  const bare = catalogItemToProductInput(
    item({ description: null, brand: null, image: null }),
    { siteBase: SITE },
  )
  assert.equal(bare.productAttributes.description, "Short.")
  assert.equal(bare.productAttributes.brand, undefined)
  assert.equal(bare.productAttributes.imageLink, undefined)
  const named = catalogItemToProductInput(
    item({ description: null, shortDescription: null }),
    { siteBase: SITE },
  )
  assert.equal(named.productAttributes.description, "Blue Chew Toy")
})

test("mapping: additional images dedupe, exclude the primary, cap at 10", () => {
  const many = Array.from({ length: 14 }, (_, i) => `https://cdn.example.com/${i}.jpg`)
  const input = catalogItemToProductInput(
    item({ additionalImages: ["https://cdn.example.com/blue.jpg", ...many, many[0]] }),
    { siteBase: SITE },
  )
  const extras = input.productAttributes.additionalImageLinks
  assert.equal(extras.length, 10)
  assert.ok(!extras.includes("https://cdn.example.com/blue.jpg"))
  assert.equal(new Set(extras).size, extras.length)
})

test("mapping: out of stock + long titles cap at 150", () => {
  const input = catalogItemToProductInput(
    item({ inStock: false, name: "x".repeat(200) }),
    { siteBase: SITE },
  )
  assert.equal(input.productAttributes.availability, "out_of_stock")
  assert.equal(input.productAttributes.title.length, 150)
})

// ------------------------------------------------------------------
// Variant families -> itemGroupId
// ------------------------------------------------------------------

test("families: group id only when 2+ pushed items share the family key", () => {
  const items = [
    item({ id: "v1", slug: "vest-red-s", familyKey: "cj-vest" }),
    item({ id: "v2", slug: "vest-red-m", familyKey: "cj-vest" }),
    item({ id: "solo", slug: "solo-toy", familyKey: "cj-solo" }),
    item({ id: "plain", slug: "plain-toy", familyKey: null }),
  ]
  const counts = familyMemberCounts(items)
  assert.equal(counts.get("cj-vest"), 2)
  const mapped = mapCatalogItems(items, { siteBase: SITE })
  const bySlug = new Map(mapped.map((m) => [m.input.offerId, m]))
  assert.equal(bySlug.get("vest-red-s").input.productAttributes.itemGroupId, "cj-vest")
  assert.equal(bySlug.get("vest-red-m").input.productAttributes.itemGroupId, "cj-vest")
  assert.equal(bySlug.get("solo-toy").input.productAttributes.itemGroupId, undefined)
  assert.equal(bySlug.get("plain-toy").input.productAttributes.itemGroupId, undefined)
})

test("families: a long family key gets the same hashed cap as offerIds", () => {
  const key = "cj-family-key-that-is-far-too-long-for-the-fifty-char-limit-yes"
  const gid = merchantItemGroupId(key, 3)
  assert.equal(gid, merchantOfferId(key))
  assert.equal(gid.length, 47)
  assert.equal(merchantItemGroupId(key, 1), null)
  assert.equal(merchantItemGroupId(null, 5), null)
})

// ------------------------------------------------------------------
// Content hash
// ------------------------------------------------------------------

test("content hash: stable for identical inputs, moves with any attribute", () => {
  const a = catalogItemToProductInput(item(), { siteBase: SITE })
  const b = catalogItemToProductInput(item(), { siteBase: SITE })
  assert.equal(productInputContentHash(a), productInputContentHash(b))
  const repriced = catalogItemToProductInput(item({ price: 17.99 }), { siteBase: SITE })
  assert.notEqual(productInputContentHash(a), productInputContentHash(repriced))
  const restocked = catalogItemToProductInput(item({ inStock: false }), { siteBase: SITE })
  assert.notEqual(productInputContentHash(a), productInputContentHash(restocked))
})

// ------------------------------------------------------------------
// Response parsers
// ------------------------------------------------------------------

test("insert result: resource names extracted for the ledger", () => {
  const parsed = parseProductInputResult({
    name: "accounts/5879428613/productInputs/blue-chew-toy",
    product: "accounts/5879428613/products/online:en:US:blue-chew-toy",
  })
  assert.equal(parsed.name, "accounts/5879428613/productInputs/blue-chew-toy")
  assert.equal(parsed.productName, "accounts/5879428613/products/online:en:US:blue-chew-toy")
  assert.deepEqual(parseProductInputResult({}), { name: null, productName: null })
  assert.deepEqual(parseProductInputResult(null), { name: null, productName: null })
})

test("processed products page: names, offerId tails, page token", () => {
  const page = parseProcessedProductsPage({
    nextPageToken: "tok-2",
    products: [
      { name: "accounts/5879428613/products/online:en:US:blue-chew-toy" },
      { name: "accounts/5879428613/products/x", offerId: "explicit-id" },
      { noName: true },
    ],
  })
  assert.equal(page.nextPageToken, "tok-2")
  assert.equal(page.products.length, 2)
  assert.equal(page.products[0].offerId, "online:en:US:blue-chew-toy")
  assert.equal(page.products[1].offerId, "explicit-id")
})

// ------------------------------------------------------------------
// The sync plan — decision logic at the (mocked) client boundary
// ------------------------------------------------------------------

function mappedSet() {
  return mapCatalogItems(
    [item({ id: "item-1", slug: "one" }), item({ id: "item-2", slug: "two" })],
    { siteBase: SITE },
  )
}

function ledgerRow(m, overrides = {}) {
  return {
    offerId: m.offerId,
    catalogItemId: m.catalogItemId,
    contentHash: m.contentHash,
    state: "pushed",
    ...overrides,
  }
}

test("plan incremental: unchanged items skip; nothing departs -> no deletes", () => {
  const mapped = mappedSet()
  const plan = planMerchantSync(mapped, mapped.map((m) => ledgerRow(m)), "incremental")
  assert.equal(plan.inserts.length, 0)
  assert.equal(plan.deletes.length, 0)
  assert.equal(plan.skipped, 2)
})

test("plan incremental: hash change -> update; new item -> insert", () => {
  const mapped = mappedSet()
  const stale = ledgerRow(mapped[0], { contentHash: "old-hash" })
  const plan = planMerchantSync(mapped, [stale], "incremental")
  assert.equal(plan.skipped, 0)
  assert.deepEqual(
    plan.inserts.map((i) => [i.product.offerId, i.kind]),
    [
      ["one", "update"],
      ["two", "insert"],
    ],
  )
})

test("plan incremental: failed rows retry; replaced catalog rows re-push; deleted rows revive", () => {
  const mapped = mappedSet()
  const failed = ledgerRow(mapped[0], { state: "failed" })
  const plan1 = planMerchantSync([mapped[0]], [failed], "incremental")
  assert.deepEqual(plan1.inserts.map((i) => i.kind), ["insert"])

  const replaced = ledgerRow(mapped[0], { catalogItemId: "some-other-row" })
  const plan2 = planMerchantSync([mapped[0]], [replaced], "incremental")
  assert.deepEqual(plan2.inserts.map((i) => i.kind), ["update"])

  const deleted = ledgerRow(mapped[0], { state: "deleted" })
  const plan3 = planMerchantSync([mapped[0]], [deleted], "incremental")
  assert.equal(plan3.inserts.length, 1)
  assert.equal(plan3.deletes.length, 0)
})

test("plan: departed ledger rows delete; already-deleted departed rows rest", () => {
  const mapped = mappedSet()
  const departed = { offerId: "gone", catalogItemId: "item-9", contentHash: "h", state: "pushed" }
  const departedDeleted = { ...departed, offerId: "gone-2", state: "deleted" }
  const plan = planMerchantSync(mapped, [...mapped.map((m) => ledgerRow(m)), departed, departedDeleted], "incremental")
  assert.deepEqual(plan.deletes, [{ offerId: "gone", catalogItemId: "item-9" }])
})

test("plan full: everything pushes (pushed -> update, else insert); departed still delete", () => {
  const mapped = mappedSet()
  const ledger = [
    ledgerRow(mapped[0]),
    { offerId: "gone", catalogItemId: "item-9", contentHash: "h", state: "pushed" },
  ]
  const plan = planMerchantSync(mapped, ledger, "full")
  assert.equal(plan.skipped, 0)
  assert.deepEqual(
    plan.inserts.map((i) => [i.product.offerId, i.kind]),
    [
      ["one", "update"],
      ["two", "insert"],
    ],
  )
  assert.deepEqual(plan.deletes, [{ offerId: "gone", catalogItemId: "item-9" }])
})

// ------------------------------------------------------------------
// Retry posture + the one gate
// ------------------------------------------------------------------

test("retry: 429 and 5xx retry; 4xx does not; backoff doubles and caps", () => {
  assert.equal(isRetryableMerchantStatus(429), true)
  assert.equal(isRetryableMerchantStatus(500), true)
  assert.equal(isRetryableMerchantStatus(503), true)
  assert.equal(isRetryableMerchantStatus(400), false)
  assert.equal(isRetryableMerchantStatus(403), false)
  assert.equal(isRetryableMerchantStatus(404), false)
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((n) => merchantRetryBackoffMs(n)),
    [500, 1000, 2000, 4000, 8000],
  )
})

test("seeded ids are the owner's supplied identifiers", () => {
  assert.equal(KNOWN_MERCHANT_ACCOUNT_ID, "5879428613")
  assert.equal(KNOWN_MERCHANT_DATA_SOURCE_ID, "10786941263")
})

test("the content-scope token rides the ONE gate's JWT builder", () => {
  const sa = {
    clientEmail: "merchant@example-project.iam.gserviceaccount.com",
    privateKey: "unused-in-parts",
    projectId: "example-project",
  }
  const parts = buildServiceAccountJwtParts(sa, Date.parse("2026-10-25T12:00:00Z"), [
    GOOGLE_MERCHANT_CONTENT_SCOPE,
  ])
  assert.equal(parts.claims.scope, "https://www.googleapis.com/auth/content")
  assert.equal(parts.claims.iss, sa.clientEmail)
})
