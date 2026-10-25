// ---------------------------------------------------------------------------
// fulfillment-label.test.mjs — automated evidence for the Marketplace
// Closed-Loop Contract step 9 (label purchase / reprint /
// unknown-outcome recovery), against the PURE core the routes run
// (no DB, no Next runtime, no network):
//
//   node --test scripts/fulfillment-label.test.mjs
//
//   Purchase: a ready_for_label package walks to label_available,
//     buying the rate its accepted service snapshot chose, with the
//     attempt recorded before the provider call.
//   Idempotency: a retry after a confirmed purchase returns the
//     stored label with ZERO further provider calls.
//   Unknown outcomes: a buy whose response was lost reconciles on
//     retry — the provider's own records are adopted, never re-bought.
//     The same for a shipment creation whose response was lost.
//   Reprint: resolves the stored file with no provider at all, and
//     answers honestly when no label exists yet.
//   Guards: wrong-state purchases are refused; a non-owner seller is
//     refused everywhere; a definite provider refusal returns the
//     package to ready_for_label for a clean retry.
// ---------------------------------------------------------------------------

import { test } from "node:test"
import assert from "node:assert/strict"

import {
  attemptKeyFor,
  purchasePackageLabel,
  resolveLabelPrint,
} from "../src/lib/fulfillment/label-core.ts"

const RATES = [
  { rateId: "rate-ground", provider: "USPS", service: "Priority Mail", amountCents: 925 },
  { rateId: "rate-express", provider: "USPS", service: "Priority Mail Express", amountCents: 2900 },
]

function basePackage(overrides = {}) {
  return {
    id: "pkg-1",
    tenantId: "tenant-1",
    orderId: "order-1",
    sellerId: "seller-a",
    state: "ready_for_label",
    fulfillmentMethod: "ship",
    origin: { name: "Seller A", street: "10 Oak St", city: "Memphis", state: "TN", zip: "38116" },
    parcel: { weightLb: 2, lengthIn: 8, widthIn: 6, heightIn: 4 },
    serviceLevel: "expedited",
    service: { rate_key: "usps|priority-mail", provider: "USPS", service: "Priority Mail", tier: "expedited" },
    trackingNumber: null,
    carrier: null,
    labelId: null,
    labelUrl: null,
    shipTo: { name: "Buyer", street1: "1 Main St", city: "Nashville", state: "TN", zip: "37201", country: "US" },
    ...overrides,
  }
}

/** In-memory LabelStore mirroring SqlLabelStore's semantics. */
function fakeStore(pkg, { orderPackageCount = 1 } = {}) {
  return {
    pkg,
    attempt: null,
    mirrorCalls: [],
    async loadAttempt() {
      return this.attempt
    },
    async claim(packageId, attemptKey) {
      if (this.pkg.state === "ready_for_label") {
        this.pkg.state = "label_requested"
        this.attempt = { attemptKey, status: "started", shipmentId: null, rateId: null, transactionId: null, error: null }
        return { claimed: true, attempt: this.attempt }
      }
      return { claimed: false, attempt: this.attempt }
    },
    async recordShipment(packageId, attemptKey, shipmentId, rateId) {
      this.attempt.shipmentId = shipmentId
      this.attempt.rateId = rateId
      this.attempt.status = "shipment_recorded"
    },
    async recordAttempt(packageId, attemptKey, patch) {
      Object.assign(this.attempt, patch)
    },
    async saveLabel(packageId, attemptKey, label) {
      this.pkg.state = "label_available"
      this.pkg.labelId = label.transactionId
      this.pkg.labelUrl = label.labelUrl
      this.pkg.trackingNumber = label.trackingNumber
      this.pkg.carrier = label.carrier
      this.attempt.status = "confirmed"
      this.attempt.transactionId = label.transactionId
      if (orderPackageCount === 1) {
        this.mirrorCalls.push({ orderId: this.pkg.orderId, trackingNumber: label.trackingNumber, carrier: label.carrier })
      }
    },
    async revertToReady(packageId, attemptKey, error) {
      this.pkg.state = "ready_for_label"
      if (this.attempt) {
        this.attempt.status = "failed"
        this.attempt.error = error
      }
    },
  }
}

function unknownErr(msg = "request timed out") {
  const e = new Error(msg)
  e.name = "ProviderUnknownOutcomeError"
  e.unknownOutcome = true
  return e
}

/** In-memory Shippo-shaped provider with call counters and
 *  scriptable failure modes. */
