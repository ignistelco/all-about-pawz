// ---------------------------------------------------------------------------
// paypal-checkout.test.mjs — automated evidence for the PayPal custom
// payment method on the custom checkout page, against the PURE core
// the pipeline is built from (no DB, no PayPal, no Next runtime):
//
//   node --test scripts/paypal-checkout.test.mjs
//
//   Create (quote lock): purchase units are built ONLY from the
//     recomputed quote and sum EXACTLY to its dueCents — per-seller
//     breakdown, pro-rata deduction allocation with remainder
//     absorption, zero-net units omitted, broken quotes refused.
//     The stale-revision refusal itself lives in the pipeline and is
//     asserted structurally below (the 409 gate precedes any PayPal
//     order creation).
//   Confirm (return): a cancelled return NEVER captures; capture
//     verification finalizes ONLY on status + amount + currency all
//     matching the persisted expectation; a duplicate delivery
//     finalizes exactly once (already-paid short-circuit).
//   State (research §7.1): `paid` derives ONLY from our persisted
//     paid flag — a provider COMPLETED our finalize hasn't applied
//     is pending_resolution, never success.
//   Webhook: only a completed capture may drive the verified
//     reconcile; an APPROVED event never captures.
// ---------------------------------------------------------------------------

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

import {
  captureDecisionFor,
  centsToPaypalAmount,
  expectedPaypalDueCents,
  paypalAmountToCents,
  paypalPurchaseUnitsFor,
  paypalReturnDecisionFor,
  paypalStateFor,
  paypalWebhookActionFor,
} from "../src/lib/shop/paypal-checkout-core.ts"

// --- Fixtures ---------------------------------------------------------------

function makeGroup(groupKey, sellerId, shippingCents) {
  return {
    groupKey,
    sellerId,
    sellerName: sellerId ? `Seller ${sellerId}` : "All About Pawz",
    origin: { name: "Origin", city: "Memphis", state: "TN", zip: "38104" },
    parcel: { weightLb: 1, lengthIn: 6, widthIn: 4, heightIn: 4 },
    lineProductIds: [],
    options: [],
    selectedRateKey: shippingCents > 0 ? "shippo|ground" : null,
    shippingCents,
    ratedCents: shippingCents,
    unavailable: null,
  }
}

function makeQuote({ lines, groups, discountCents = 0, giftCardAppliedCents = 0 }) {
  const subtotalCents = lines.reduce((n, l) => n + l.lineTotalCents, 0)
  const shippingCents = groups.reduce((n, g) => n + g.shippingCents, 0)
  const totalCents = Math.max(0, subtotalCents - discountCents + shippingCents)
  const dueCents = totalCents - giftCardAppliedCents
  return {
    version: 1,
    revision: "rev-test",
    issuedAt: "2026-10-25T00:00:00.000Z",
    expiresAt: "2026-10-25T00:30:00.000Z",
    deliveryMethod: "ship",
    lines,
    groups,
    subtotalCents,
    discountCents,
    discount: null,
    discountRefusal: null,
    shippingCents,
    shippingComplete: true,
    shippingWaivedByClub: false,
    taxCents: null,
    taxBehavior: "inclusive",
    taxSource: null,
    taxBasisZip: "38104",
    giftCard: null,
    giftCardRefusal: null,
    giftCardAppliedCents,
    totalCents,
    dueCents,
    giftCardOnly: giftCardAppliedCents > 0 && dueCents === 0,
  }
}

function line(productId, groupKey, cents, sellerId = null) {
  return {
    productId,
    name: productId,
    image: null,
    quantity: 1,
    unitCents: cents,
    catalogItemId: null,
    sellerId,
    lineTotalCents: cents,
    groupKey,
  }
}

// --- Amounts ------------------------------------------------------------------

test("amounts: PayPal strings parse to exact cents; junk parses to null", () => {
  assert.equal(paypalAmountToCents("18.34"), 1834)
  assert.equal(paypalAmountToCents("0.50"), 50)
  assert.equal(paypalAmountToCents("1200"), 120000)
  assert.equal(paypalAmountToCents("1.5"), 150)
  assert.equal(paypalAmountToCents("18.345"), null)
  assert.equal(paypalAmountToCents("$18.34"), null)
  assert.equal(paypalAmountToCents(""), null)
  assert.equal(paypalAmountToCents(null), null)
  assert.equal(centsToPaypalAmount(1834), "18.34")
  // Round-trip over the mock-up's totals.
  for (const c of [1110, 999, 695, 1834, 50]) {
    assert.equal(paypalAmountToCents(centsToPaypalAmount(c)), c)
  }
})

