// ---------------------------------------------------------------------------
// fulfillment-plan.test.mjs — automated evidence for the Marketplace
// Closed-Loop Contract step 8 (persisted fulfillment plans), against
// the PURE module the writer is built from (no DB, no Next runtime):
//
//   node --test scripts/fulfillment-plan.test.mjs
//
//   Grouping (§5): a multi-seller quote snapshot yields one package
//     per seller + origin group with the group's exact line
//     quantities; an item split across two groups is allocated
//     exactly, never over-filled.
//   Legacy derivation: a session-path order with no snapshot derives
//     one package per attributed seller (house lines under a house
//     package) — a single-seller legacy order yields a single plan.
//   Re-drive safety: plan identity is (order, group) — diffing the
//     same desired plan against its own persisted result inserts
//     nothing; a seller order that appears later produces exactly one
//     forward update out of awaiting_eligibility.
//   Quantity ceiling: packaged totals never exceed ordered totals —
//     allocation caps at the ordered quantity and reports the draft
//     incomplete; the validator names any violating draft.
//   States: awaiting_eligibility → ready_for_label ONLY when the
//     seller order exists, the package is complete, and the method
//     is ship (pickup never label-advances in this step).
// ---------------------------------------------------------------------------

import { test } from "node:test"
import assert from "node:assert/strict"

import {
  buildLegacyPlanDrafts,
  buildQuotePlanDrafts,
  diffPlan,
  legacyGroupKeyFor,
  packageStateFor,
  validateDraftQuantities,
} from "../src/lib/fulfillment/plan-core.ts"

const item = (orderItemId, productId, quantity) => ({ orderItemId, productId, quantity })
const group = (groupKey, sellerId, lines) => ({
  groupKey,
  sellerId,
  origin: { name: "Origin", city: "Memphis", state: "TN", zip: "38116" },
  parcel: { weightLb: 2, lengthIn: 8, widthIn: 6, heightIn: 4 },
  packagingPlan: "single_parcel",
  serviceLevel: "ground",
  service: { rate_key: "shippo|ground", tier: "ground" },
  lines,
})

test("multi-seller snapshot: one package per seller+origin group, exact line quantities", () => {
  const items = [
    item("i1", "p-kibble", 2),
    item("i2", "p-toy", 1),
    item("i3", "p-house-bandana", 3),
  ]
  const groups = [
    group("seller-a@38116", "seller-a", [{ productId: "p-kibble", quantity: 2 }]),
    group("seller-b@90210", "seller-b", [{ productId: "p-toy", quantity: 1 }]),
    group("house@38116", null, [{ productId: "p-house-bandana", quantity: 3 }]),
  ]
  const drafts = buildQuotePlanDrafts(items, groups)
  assert.equal(drafts.length, 3)
  const byKey = new Map(drafts.map((d) => [d.groupKey, d]))
  assert.deepEqual(byKey.get("seller-a@38116").lines, [
    { orderItemId: "i1", productId: "p-kibble", quantity: 2 },
  ])
  assert.deepEqual(byKey.get("seller-b@90210").lines, [
    { orderItemId: "i2", productId: "p-toy", quantity: 1 },
  ])
  assert.deepEqual(byKey.get("house@38116").lines, [
    { orderItemId: "i3", productId: "p-house-bandana", quantity: 3 },
  ])
  assert.equal(byKey.get("seller-a@38116").sellerId, "seller-a")
  assert.equal(byKey.get("house@38116").sellerId, null)
  assert.ok(drafts.every((d) => d.complete && d.source === "quote"))
  assert.deepEqual(validateDraftQuantities(drafts, items), [])
})

test("an item split across two groups is allocated exactly, in group order", () => {
  const items = [item("i1", "p-shared", 5)]
  const groups = [
    group("seller-a@38116", "seller-a", [{ productId: "p-shared", quantity: 2 }]),
    group("seller-b@38116", "seller-b", [{ productId: "p-shared", quantity: 3 }]),
  ]
  const drafts = buildQuotePlanDrafts(items, groups)
  assert.deepEqual(drafts[0].lines, [{ orderItemId: "i1", productId: "p-shared", quantity: 2 }])
  assert.deepEqual(drafts[1].lines, [{ orderItemId: "i1", productId: "p-shared", quantity: 3 }])
  assert.deepEqual(validateDraftQuantities(drafts, items), [])
})

test("over-demanding snapshot: allocation caps at ordered quantity, draft is incomplete", () => {
  const items = [item("i1", "p-kibble", 2)]
  const groups = [group("seller-a@38116", "seller-a", [{ productId: "p-kibble", quantity: 5 }])]
  const drafts = buildQuotePlanDrafts(items, groups)
  assert.deepEqual(drafts[0].lines, [{ orderItemId: "i1", productId: "p-kibble", quantity: 2 }])
  assert.equal(drafts[0].complete, false)
  assert.deepEqual(validateDraftQuantities(drafts, items), [])
})

test("items no snapshot group covers land in one catch-all draft, never dropped", () => {
  const items = [item("i1", "p-kibble", 1), item("i2", "p-orphan", 4)]
  const groups = [group("seller-a@38116", "seller-a", [{ productId: "p-kibble", quantity: 1 }])]
  const drafts = buildQuotePlanDrafts(items, groups)
  assert.equal(drafts.length, 2)
  const gap = drafts.find((d) => d.allocationGap)
  assert.equal(gap.groupKey, "snapshot-gap")
  assert.deepEqual(gap.lines, [{ orderItemId: "i2", productId: "p-orphan", quantity: 4 }])
})

