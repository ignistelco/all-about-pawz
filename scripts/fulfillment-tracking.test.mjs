// ---------------------------------------------------------------------------
// fulfillment-tracking.test.mjs — automated evidence for the
// Marketplace Closed-Loop Contract step 10 (tracking into customer
// + seller views), against the PURE core (no DB, no Next runtime):
//
//   node --test scripts/fulfillment-tracking.test.mjs
//
//   Vocabulary: Shippo statuses and free-text carrier summaries map
//     onto ONE canonical set; out-for-delivery survives as its own
//     state instead of degrading to transit.
//   Idempotent writer: a replayed event changes nothing and emits
//     no second notification; an out-of-order event (delivered
//     lands before a stale in_transit) cannot regress the package;
//     PRE_TRANSIT is recorded without moving the package; terminal
//     packages ignore everything.
//   Recovery: a refresh observation flows through the SAME writer
//     as a webhook observation — missed events recover identically.
//   Derivation matrix: none labeled → preparing; some labeled/in
//     motion → partially shipped; all in motion → shipped; some
//     delivered (1 of 3, 2 of 3) → partially delivered; all
//     delivered → delivered. One package delivered is never the
//     order delivered.
//   Mirror rule: the legacy commerce_orders scalar mirror is
//     written only for single-package orders.
// ---------------------------------------------------------------------------

import { test } from "node:test"
import assert from "node:assert/strict"

import {
  applyTrackingObservation,
  carrierTrackingUrl,
  decideTrackingTransition,
  deriveOrderFulfillment,
  mapShippoStatus,
  mapTrackingText,
  packageStateForCarrierStatus,
  packageStatusLabel,
  refineShippoStatus,
  trackingEffectDedupeKey,
} from "../src/lib/fulfillment/tracking-core.ts"

// ---------------------------------------------------------------------------
// Fakes — an in-memory TrackingStore with the SQL store's semantics
// (including the single-package mirror rule), counting every write.
// ---------------------------------------------------------------------------

function fakeStore(packages, { orderPackageCount = 1 } = {}) {
  const byId = new Map(packages.map((p) => [p.id, p]))
  return {
    writes: [],
    effects: [],
    mirrorCalls: [],
    async loadById(_tenantId, packageId) {
      return byId.get(packageId) ?? null
    },
    async loadByTrackingNumber(tn) {
      return [...byId.values()].find((p) => p.trackingNumber === tn) ?? null
    },
    async applyUpdate(pkg, update) {
      this.writes.push({ packageId: pkg.id, update })
      if (update.state) pkg.state = update.state
      pkg.trackingStatus = update.trackingStatus
      pkg.metadata = { ...(pkg.metadata || {}), tracking: update.tracking }
      if (orderPackageCount === 1) {
        this.mirrorCalls.push({ orderId: pkg.orderId, trackingStatus: update.trackingStatus })
      }
    },
    async emitTransition(pkg, kind, obs) {
      const key = trackingEffectDedupeKey(pkg.id, kind)
      if (this.effects.some((e) => e.key === key)) return { emitted: false }
      this.effects.push({ key, packageId: pkg.id, kind, status: obs.status })
      return { emitted: true }
    },
  }
}

const pkg = (over = {}) => ({
  id: "pkg-1",
  tenantId: "tenant-1",
  orderId: "order-1",
  sellerId: "seller-1",
  state: "label_available",
  carrier: "USPS",
  trackingNumber: "9400100000000000000000",
  trackingStatus: null,
  metadata: {},
  ...over,
})

const obs = (over = {}) => ({
  carrier: "usps",
  trackingNumber: "9400100000000000000000",
  rawStatus: "TRANSIT",
  status: "TRANSIT",
  at: "2026-10-25T12:00:00.000Z",
  detail: "In transit",
  location: "Memphis, TN",
  source: "shippo_webhook",
  ...over,
})

// ---------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------