// --- Purchase units -------------------------------------------------------------

test("units: single seller group — breakdown sums to the amount, total = due", () => {
  const g = makeGroup("seller-a@38104", "seller-a", 695)
  const q = makeQuote({ lines: [line("p1", g.groupKey, 1110, "seller-a")], groups: [g], discountCents: 111 })
  assert.equal(q.dueCents, 1694)
  const r = paypalPurchaseUnitsFor(q)
  assert.equal(r.ok, true)
  assert.equal(r.units.length, 1)
  const u = r.units[0]
  assert.equal(u.itemTotalCents, 1110)
  assert.equal(u.shippingCents, 695)
  assert.equal(u.discountCents, 111)
  assert.equal(u.amountCents, 1694)
  assert.equal(u.itemTotalCents + u.shippingCents - u.discountCents, u.amountCents)
})

test("units: multi-seller — deductions allocate pro-rata, remainder absorbed, sum EXACT", () => {
  const g1 = makeGroup("seller-a@38104", "seller-a", 400)
  const g2 = makeGroup("house@38104", null, 300)
  const q = makeQuote({
    lines: [line("p1", g1.groupKey, 3000, "seller-a"), line("p2", g2.groupKey, 1000)],
    groups: [g1, g2],
    discountCents: 200,
    giftCardAppliedCents: 300,
  })
  assert.equal(q.dueCents, 4200)
  const r = paypalPurchaseUnitsFor(q)
  assert.equal(r.ok, true)
  assert.equal(r.units.length, 2)
  assert.equal(r.units.reduce((n, u) => n + u.amountCents, 0), q.dueCents)
  // Every unit's breakdown is internally exact (PayPal rejects otherwise).
  for (const u of r.units) {
    assert.equal(u.itemTotalCents + u.shippingCents - u.discountCents, u.amountCents)
    assert.ok(u.amountCents > 0)
  }
  // Pro-rata: the $40 group carries 3/4 of the $5 deductions (±1 cent).
  assert.ok(Math.abs(r.units[0].discountCents - 375) <= 1)
  assert.equal(r.units[0].discountCents + r.units[1].discountCents, 500)
})

test("units: a group fully covered by the gift card is omitted, never zero-charged", () => {
  const g1 = makeGroup("seller-a@38104", "seller-a", 0)
  const g2 = makeGroup("house@38104", null, 500)
  const q = makeQuote({
    lines: [line("p1", g1.groupKey, 500, "seller-a"), line("p2", g2.groupKey, 2000)],
    groups: [g1, g2],
    giftCardAppliedCents: 2500,
  })
  assert.equal(q.dueCents, 500) // the shipping the card doesn't cover
  const r = paypalPurchaseUnitsFor(q)
  assert.equal(r.ok, true)
  assert.deepEqual(r.omittedGroupKeys, [g1.groupKey])
  assert.equal(r.units.length, 1)
  assert.equal(r.units[0].amountCents, 500)
})

test("units: pickup with no groups charges one house unit at the due amount", () => {
  const q = makeQuote({ lines: [line("p1", "house@unset", 1200)], groups: [] })
  const r = paypalPurchaseUnitsFor(q)
  assert.equal(r.ok, true)
  assert.equal(r.units.length, 1)
  assert.equal(r.units[0].amountCents, 1200)
})

test("units: a broken quote (deductions exceed a group's value) is refused", () => {
  const g = makeGroup("seller-a@38104", "seller-a", 0)
  const q = makeQuote({ lines: [line("p1", g.groupKey, 100, "seller-a")], groups: [g] })
  q.discountCents = 500 // impossible from computeQuoteTotals — defensive
  const r = paypalPurchaseUnitsFor(q)
  assert.equal(r.ok, false)
})

// --- Expected due ---------------------------------------------------------------

test("expected due: order total less the recorded gift-card tender", () => {
  assert.equal(expectedPaypalDueCents({ totalCents: 2000, giftCardAppliedCents: 500 }), 1500)
  assert.equal(expectedPaypalDueCents({ totalCents: 2000, giftCardAppliedCents: null }), 2000)
  assert.equal(expectedPaypalDueCents({ totalCents: 2000, giftCardAppliedCents: 2500 }), 0)
  assert.equal(expectedPaypalDueCents({ totalCents: null, giftCardAppliedCents: 0 }), null)
})

