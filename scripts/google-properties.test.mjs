// ---------------------------------------------------------------------------
// google-properties.test.mjs — automated evidence for the Google
// property consumers (Merchant Center / Search Console / GA4),
// against the PURE decision core the daily cron, the three API
// legs, and the admin status surface are built from:
//
//   node --test scripts/google-properties.test.mjs
//
//   Classification: a 403 carrying SERVICE_DISABLED is "disabled" —
//     distinct from an auth failure (401) and from a no-access 403:
//     the platform's four property APIs answer SERVICE_DISABLED
//     until the owner enables them, and that state must never read
//     as a broken credential.
//   Parsers: productstatuses (approval from the Shopping
//     destination, item-level issues extracted, the offer id — the
//     feed's <g:id> slug — recovered from the REST product id,
//     colons inside an offer id included); Search Console
//     searchanalytics rows + sitemap entries; GA4 account summaries
//     and report rows (YYYYMMDD dates -> ISO).
//   Selection: the platform's Search Console property (URL-prefix
//     first, sc-domain second, unverified never) and GA4 property
//     (one -> it, several -> the brand-named one) resolve
//     deterministically; nothing readable resolves to null, which
//     the legs record as no_access instead of guessing.
//   Isolation: settleLegs runs every leg even when one throws.
//   Idempotency: re-applying a parsed pull to a store keyed by the
//     natural keys updates rows in place — a re-pull of the same
//     window never duplicates.
//   Gate extension: the indexing JWT builder mints tokens for the
//     property scopes while its default stays the indexing scope —
//     one credential gate, scope-parameterized, no second path.
//   Seeding: account/property ids resolve app_settings > the
//     owner's known ids > discovery — the GA4 Data API leg runs on
//     the seeded property while the Admin API is still disabled,
//     and treats discovery as a non-fatal probe.
// ---------------------------------------------------------------------------

import { test } from "node:test"
import assert from "node:assert/strict"

import {
  GOOGLE_GA4_SCOPE,
  GOOGLE_MERCHANT_SCOPE,
  GOOGLE_SEARCH_CONSOLE_SCOPE,
  KNOWN_GA4_ACCOUNT_ID,
  KNOWN_GA4_PROPERTY_ID,
  KNOWN_MERCHANT_ACCOUNT_ID,
  classifyGoogleApiError,
  ga4DailyKey,
  ga4LandingKey,
  ga4Window,
  googleErrorReasons,
  merchantStatusKey,
  offerIdFromProductId,
  parseGa4AccountSummaries,
  parseGa4DailyReport,
  parseGa4LandingReport,
  parseMerchantAuthInfo,
  parseMerchantProductStatus,
  parseMerchantProductStatusesPage,
  parseScSearchAnalytics,
  parseScSites,
  parseScSitemaps,
  resolveSeededId,
  scDailyKey,
  searchConsoleWindow,
  selectGa4Property,
  selectScProperty,
  settleLegs,
} from "../src/lib/google-properties/core.ts"

import {
  GOOGLE_INDEXING_SCOPE,
  buildServiceAccountJwtParts,
} from "../src/lib/google-indexing/core.ts"

const NOW = new Date("2026-10-25T12:00:00Z")

// ------------------------------------------------------------------
// Classification
// ------------------------------------------------------------------

const serviceDisabledBody = JSON.stringify({
  error: {
    code: 403,
    message:
      "Search Console API has not been used in project 476841328245 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/searchconsole.googleapis.com/overview?project=476841328245 then retry.",
    status: "PERMISSION_DENIED",
    details: [
      {
        "@type": "type.googleapis.com/google.rpc.ErrorInfo",
        reason: "SERVICE_DISABLED",
        domain: "googleapis.com",
      },
    ],
  },
})