test("shippo statuses map onto the canonical vocabulary", () => {
  assert.equal(mapShippoStatus("PRE_TRANSIT"), "PRE_TRANSIT")
  assert.equal(mapShippoStatus("TRANSIT"), "TRANSIT")
  assert.equal(mapShippoStatus("DELIVERED"), "DELIVERED")
  assert.equal(mapShippoStatus("RETURNED"), "RETURNED")
  assert.equal(mapShippoStatus("FAILURE"), "FAILURE")
  assert.equal(mapShippoStatus("something-else"), "UNKNOWN")
  assert.equal(refineShippoStatus("TRANSIT", "OutForDelivery"), "OUT_FOR_DELIVERY")
  assert.equal(refineShippoStatus("TRANSIT", "InTransit"), "TRANSIT")
  assert.equal(refineShippoStatus("DELIVERED", "OutForDelivery"), "DELIVERED")
})

test("free-text carrier summaries fold into the same vocabulary", () => {
  assert.equal(mapTrackingText("Out for delivery"), "OUT_FOR_DELIVERY")
  assert.equal(mapTrackingText("Delivered, Left with Individual"), "DELIVERED")
  assert.equal(mapTrackingText("Delivery exception — action required"), "FAILURE")
  assert.equal(mapTrackingText("Shipping Label Created, USPS Awaiting Item"), "PRE_TRANSIT")
  assert.equal(mapTrackingText("Arrived at USPS Regional Facility"), "TRANSIT")
  assert.equal(mapTrackingText("Your package is returning to sender"), "RETURNED")
  assert.equal(mapTrackingText(""), "UNKNOWN")
})

test("carrier statuses drive package states; PRE_TRANSIT and UNKNOWN do not move the package", () => {
  assert.equal(packageStateForCarrierStatus("TRANSIT"), "in_transit")
  assert.equal(packageStateForCarrierStatus("OUT_FOR_DELIVERY"), "out_for_delivery")
  assert.equal(packageStateForCarrierStatus("DELIVERED"), "delivered")
  assert.equal(packageStateForCarrierStatus("RETURNED"), "exception")
  assert.equal(packageStateForCarrierStatus("FAILURE"), "exception")
  assert.equal(packageStateForCarrierStatus("PRE_TRANSIT"), null)
  assert.equal(packageStateForCarrierStatus("UNKNOWN"), null)
})

// ---------------------------------------------------------------------------
// The decider — idempotency, ordering, terminality
// ---------------------------------------------------------------------------

test("replay of the current event is a refresh, never a second transition", () => {
  const current = { state: "in_transit", trackingStatus: "TRANSIT", lastEventAt: "2026-10-25T12:00:00.000Z" }
  const d = decideTrackingTransition(current, obs())
  assert.equal(d.action, "refresh")
})

test("an older in_transit arriving after delivered is stale — no regression", () => {
  const current = { state: "delivered", trackingStatus: "DELIVERED", lastEventAt: "2026-10-26T09:00:00.000Z" }
  const d = decideTrackingTransition(current, obs({ at: "2026-10-25T12:00:00.000Z" }))
  assert.equal(d.action, "ignore")
  assert.equal(d.reason, "terminal")
})

test("out-of-order: delivered lands first, the trailing older transit is dropped by time", () => {
  // The delivered observation carries the LATER event time; it is
  // applied from label_available directly (carriers skip states).
  const before = { state: "label_available", trackingStatus: null, lastEventAt: null }
  const delivered = decideTrackingTransition(
    before,
    obs({ status: "DELIVERED", rawStatus: "DELIVERED", at: "2026-10-26T09:00:00.000Z" }),
  )
  assert.equal(delivered.action, "transition")
  assert.equal(delivered.toState, "delivered")
  // The in_transit written earlier by the carrier arrives second,
  // with its earlier event time — against a terminal package it is
  // ignored; against a hypothetical non-terminal one it is stale.
  const after = { state: "in_transit", trackingStatus: "TRANSIT", lastEventAt: "2026-10-26T09:00:00.000Z" }
  const stale = decideTrackingTransition(after, obs({ at: "2026-10-25T12:00:00.000Z" }))
  assert.equal(stale.action, "ignore") // older than the last applied event — stale, changes nothing
  assert.equal(stale.reason, "stale")
  const ofd = { state: "out_for_delivery", trackingStatus: "OUT_FOR_DELIVERY", lastEventAt: "2026-10-26T08:00:00.000Z" }
  const regress = decideTrackingTransition(ofd, obs({ at: "2026-10-25T12:00:00.000Z" }))
  assert.equal(regress.action, "ignore")
})