function fakeProvider() {
  return {
    counts: { createShipment: 0, buyLabel: 0, getShipment: 0, findShipment: 0, findTx: 0 },
    shipments: new Map(), // shipmentId -> {shipmentId, rates, attemptKey}
    byAttempt: new Map(), // attemptKey -> shipmentId
    transactions: [], // {rateId, label}
    failCreate: null, // 'unknown-after-landing'
    failBuy: null, // 'unknown-after-landing' | 'definite'
    _shipSeq: 0,
    _txSeq: 0,
    async createShipment(input) {
      this.counts.createShipment++
      const shipmentId = `ship-${++this._shipSeq}`
      const shipment = { shipmentId, rates: RATES, attemptKey: input.attemptKey }
      this.shipments.set(shipmentId, shipment)
      this.byAttempt.set(input.attemptKey, shipmentId)
      if (this.failCreate === "unknown-after-landing") throw unknownErr("shipment response lost")
      return { shipmentId, rates: RATES }
    },
    async getShipment(shipmentId) {
      this.counts.getShipment++
      const s = this.shipments.get(shipmentId)
      return s ? { shipmentId: s.shipmentId, rates: s.rates } : null
    },
    async findShipmentByAttemptKey(attemptKey) {
      this.counts.findShipment++
      const id = this.byAttempt.get(attemptKey)
      if (!id) return null
      const s = this.shipments.get(id)
      return { shipmentId: s.shipmentId, rates: s.rates }
    },
    async findTransactionForRates(rateIds) {
      this.counts.findTx++
      const hit = this.transactions.find((t) => rateIds.includes(t.rateId))
      return hit ? hit.label : null
    },
    async buyLabel(rateId, attemptKey) {
      this.counts.buyLabel++
      const rate = RATES.find((r) => r.rateId === rateId)
      const label = {
        transactionId: `tx-${++this._txSeq}`,
        labelUrl: "https://shippo-delivery.s3.amazonaws.com/label.pdf",
        trackingNumber: "9400100000000000000001",
        trackingUrl: "https://tools.usps.com/track/9400",
        carrier: rate.provider,
        service: rate.service,
        rateCents: rate.amountCents,
        testMode: true,
      }
      if (this.failBuy === "definite") throw new Error("shippo_label_failed:address invalid")
      this.transactions.push({ rateId, label })
      if (this.failBuy === "unknown-after-landing") throw unknownErr("transaction response lost")
      return label
    },
  }
}

const sellerA = { kind: "seller", sellerId: "seller-a" }

test("purchase happy path: state walk, snapshot rate chosen, attempt confirmed, single-package mirror", async () => {
  const pkg = basePackage()
  const store = fakeStore(pkg)
  const provider = fakeProvider()
  const out = await purchasePackageLabel({ store, provider }, pkg, sellerA)
  assert.equal(out.ok, true)
  assert.equal(out.outcome, "purchased")
  assert.equal(out.state, "label_available")
  assert.equal(pkg.state, "label_available")
  assert.equal(pkg.trackingNumber, "9400100000000000000001")
  assert.equal(pkg.labelId, "tx-1")
  // The accepted snapshot's service (Priority Mail, 925) wins over the
  // dearer Express rate — not the platform's cheapest-default reroll.
  assert.equal(out.label.rateCents, 925)
  assert.equal(provider.counts.createShipment, 1)
  assert.equal(provider.counts.buyLabel, 1)
  assert.equal(store.attempt.status, "confirmed")
  assert.equal(store.attempt.shipmentId, "ship-1")
  assert.equal(store.attempt.rateId, "rate-ground")
  assert.equal(store.mirrorCalls.length, 1)
  assert.equal(attemptKeyFor(pkg.id), "label-purchase:pkg-1")
})

test("retry after a confirmed purchase returns the existing label — zero new provider calls", async () => {
  const pkg = basePackage()
  const store = fakeStore(pkg)
  const provider = fakeProvider()
  const first = await purchasePackageLabel({ store, provider }, pkg, sellerA)
  assert.equal(first.ok, true)
  const countsAfterFirst = { ...provider.counts }
  const second = await purchasePackageLabel({ store, provider }, pkg, sellerA)
  assert.equal(second.ok, true)
  assert.equal(second.outcome, "existing")
  assert.equal(second.label.trackingNumber, "9400100000000000000001")
  assert.deepEqual(provider.counts, countsAfterFirst)
})

test("unknown buy outcome: retry reconciles and ADOPTS the landed transaction — no second buy", async () => {
  const pkg = basePackage()
  const store = fakeStore(pkg)
  const provider = fakeProvider()
  provider.failBuy = "unknown-after-landing"
  const first = await purchasePackageLabel({ store, provider }, pkg, sellerA)
  assert.equal(first.ok, false)
  assert.equal(first.reason, "unknown_outcome")
  assert.equal(first.retryable, true)
  assert.equal(pkg.state, "label_requested")
  assert.equal(store.attempt.status, "unknown")
  assert.equal(provider.counts.buyLabel, 1)

  provider.failBuy = null
  const second = await purchasePackageLabel({ store, provider }, pkg, sellerA)
  assert.equal(second.ok, true)
  assert.equal(second.outcome, "adopted")
  assert.equal(second.label.transactionId, "tx-1")
  assert.equal(pkg.state, "label_available")
  assert.equal(store.attempt.status, "confirmed")
  // The headline invariant: still exactly ONE buy and ONE shipment.
  assert.equal(provider.counts.buyLabel, 1)
  assert.equal(provider.counts.createShipment, 1)
  assert.ok(provider.counts.findTx >= 1)
})