test("SERVICE_DISABLED classifies as disabled — not unauthorized, not no_access", () => {
  const c = classifyGoogleApiError(403, serviceDisabledBody)
  assert.equal(c.kind, "disabled")
  assert.match(c.detail, /has not been used in project/)
  assert.deepEqual(googleErrorReasons(serviceDisabledBody), ["SERVICE_DISABLED"])
})

test("SERVICE_DISABLED is recognized from the message alone (no details block)", () => {
  const body = JSON.stringify({
    error: {
      code: 403,
      message:
        "Content API for Shopping has not been used in project 476841328245 before or it is disabled.",
      status: "PERMISSION_DENIED",
    },
  })
  assert.equal(classifyGoogleApiError(403, body).kind, "disabled")
})

test("a plain 403 is no_access, a 401 is unauthorized, 429 rate_limited, 5xx transient", () => {
  const plain403 = JSON.stringify({
    error: { code: 403, message: "The caller does not have permission", status: "PERMISSION_DENIED" },
  })
  assert.equal(classifyGoogleApiError(403, plain403).kind, "no_access")
  assert.equal(classifyGoogleApiError(401, "unauthorized").kind, "unauthorized")
  assert.equal(classifyGoogleApiError(429, "slow down").kind, "rate_limited")
  assert.equal(classifyGoogleApiError(503, "backend error").kind, "transient")
  assert.equal(classifyGoogleApiError(400, "bad request").kind, "fatal")
})

// ------------------------------------------------------------------
// Merchant Center parsers
// ------------------------------------------------------------------

test("authinfo yields the merchant ids the credential can see", () => {
  assert.deepEqual(
    parseMerchantAuthInfo({
      accountIdentifiers: [{ merchantId: "1234567" }, { merchantId: 7654321 }],
    }),
    ["1234567", "7654321"],
  )
  assert.deepEqual(parseMerchantAuthInfo({}), [])
  assert.deepEqual(parseMerchantAuthInfo(null), [])
})

test("offer id is the segment after channel:language:country — the feed's <g:id>", () => {
  assert.equal(offerIdFromProductId("online:en:US:blue-chew-toy"), "blue-chew-toy")
  assert.equal(offerIdFromProductId("online:en:US:weird:offer:id"), "weird:offer:id")
  assert.equal(offerIdFromProductId("plain-id"), "plain-id")
})

const merchantResource = {
  productId: "online:en:US:blue-chew-toy",
  title: "Blue Chew Toy",
  destinationStatuses: [
    { destination: "ShoppingAds", status: "approved" },
    { destination: "Shopping", status: "disapproved" },
  ],
  itemLevelIssues: [
    {
      code: "missing_product_image",
      servability: "disapproved",
      resolution: "merchant_action",
      attributeName: "image link",
      description: "Missing image",
      detail: "Upload a product image",
    },
    {
      code: "price_updated",
      servability: "unaffected",
      resolution: "merchant_action",
      description: "Price recently updated",
    },
  ],
}

test("productstatus: Shopping destination wins, issues extracted verbatim", () => {
  const row = parseMerchantProductStatus(merchantResource, "1234567")
  assert.equal(row.merchantAccountId, "1234567")
  assert.equal(row.offerId, "blue-chew-toy")
  assert.equal(row.destination, "Shopping")
  assert.equal(row.approvalStatus, "disapproved")
  assert.equal(row.issues.length, 2)
  assert.equal(row.issues[0].code, "missing_product_image")
  assert.equal(row.issues[0].servability, "disapproved")
  assert.equal(row.issues[0].attributeName, "image link")
  assert.equal(row.issues[1].detail, null)
})

test("productstatus page: ShoppingAds fallback, unknown without destinations, page token", () => {
  const page = parseMerchantProductStatusesPage({
    nextPageToken: "tok-2",
    resources: [
      {
        productId: "online:en:US:ads-only",
        destinationStatuses: [{ destination: "ShoppingAds", status: "approved" }],
      },
      { productId: "online:en:US:no-destinations" },
      { title: "no product id — skipped" },
    ],
  })
  assert.equal(page.nextPageToken, "tok-2")
  assert.equal(page.statuses.length, 2)
  assert.equal(page.statuses[0].approvalStatus, "approved")
  assert.equal(page.statuses[0].destination, "ShoppingAds")
  assert.equal(page.statuses[1].approvalStatus, "unknown")
})