test("a lower-rank event without time proof cannot regress a higher state", () => {
  const current = { state: "out_for_delivery", trackingStatus: "OUT_FOR_DELIVERY", lastEventAt: null }
  const d = decideTrackingTransition(current, obs({ at: null }))
  assert.equal(d.action, "ignore")
  assert.equal(d.reason, "regression")
})

test("PRE_TRANSIT records the observed status without moving the package or notifying", () => {
  const current = { state: "label_available", trackingStatus: null, lastEventAt: null }
  const d = decideTrackingTransition(current, obs({ status: "PRE_TRANSIT", rawStatus: "PRE_TRANSIT" }))
  assert.equal(d.action, "refresh")
  assert.equal(d.trackingStatus, "PRE_TRANSIT")
})

test("pre-label packages take no carrier signal", () => {
  const current = { state: "ready_for_label", trackingStatus: null, lastEventAt: null }
  const d = decideTrackingTransition(current, obs())
  assert.equal(d.action, "ignore")
  assert.equal(d.reason, "pre_label")
})

test("exception is lateral: a newer failure moves an in-transit package, and it can recover", () => {
  const inTransit = { state: "in_transit", trackingStatus: "TRANSIT", lastEventAt: "2026-10-25T12:00:00.000Z" }
  const fail = decideTrackingTransition(
    inTransit,
    obs({ status: "FAILURE", rawStatus: "FAILURE", at: "2026-10-25T18:00:00.000Z" }),
  )
  assert.equal(fail.action, "transition")
  assert.equal(fail.toState, "exception")
  const inException = { state: "exception", trackingStatus: "FAILURE", lastEventAt: "2026-10-25T18:00:00.000Z" }
  const recover = decideTrackingTransition(
    inException,
    obs({ status: "TRANSIT", at: "2026-10-26T08:00:00.000Z" }),
  )
  assert.equal(recover.action, "transition")
  assert.equal(recover.toState, "in_transit")
  // But an OLDER transit cannot pull it out of exception.
  const staleRecover = decideTrackingTransition(
    inException,
    obs({ status: "TRANSIT", at: "2026-10-25T10:00:00.000Z" }),
  )
  assert.equal(staleRecover.action, "ignore")
})

// ---------------------------------------------------------------------------
// The writer — notifications once, mirror rule, sources converge
// ---------------------------------------------------------------------------

test("writer: transition writes state and emits exactly one notification across replays", async () => {
  const p = pkg()
  const store = fakeStore([p])
  const first = await applyTrackingObservation(store, p, obs())
  assert.equal(first.decision.action, "transition")
  assert.equal(first.notified, "shipped")
  assert.equal(first.effectEmitted, true)
  assert.equal(p.state, "in_transit")
  assert.equal(store.effects.length, 1)

  // The carrier repeats the same event (webhook redelivery): the
  // package state does not change and no second email is emitted.
  const replay = await applyTrackingObservation(store, p, obs())
  assert.equal(replay.decision.action, "refresh")
  assert.equal(replay.notified, null)
  assert.equal(store.effects.length, 1)
  assert.equal(p.state, "in_transit")
})

test("writer: delivered first, stale transit second — delivered stands, one notification", async () => {
  const p = pkg()
  const store = fakeStore([p])
  await applyTrackingObservation(
    store,
    p,
    obs({ status: "DELIVERED", rawStatus: "DELIVERED", at: "2026-10-26T09:00:00.000Z", detail: "Delivered" }),
  )
  assert.equal(p.state, "delivered")
  const stale = await applyTrackingObservation(store, p, obs({ at: "2026-10-25T12:00:00.000Z" }))
  assert.equal(stale.decision.action, "ignore")
  assert.equal(p.state, "delivered")
  assert.deepEqual(store.effects.map((e) => e.kind), ["delivered"])
})

test("writer: missed-event recovery — a refresh observation applies through the same writer", async () => {
  const p = pkg({ state: "label_available", trackingStatus: "PRE_TRANSIT" })
  const store = fakeStore([p])
  // No webhook ever arrived; the refresh door asks the carrier and
  // learns the parcel is already out for delivery.
  const recovered = await applyTrackingObservation(
    store,
    p,
    obs({
      status: "OUT_FOR_DELIVERY",
      rawStatus: "TRANSIT",
      at: "2026-10-26T07:30:00.000Z",
      source: "cron_refresh",
      detail: "Out for delivery",
    }),
  )
  assert.equal(recovered.decision.action, "transition")
  assert.equal(p.state, "out_for_delivery")
  assert.equal(recovered.notified, "out_for_delivery")
  assert.equal(store.effects.length, 1)
})