test("unknown shipment outcome: retry adopts the landed shipment by attempt key, then buys once", async () => {
  const pkg = basePackage()
  const store = fakeStore(pkg)
  const provider = fakeProvider()
  provider.failCreate = "unknown-after-landing"
  const first = await purchasePackageLabel({ store, provider }, pkg, sellerA)
  assert.equal(first.ok, false)
  assert.equal(first.reason, "unknown_outcome")
  assert.equal(pkg.state, "label_requested")
  assert.equal(provider.counts.buyLabel, 0)

  provider.failCreate = null
  const second = await purchasePackageLabel({ store, provider }, pkg, sellerA)
  assert.equal(second.ok, true)
  assert.equal(second.outcome, "purchased")
  assert.equal(provider.counts.createShipment, 1) // adopted, never recreated
  assert.equal(provider.counts.buyLabel, 1)
  assert.equal(store.attempt.shipmentId, "ship-1")
})

test("reprint resolves the stored file with no provider, and answers honestly before purchase", async () => {
  const pkg = basePackage()
  const store = fakeStore(pkg)
  const provider = fakeProvider()
  const before = resolveLabelPrint(pkg, sellerA)
  assert.equal(before.ok, false)
  assert.equal(before.reason, "no_label")

  await purchasePackageLabel({ store, provider }, pkg, sellerA)
  const countsAfterBuy = { ...provider.counts }
  const print = resolveLabelPrint(pkg, sellerA)
  assert.equal(print.ok, true)
  assert.equal(print.labelUrl, "https://shippo-delivery.s3.amazonaws.com/label.pdf")
  assert.equal(print.trackingNumber, "9400100000000000000001")
  assert.deepEqual(provider.counts, countsAfterBuy) // reprint bought nothing
})

test("wrong-state purchases are refused with zero provider calls", async () => {
  for (const state of ["awaiting_eligibility", "cancelled", "exception"]) {
    const pkg = basePackage({ state })
    const store = fakeStore(pkg)
    const provider = fakeProvider()
    const out = await purchasePackageLabel({ store, provider }, pkg, sellerA)
    assert.equal(out.ok, false, state)
    assert.equal(out.reason, "wrong_state", state)
    assert.equal(provider.counts.createShipment, 0)
    assert.equal(provider.counts.buyLabel, 0)
  }
})

test("pickup packages never take a label", async () => {
  const pkg = basePackage({ fulfillmentMethod: "pickup" })
  const out = await purchasePackageLabel({ store: fakeStore(pkg), provider: fakeProvider() }, pkg, sellerA)
  assert.equal(out.ok, false)
  assert.equal(out.reason, "pickup_package")
})

test("non-owner seller is refused purchase and print; the owner and admin are not", async () => {
  const pkg = basePackage()
  const store = fakeStore(pkg)
  const provider = fakeProvider()
  const stranger = { kind: "seller", sellerId: "seller-b" }
  const out = await purchasePackageLabel({ store, provider }, pkg, stranger)
  assert.equal(out.ok, false)
  assert.equal(out.reason, "not_owner")
  assert.equal(provider.counts.createShipment, 0)
  assert.equal(resolveLabelPrint(pkg, stranger).reason, "not_owner")
  const adminOut = await purchasePackageLabel({ store, provider }, pkg, { kind: "admin" })
  assert.equal(adminOut.ok, true)
})

test("definite provider refusal: package returns to ready_for_label and a retry succeeds", async () => {
  const pkg = basePackage()
  const store = fakeStore(pkg)
  const provider = fakeProvider()
  provider.failBuy = "definite"
  const first = await purchasePackageLabel({ store, provider }, pkg, sellerA)
  assert.equal(first.ok, false)
  assert.equal(first.reason, "provider_failed")
  assert.equal(pkg.state, "ready_for_label")
  assert.equal(store.attempt.status, "failed")

  provider.failBuy = null
  const second = await purchasePackageLabel({ store, provider }, pkg, sellerA)
  assert.equal(second.ok, true)
  assert.equal(second.outcome, "purchased")
  assert.equal(provider.counts.buyLabel, 2)
})

test("multi-package order: no scalar tracking mirror is written", async () => {
  const pkg = basePackage()
  const store = fakeStore(pkg, { orderPackageCount: 2 })
  const provider = fakeProvider()
  const out = await purchasePackageLabel({ store, provider }, pkg, sellerA)
  assert.equal(out.ok, true)
  assert.equal(store.mirrorCalls.length, 0)
})