// ------------------------------------------------------------------
// Search Console parsers + selection + window
// ------------------------------------------------------------------

const scSites = [
  { siteUrl: "https://other.example.com/", permissionLevel: "siteOwner" },
  { siteUrl: "sc-domain:aapawz.com", permissionLevel: "siteOwner" },
  { siteUrl: "https://www.aapawz.com/", permissionLevel: "siteFullUser" },
  { siteUrl: "https://aapawz.com/", permissionLevel: "siteUnverifiedUser" },
]

test("sites parse + the URL-prefix property for the site wins", () => {
  const sites = parseScSites({ siteEntry: scSites })
  assert.equal(sites.length, 4)
  assert.equal(
    selectScProperty(sites, "https://www.aapawz.com"),
    "https://www.aapawz.com/",
  )
})

test("property selection: sc-domain fallback, unverified never chosen, none readable -> null", () => {
  const noPrefix = scSites.filter((s) => s.siteUrl !== "https://www.aapawz.com/")
  assert.equal(selectScProperty(noPrefix, "https://www.aapawz.com"), "sc-domain:aapawz.com")
  assert.equal(
    selectScProperty(
      [{ siteUrl: "https://aapawz.com/", permissionLevel: "siteUnverifiedUser" }],
      "https://www.aapawz.com",
    ),
    null,
  )
  assert.equal(selectScProperty([], "https://www.aapawz.com"), null)
})

test("search console window: 7 days ending 3 days back (reporting lag)", () => {
  assert.deepEqual(searchConsoleWindow(NOW), {
    startDate: "2026-10-16",
    endDate: "2026-10-22",
  })
})

test("searchanalytics rows map keys [page, date] positionally; short rows skipped", () => {
  const rows = parseScSearchAnalytics({
    rows: [
      {
        keys: ["https://www.aapawz.com/products/blue-chew-toy", "2026-10-20"],
        clicks: 12,
        impressions: 340,
        ctr: 0.0353,
        position: 4.2,
      },
      { keys: ["only-one-key"], clicks: 1 },
    ],
  })
  assert.equal(rows.length, 1)
  assert.deepEqual(rows[0], {
    page: "https://www.aapawz.com/products/blue-chew-toy",
    date: "2026-10-20",
    clicks: 12,
    impressions: 340,
    ctr: 0.0353,
    position: 4.2,
  })
})

test("sitemaps parse: submitted vs downloaded + error counts", () => {
  const maps = parseScSitemaps({
    sitemap: [
      {
        path: "https://www.aapawz.com/sitemap.xml",
        lastSubmitted: "2026-10-01T00:00:00Z",
        lastDownloaded: "2026-10-24T00:00:00Z",
        isPending: false,
        warnings: "1",
        errors: "0",
      },
      { path: "", errors: 3 },
    ],
  })
  assert.equal(maps.length, 1)
  assert.equal(maps[0].warnings, 1)
  assert.equal(maps[0].errors, 0)
  assert.equal(maps[0].lastDownloaded, "2026-10-24T00:00:00Z")
})

// ------------------------------------------------------------------
// GA4 parsers + selection + window
// ------------------------------------------------------------------

const ga4Summaries = {
  accountSummaries: [
    {
      account: "accounts/111",
      displayName: "Other Co",
      propertySummaries: [{ property: "properties/999", displayName: "Other Site" }],
    },
    {
      account: "accounts/222",
      displayName: "All About Pawz LLC",
      propertySummaries: [
        { property: "properties/123456789", displayName: "All About Pawz - GA4" },
      ],
    },
  ],
}