test("quantity validator names over-filled and unknown-item drafts", () => {
  const items = [item("i1", "p-kibble", 2)]
  const bad = [
    {
      groupKey: "g1",
      sellerId: null,
      source: "legacy",
      origin: null,
      parcel: null,
      packagingPlan: null,
      serviceLevel: null,
      service: null,
      lines: [
        { orderItemId: "i1", productId: "p-kibble", quantity: 3 },
        { orderItemId: "ghost", productId: "p-x", quantity: 1 },
      ],
      complete: true,
      allocationGap: false,
      metadata: {},
    },
  ]
  const violations = validateDraftQuantities(bad, items)
  assert.equal(violations.length, 2)
  assert.match(violations[0], /packaged 3 exceeds ordered 2/)
  assert.match(violations[1], /not an item of the order/)
})

test("legacy derivation: one package per attributed seller plus a house package", () => {
  const items = [
    item("i1", "p-a1", 1),
    item("i2", "p-a2", 2),
    item("i3", "p-b1", 1),
    item("i4", "p-house", 5),
  ]
  const sellers = new Map([
    ["i1", "seller-a"],
    ["i2", "seller-a"],
    ["i3", "seller-b"],
    ["i4", null],
  ])
  const origin = { name: "House", city: "Memphis", state: "TN", zip: "38116" }
  const drafts = buildLegacyPlanDrafts(items, sellers, origin)
  assert.equal(drafts.length, 3)
  const byKey = new Map(drafts.map((d) => [d.groupKey, d]))
  assert.equal(byKey.get(legacyGroupKeyFor("seller-a")).lines.length, 2)
  assert.equal(byKey.get(legacyGroupKeyFor("seller-b")).lines.length, 1)
  assert.deepEqual(byKey.get(legacyGroupKeyFor(null)).lines, [
    { orderItemId: "i4", productId: "p-house", quantity: 5 },
  ])
  assert.ok(drafts.every((d) => d.source === "legacy" && d.origin === origin))
})

test("single-package legacy order: one seller, one plan", () => {
  const items = [item("i1", "p-a1", 1), item("i2", "p-a2", 1)]
  const sellers = new Map([
    ["i1", "seller-a"],
    ["i2", "seller-a"],
  ])
  const drafts = buildLegacyPlanDrafts(items, sellers, null)
  assert.equal(drafts.length, 1)
  assert.equal(drafts[0].groupKey, "legacy:seller-a")
})

test("re-drive: diffing a persisted plan against itself inserts nothing, updates nothing", () => {
  const desired = [
    { groupKey: "seller-a@38116", state: "ready_for_label", sellerOrderId: "child-a" },
    { groupKey: "house@38116", state: "ready_for_label", sellerOrderId: null },
  ]
  const diff = diffPlan(
    desired.map((d) => ({ ...d })),
    desired,
  )
  assert.deepEqual(diff.insertGroupKeys, [])
  assert.deepEqual(diff.updates, [])
})

test("re-drive convergence: a seller order appearing later advances exactly its package", () => {
  const existing = [
    { groupKey: "seller-a@38116", state: "awaiting_eligibility", sellerOrderId: null },
    { groupKey: "house@38116", state: "ready_for_label", sellerOrderId: null },
  ]
  const desired = [
    { groupKey: "seller-a@38116", state: "ready_for_label", sellerOrderId: "child-a" },
    { groupKey: "house@38116", state: "ready_for_label", sellerOrderId: null },
  ]
  const diff = diffPlan(existing, desired)
  assert.deepEqual(diff.insertGroupKeys, [])
  assert.deepEqual(diff.updates, [
    { groupKey: "seller-a@38116", state: "ready_for_label", sellerOrderId: "child-a" },
  ])
})

test("re-drive never regresses a package past the pre-label states", () => {
  const existing = [{ groupKey: "g", state: "label_available", sellerOrderId: "child-a" }]
  const desired = [{ groupKey: "g", state: "ready_for_label", sellerOrderId: "child-a" }]
  assert.deepEqual(diffPlan(existing, desired).updates, [])
})

test("first finalization: every desired group is an insert", () => {
  const desired = [
    { groupKey: "a", state: "awaiting_eligibility", sellerOrderId: null },
    { groupKey: "b", state: "ready_for_label", sellerOrderId: "o-b" },
  ]
  assert.deepEqual(diffPlan([], desired).insertGroupKeys, ["a", "b"])
})

test("state transitions: ready_for_label only when complete, seller order exists, ship", () => {
  assert.equal(
    packageStateFor({ fulfillmentMethod: "ship", sellerOrderExists: true, complete: true }),
    "ready_for_label",
  )
  assert.equal(
    packageStateFor({ fulfillmentMethod: "ship", sellerOrderExists: false, complete: true }),
    "awaiting_eligibility",
  )
  assert.equal(
    packageStateFor({ fulfillmentMethod: "ship", sellerOrderExists: true, complete: false }),
    "awaiting_eligibility",
  )
  assert.equal(
    packageStateFor({ fulfillmentMethod: "pickup", sellerOrderExists: true, complete: true }),
    "awaiting_eligibility",
  )
  // House packages: the seller order is the order itself (exists).
  assert.equal(
    packageStateFor({ fulfillmentMethod: "ship", sellerOrderExists: true, complete: true }),
    "ready_for_label",
  )
})