test("writer: the legacy scalar mirror is written only for single-package orders", async () => {
  const single = pkg()
  const singleStore = fakeStore([single], { orderPackageCount: 1 })
  await applyTrackingObservation(singleStore, single, obs())
  assert.equal(singleStore.mirrorCalls.length, 1)
  assert.equal(singleStore.mirrorCalls[0].trackingStatus, "TRANSIT")

  const multi = pkg()
  const multiStore = fakeStore([multi], { orderPackageCount: 3 })
  await applyTrackingObservation(multiStore, multi, obs())
  assert.equal(multiStore.mirrorCalls.length, 0)
})

test("writer: PRE_TRANSIT from the label's first carrier scan is recorded without a shipped email", async () => {
  const p = pkg()
  const store = fakeStore([p])
  const r = await applyTrackingObservation(
    store,
    p,
    obs({ status: "PRE_TRANSIT", rawStatus: "PRE_TRANSIT", detail: "Shipping label created" }),
  )
  assert.equal(r.decision.action, "refresh")
  assert.equal(p.state, "label_available")
  assert.equal(p.trackingStatus, "PRE_TRANSIT")
  assert.equal(store.effects.length, 0)
})

// ---------------------------------------------------------------------------
// Derivation matrix
// ---------------------------------------------------------------------------

const states = (...ss) => ss.map((state) => ({ state }))

test("derivation: no packages derives nothing (surfaces fall back, never invent)", () => {
  assert.equal(deriveOrderFulfillment([]), null)
  assert.equal(deriveOrderFulfillment(states("cancelled", "cancelled")), null)
})

test("derivation: nothing labeled is preparing", () => {
  const d = deriveOrderFulfillment(states("awaiting_eligibility", "ready_for_label", "ready_for_label"))
  assert.equal(d.state, "preparing")
})

test("derivation: some labeled or in motion is partially shipped", () => {
  assert.equal(deriveOrderFulfillment(states("label_available", "ready_for_label"))?.state, "partially_shipped")
  assert.equal(deriveOrderFulfillment(states("in_transit", "ready_for_label", "awaiting_eligibility"))?.state, "partially_shipped")
})

test("derivation: all in motion is shipped", () => {
  const d = deriveOrderFulfillment(states("in_transit", "out_for_delivery", "in_transit"))
  assert.equal(d.state, "shipped")
})

test("derivation: partial delivery matrix — 1 of 3, 2 of 3, all 3", () => {
  const one = deriveOrderFulfillment(states("delivered", "in_transit", "label_available"))
  assert.equal(one.state, "partially_delivered")
  assert.match(one.label, /1 of 3/)
  const two = deriveOrderFulfillment(states("delivered", "delivered", "in_transit"))
  assert.equal(two.state, "partially_delivered")
  assert.match(two.label, /2 of 3/)
  const all = deriveOrderFulfillment(states("delivered", "delivered", "delivered"))
  assert.equal(all.state, "delivered")
})

test("derivation: a single delivered package is the order delivered; a single in-transit is shipped", () => {
  assert.equal(deriveOrderFulfillment(states("delivered"))?.state, "delivered")
  assert.equal(deriveOrderFulfillment(states("in_transit"))?.state, "shipped")
})

// ---------------------------------------------------------------------------
// Presentation
// ---------------------------------------------------------------------------

test("carrier tracking urls: one definition, honest null for unknown carriers", () => {
  assert.match(carrierTrackingUrl("USPS", "9400"), /tools\.usps\.com/)
  assert.match(carrierTrackingUrl("UPS", "1Z999"), /ups\.com\/track/)
  assert.match(carrierTrackingUrl("FedEx", "123"), /fedex\.com/)
  assert.equal(carrierTrackingUrl("Some Local Courier", "123"), null)
  assert.equal(carrierTrackingUrl("USPS", ""), null)
  assert.equal(packageStatusLabel("label_available", "PRE_TRANSIT"), "Label created — awaiting carrier pickup")
  assert.equal(packageStatusLabel("in_transit", "TRANSIT"), "In transit")
  assert.equal(packageStatusLabel("delivered", "DELIVERED"), "Delivered")
})