test("account summaries flatten; the numeric property id is extracted", () => {
  const choices = parseGa4AccountSummaries(ga4Summaries)
  assert.equal(choices.length, 2)
  assert.equal(choices[1].propertyId, "123456789")
  assert.equal(choices[1].accountId, "222")
})

test("GA4 selection: brand-named property wins among several; one -> it; none -> null", () => {
  const choices = parseGa4AccountSummaries(ga4Summaries)
  assert.equal(selectGa4Property(choices).propertyId, "123456789")
  assert.equal(selectGa4Property([choices[0]]).propertyId, "999")
  assert.equal(selectGa4Property([]), null)
})

test("GA4 window: trailing 30 days ending yesterday", () => {
  assert.deepEqual(ga4Window(NOW), { startDate: "2026-09-25", endDate: "2026-10-24" })
})

test("GA4 daily report: metric order is positional, YYYYMMDD becomes ISO", () => {
  const rows = parseGa4DailyReport({
    rows: [
      {
        dimensionValues: [{ value: "20261020" }],
        metricValues: [
          { value: "150" },
          { value: "120" },
          { value: "9" },
          { value: "412.55" },
        ],
      },
    ],
  })
  assert.deepEqual(rows, [
    { date: "2026-10-20", sessions: 150, users: 120, conversions: 9, revenue: 412.55 },
  ])
})

test("GA4 landing report: [date, landingPage] dimensions + sessions", () => {
  const rows = parseGa4LandingReport({
    rows: [
      {
        dimensionValues: [{ value: "20261020" }, { value: "/products/blue-chew-toy" }],
        metricValues: [{ value: "42" }],
      },
      { dimensionValues: [{ value: "20261020" }], metricValues: [{ value: "1" }] },
    ],
  })
  assert.deepEqual(rows, [
    { date: "2026-10-20", landingPage: "/products/blue-chew-toy", sessions: 42 },
  ])
})

// ------------------------------------------------------------------
// Per-leg isolation
// ------------------------------------------------------------------

test("settleLegs: a throwing leg never blocks the others; outcomes stay in leg order", async () => {
  const ran = []
  const settled = await settleLegs([
    {
      name: "merchant",
      run: async () => {
        ran.push("merchant")
        throw new Error("boom")
      },
    },
    {
      name: "search_console",
      run: async () => {
        ran.push("search_console")
        return "sc-ok"
      },
    },
    {
      name: "ga4",
      run: async () => {
        ran.push("ga4")
        return "ga4-ok"
      },
    },
  ])
  assert.deepEqual(ran, ["merchant", "search_console", "ga4"])
  assert.equal(settled[0].ok, false)
  assert.match(settled[0].error, /boom/)
  assert.deepEqual(
    settled.slice(1).map((s) => s.value),
    ["sc-ok", "ga4-ok"],
  )
})

// ------------------------------------------------------------------
// Idempotent upserts — a store keyed by the natural keys
// ------------------------------------------------------------------

function upsertAll(store, rows, keyOf) {
  for (const row of rows) store.set(keyOf(row), row)
  return store
}

test("re-pulling the same merchant statuses updates in place — no duplicates", () => {
  const store = new Map()
  const first = parseMerchantProductStatusesPage({ resources: [merchantResource] })
    .statuses.map((s) => ({ ...s, merchantAccountId: "1234567" }))
  upsertAll(store, first, (r) => merchantStatusKey(r.merchantAccountId, r.productId))
  assert.equal(store.size, 1)
  // Same product, now approved with issues cleared: same key, new values.
  const fixed = parseMerchantProductStatus(
    {
      ...merchantResource,
      destinationStatuses: [{ destination: "Shopping", status: "approved" }],
      itemLevelIssues: [],
    },
    "1234567",
  )
  upsertAll(store, [fixed], (r) => merchantStatusKey(r.merchantAccountId, r.productId))
  assert.equal(store.size, 1)
  assert.equal([...store.values()][0].approvalStatus, "approved")
})