// --- Capture verification ---------------------------------------------------------

const facts = (over = {}) => ({
  orderStatus: "COMPLETED",
  capturedCents: 1834,
  captureCurrency: "USD",
  capturePending: false,
  captureDeclined: false,
  ...over,
})

test("capture: verified COMPLETED capture at the exact amount + currency finalizes", () => {
  const d = captureDecisionFor({ orderPaid: false, expectedDueCents: 1834, facts: facts() })
  assert.equal(d.action, "finalize")
})

test("capture: amount mismatch NEVER finalizes", () => {
  for (const bad of [1833, 1835, 1, 0]) {
    const d = captureDecisionFor({ orderPaid: false, expectedDueCents: 1834, facts: facts({ capturedCents: bad }) })
    assert.equal(d.action, "refuse", `captured=${bad}`)
  }
})

test("capture: currency mismatch NEVER finalizes", () => {
  const d = captureDecisionFor({ orderPaid: false, expectedDueCents: 1834, facts: facts({ captureCurrency: "EUR" }) })
  assert.equal(d.action, "refuse")
})

test("capture: unverifiable expectation (unknown order total) refuses", () => {
  const d = captureDecisionFor({ orderPaid: false, expectedDueCents: null, facts: facts() })
  assert.equal(d.action, "refuse")
})

test("capture: duplicate delivery finalizes exactly once — already-paid short-circuits", () => {
  const d = captureDecisionFor({ orderPaid: true, expectedDueCents: 1834, facts: facts() })
  assert.equal(d.action, "already_paid")
  // Even a garbage second delivery can't un-finalize or re-finalize.
  const d2 = captureDecisionFor({ orderPaid: true, expectedDueCents: null, facts: facts({ capturedCents: 1, captureCurrency: "EUR" }) })
  assert.equal(d2.action, "already_paid")
})

test("capture: pending capture is pending_resolution material, never a finalize or a failure", () => {
  const d = captureDecisionFor({
    orderPaid: false,
    expectedDueCents: 1834,
    facts: facts({ capturedCents: null, capturePending: true }),
  })
  assert.equal(d.action, "pending")
})

test("capture: declined capture refuses; unapproved order is simply not captured", () => {
  const declined = captureDecisionFor({
    orderPaid: false,
    expectedDueCents: 1834,
    facts: facts({ capturedCents: null, captureDeclined: true }),
  })
  assert.equal(declined.action, "refuse")
  const approved = captureDecisionFor({
    orderPaid: false,
    expectedDueCents: 1834,
    facts: facts({ orderStatus: "APPROVED", capturedCents: null }),
  })
  assert.equal(approved.action, "not_captured")
  const created = captureDecisionFor({
    orderPaid: false,
    expectedDueCents: 1834,
    facts: facts({ orderStatus: "CREATED", capturedCents: null }),
  })
  assert.equal(created.action, "not_captured")
})

// --- Return decisions -------------------------------------------------------------

test("return: a cancelled return NEVER captures — order stays unpaid, retry offered", () => {
  assert.deepEqual(paypalReturnDecisionFor({ token: "PAYPAL-ORDER-1", cancelled: true }), { action: "cancelled" })
  assert.deepEqual(paypalReturnDecisionFor({ token: "PAYPAL-ORDER-1", cancelled: false }), { action: "confirm" })
  assert.deepEqual(paypalReturnDecisionFor({ token: null, cancelled: false }), { action: "unmatched" })
})

// --- State mapping ------------------------------------------------------------------

test("state: paid comes ONLY from our persisted paid flag", () => {
  assert.equal(paypalStateFor({ orderPaid: true, providerStatus: "CREATED", cancelled: false, expired: false }), "paid")
  // Provider says COMPLETED but our finalize hasn't applied: pending, NOT success.
  assert.equal(paypalStateFor({ orderPaid: false, providerStatus: "COMPLETED", cancelled: false, expired: false }), "pending_resolution")
  assert.equal(paypalStateFor({ orderPaid: false, providerStatus: "APPROVED", cancelled: false, expired: false }), "pending_resolution")
})