test("re-pulling the same SC / GA4 windows updates in place — no duplicates", () => {
  const sc = new Map()
  const scRows = parseScSearchAnalytics({
    rows: [
      { keys: ["https://www.aapawz.com/", "2026-10-20"], clicks: 5, impressions: 90, ctr: 0.05, position: 3 },
    ],
  })
  const keySc = (r) => scDailyKey("https://www.aapawz.com/", r.page, r.date)
  upsertAll(sc, scRows, keySc)
  upsertAll(sc, [{ ...scRows[0], clicks: 7 }], keySc) // late data lands
  assert.equal(sc.size, 1)
  assert.equal([...sc.values()][0].clicks, 7)

  const ga = new Map()
  const gaRows = parseGa4DailyReport({
    rows: [
      {
        dimensionValues: [{ value: "20261020" }],
        metricValues: [{ value: "10" }, { value: "8" }, { value: "1" }, { value: "25.5" }],
      },
    ],
  })
  upsertAll(ga, gaRows, (r) => ga4DailyKey("123456789", r.date))
  upsertAll(ga, gaRows, (r) => ga4DailyKey("123456789", r.date))
  assert.equal(ga.size, 1)

  const landing = new Map()
  const landingRows = parseGa4LandingReport({
    rows: [
      { dimensionValues: [{ value: "20261020" }, { value: "/" }], metricValues: [{ value: "3" }] },
    ],
  })
  upsertAll(landing, landingRows, (r) => ga4LandingKey("123456789", r.date, r.landingPage))
  upsertAll(landing, landingRows, (r) => ga4LandingKey("123456789", r.date, r.landingPage))
  assert.equal(landing.size, 1)
})

// ------------------------------------------------------------------
// Seeded ids — app_settings wins, the owner's known ids are the
// floor, discovery is the last resort. This is what lets the GA4
// Data API leg (live first) run while the Admin API is still
// SERVICE_DISABLED: the property id never depends on a discovery
// call that cannot succeed yet.
// ------------------------------------------------------------------

test("seeded ids are the owner's supplied identifiers", () => {
  assert.equal(KNOWN_MERCHANT_ACCOUNT_ID, "5879428613")
  assert.equal(KNOWN_GA4_PROPERTY_ID, "554711589")
  assert.equal(KNOWN_GA4_ACCOUNT_ID, "408499060")
})

test("resolveSeededId precedence: setting > known default > null", () => {
  assert.equal(resolveSeededId("999", KNOWN_GA4_PROPERTY_ID), "999")
  assert.equal(resolveSeededId(null, KNOWN_GA4_PROPERTY_ID), "554711589")
  assert.equal(resolveSeededId("  ", KNOWN_MERCHANT_ACCOUNT_ID), "5879428613")
  assert.equal(resolveSeededId(null, null), null)
  assert.equal(resolveSeededId("", ""), null)
})

// ------------------------------------------------------------------
// The gate extension — one credential gate, scope-parameterized
// ------------------------------------------------------------------

test("scoped JWTs: each property API gets its own scope; the default stays indexing", () => {
  const sa = {
    clientEmail: "props@example-project.iam.gserviceaccount.com",
    privateKey: "unused-in-parts",
    projectId: "example-project",
  }
  const def = buildServiceAccountJwtParts(sa, NOW.getTime())
  assert.equal(def.claims.scope, GOOGLE_INDEXING_SCOPE)
  for (const scope of [GOOGLE_MERCHANT_SCOPE, GOOGLE_SEARCH_CONSOLE_SCOPE, GOOGLE_GA4_SCOPE]) {
    const parts = buildServiceAccountJwtParts(sa, NOW.getTime(), [scope])
    assert.equal(parts.claims.scope, scope)
    assert.equal(parts.claims.iss, sa.clientEmail)
  }
})