test("state: cancelled → failed (didn't complete); created → collecting; voided → expired", () => {
  assert.equal(paypalStateFor({ orderPaid: false, providerStatus: "CREATED", cancelled: true, expired: false }), "failed")
  assert.equal(paypalStateFor({ orderPaid: false, providerStatus: "CREATED", cancelled: false, expired: false }), "collecting")
  assert.equal(paypalStateFor({ orderPaid: false, providerStatus: "VOIDED", cancelled: false, expired: false }), "abandoned_expired")
  assert.equal(paypalStateFor({ orderPaid: false, providerStatus: "PAYER_ACTION_REQUIRED", cancelled: false, expired: false }), "awaiting_authentication")
})

// --- Webhook actions ------------------------------------------------------------------

test("webhook: only a completed capture reconciles; approval never captures", () => {
  assert.equal(paypalWebhookActionFor("PAYMENT.CAPTURE.COMPLETED"), "reconcile_finalize")
  assert.equal(paypalWebhookActionFor("CHECKOUT.ORDER.APPROVED"), "record_only")
  assert.equal(paypalWebhookActionFor("PAYMENT.CAPTURE.DENIED"), "record_only")
  assert.equal(paypalWebhookActionFor("PAYMENT.CAPTURE.REFUNDED"), "record_only")
  assert.equal(paypalWebhookActionFor("SOMETHING.ELSE"), "record_only")
})

// --- Structural: the pipeline's gates sit in the right order ---------------------------

test("structural: the revision gate precedes any PayPal order creation", () => {
  const src = readFileSync(new URL("../src/lib/shop/checkout-paypal.ts", import.meta.url), "utf8")
  const gate = src.indexOf("presentedRevision !== quote.revision")
  const create = src.indexOf("createPaypalOrder({")
  assert.ok(gate > -1 && create > -1 && gate < create, "409 revision gate must precede createPaypalOrder")
  // The mapping is persisted before the approval URL is returned.
  const stamp = src.indexOf("paypal_order_id: created.id")
  const ret = src.indexOf("approveUrl: created.approveUrl")
  assert.ok(stamp > -1 && ret > stamp, "persisted mapping must precede the approveUrl response")
})

test("structural: confirm resolves by the persisted mapping before it captures", () => {
  const src = readFileSync(new URL("../src/lib/shop/checkout-paypal.ts", import.meta.url), "utf8")
  const confirmAt = src.indexOf("export async function confirmPaypalCheckout")
  const resolve = src.indexOf("loadOrderByPaypalId(paypalOrderId)", confirmAt)
  const capture = src.indexOf("capturePaypalOrder(paypalOrderId)", confirmAt)
  assert.ok(confirmAt > -1 && resolve > confirmAt && capture > resolve, "mapping resolution must precede capture")
  assert.ok(src.includes("metadata->>'paypal_order_id'"), "resolution keys on the persisted mapping")
})

test("structural: a captured PayPal order finalizes through the same pipeline legs", () => {
  const src = readFileSync(new URL("../src/lib/shop/checkout-paypal.ts", import.meta.url), "utf8")
  const finAt = src.indexOf("export async function finalizePaypalOrder")
  const span = src.slice(finAt, finAt + 3000)
  assert.ok(span.includes("finalizeQuickOrderPaid"), "guarded paid flip + ledger")
  assert.ok(span.includes("ensurePlanForOrder"), "step-8 fulfillment plan convergence")
  assert.ok(span.includes("ensureSettlementsForOrder"), "step-11 settlement convergence")
  assert.ok(span.includes("finalized.alreadyPaid"), "receipt only on the flip — duplicates don't re-send")
})

test("structural: webhook intake persists with dedup before it acks", () => {
  const route = readFileSync(new URL("../src/app/api/paypal/webhook/route.ts", import.meta.url), "utf8")
  const store = readFileSync(new URL("../src/lib/paypal-webhook/store.ts", import.meta.url), "utf8")
  assert.ok(store.includes("ON CONFLICT (provider_event_id) DO NOTHING"), "atomic dedup on the provider event id")
  assert.ok(route.includes("persistPaypalWebhookEvent"), "route persists at intake")
  assert.ok(route.includes("duplicate: true"), "duplicate delivery acks as a duplicate")
  assert.ok(route.includes("status: 500") && route.includes("Event could not be recorded"), "persistence failure gets NO success ack")
})
