// ---------------------------------------------------------------------------
// checkout-contract.test.mjs — automated evidence for the Marketplace
// Closed-Loop Contract addendum steps 3–6, against the PURE modules
// the checkout is built from (no DB, no Stripe, no Next runtime):
//
//   node --test scripts/checkout-contract.test.mjs
//
//   Step 3 (secure init): the return-path builder can never carry a
//     client secret; attempt↔order association is by persisted id
//     (asserted structurally via the state machine's paid rule).
//   Step 4 (canonical quote): totals math — discount, rated shipping,
//     gift-card tender clamped to balance, due never negative.
//   Step 5 (shipping): fulfillment grouping by seller + origin;
//     service-tier classification (Ground vs Next-Day Air); rate-key
//     stability.
//   Step 6 (revision lock): identical inputs → identical revision;
//     ANY charged-input change (items, address, code, selection,
//     totals) → a different revision; the attempt decision retrieves
//     an open attempt at the same revision and never a superseded
//     one. Since the Stripe Tax wiring, taxCents + taxBehavior are
//     INSIDE the revision (the tax figure is engine-computed money
//     the customer pays or the platform remits, recorded for
//     filing), so a tax change stales a quote like any other
//     charged change — proven below and in checkout-tax.test.mjs.
//   State machine (research §7.1): paid derives ONLY from a server
//   read of payment_intent.succeeded; processing is pending, never
//   success or failure; a fresh intent is collecting, a fallen-back
//   one is sync_failed (retry on the same attempt); expiry comes
//   from the persisted attempt clock.
//
// The repo has no test runner configured (no vitest/jest in
// package.json); Node's built-in runner + type stripping is the
// available harness, which is why the logic under test lives in
// import-free pure modules.
// ---------------------------------------------------------------------------

import { test } from "node:test"
import assert from "node:assert/strict"

import {
  attemptDecisionFor,
  checkoutReturnPath,
  classifyServiceTier,
  computeQuoteTotals,
  etaLabelFor,
  groupKeyFor,
  quoteRevisionFor,
  rateKeyFor,
} from "../src/lib/shop/checkout-quote-core.ts"

import {
  ATTEMPT_TTL_MS,
  attemptExpired,
  isPaidState,
  isRetryableOnSameAttempt,
  stateFromPaymentIntentStatus,
} from "../src/lib/shop/checkout-state.ts"

// --- Step 4: quote totals -------------------------------------------------

test("totals: subtotal − discount + shipping; gift card tenders after, clamped", () => {
  const t = computeQuoteTotals({ subtotalCents: 1110, discountCents: 111, shippingCents: 695, giftCardBalanceCents: null })
  assert.equal(t.totalCents, 1694)
  assert.equal(t.giftCardAppliedCents, 0)
  assert.equal(t.dueCents, 1694)
  assert.equal(t.giftCardOnly, false)

  const partial = computeQuoteTotals({ subtotalCents: 1110, discountCents: 111, shippingCents: 695, giftCardBalanceCents: 500 })
  assert.equal(partial.giftCardAppliedCents, 500)
  assert.equal(partial.dueCents, 1194)
  assert.equal(partial.giftCardOnly, false)

  const full = computeQuoteTotals({ subtotalCents: 1110, discountCents: 111, shippingCents: 695, giftCardBalanceCents: 5000 })
  assert.equal(full.giftCardAppliedCents, 1694, "tender clamps to the total, never above")
  assert.equal(full.dueCents, 0)
  assert.equal(full.giftCardOnly, true)

  const floored = computeQuoteTotals({ subtotalCents: 100, discountCents: 250, shippingCents: 0, giftCardBalanceCents: null })
  assert.equal(floored.totalCents, 0, "totals never go negative")
})

// --- Step 5: grouping + tiers ----------------------------------------------

test("grouping: fulfillment groups key on seller + origin", () => {
  assert.equal(groupKeyFor(null, "38119"), "house@38119")
  assert.equal(groupKeyFor("seller-a", "38119"), "seller-a@38119")
  assert.notEqual(groupKeyFor("seller-a", "38119"), groupKeyFor("seller-b", "38119"), "different sellers never share a group")
  assert.notEqual(groupKeyFor("seller-a", "38119"), groupKeyFor("seller-a", "90210"), "same seller, different origin — different group")
})

test("tiers: Ground vs Expedited vs Next-Day Air classify from carrier names and days", () => {
  assert.equal(classifyServiceTier("USPS Ground Advantage", 5), "ground")
  assert.equal(classifyServiceTier("UPS Ground", 4), "ground")
  assert.equal(classifyServiceTier("UPS 2nd Day Air", 2), "expedited")
  assert.equal(classifyServiceTier("USPS Priority Mail", 2), "expedited")
  assert.equal(classifyServiceTier("UPS Next Day Air", 1), "overnight")
  assert.equal(classifyServiceTier("USPS Priority Mail Express", 1), "overnight")
  assert.equal(classifyServiceTier("FedEx Overnight", null), "overnight")
  assert.equal(classifyServiceTier("Mystery Carrier Service", 6), "ground", "days fallback: slow = ground")
  assert.equal(classifyServiceTier("Mystery Carrier Service", 1), "overnight", "days fallback: 1 day = overnight")
})

test("rate keys are stable for the same provider + service", () => {
  assert.equal(rateKeyFor("USPS", "Ground Advantage"), rateKeyFor("usps", "Ground Advantage"))
  assert.notEqual(rateKeyFor("USPS", "Ground Advantage"), rateKeyFor("USPS", "Priority Mail"))
})

test("eta labels never invent a date when transit days are unknown", () => {
  assert.equal(etaLabelFor(null), null)
  assert.match(etaLabelFor(1, new Date("2026-10-25T12:00:00Z")), /^Arrives /)
  assert.match(etaLabelFor(4, new Date("2026-10-25T12:00:00Z")), /–/)
})

// --- Step 6: revision lock ---------------------------------------------------

const basePayload = {
  items: [{ productId: "p1", quantity: 1 }],
  deliveryMethod: "ship",
  email: "Buyer@Test.com",
  address: { line1: "1315 Winchester Dr", line2: "", city: "Memphis", state: "tn", postalCode: "38116" },
  couponCode: "welcome10",
  giftCardCode: null,
  selections: [{ groupKey: "house@38119", rateKey: "usps|ground-advantage", cents: 695 }],
  subtotalCents: 1110,
  discountCents: 111,
  shippingCents: 695,
  taxCents: 152,
  taxBehavior: "inclusive",
  giftCardAppliedCents: 0,
  totalCents: 1694,
  dueCents: 1694,
}

test("revision: identical canonical inputs produce the identical revision", () => {
  const a = quoteRevisionFor(basePayload)
  const b = quoteRevisionFor({
    ...basePayload,
    email: "buyer@test.com", // case-insensitive identity
    couponCode: "WELCOME10", // codes normalize
    address: { ...basePayload.address, state: "TN", postalCode: "38116-1234" }, // ZIP+4 normalizes to 5
  })
  assert.equal(a, b)
})

test("revision: any charged-input change moves the revision (stale detection)", () => {
  const a = quoteRevisionFor(basePayload)
  const mutations = [
    { items: [{ productId: "p1", quantity: 2 }] },
    { items: [{ productId: "p2", quantity: 1 }] },
    { address: { ...basePayload.address, postalCode: "38119" } },
    { address: { ...basePayload.address, line1: "1 Other St" } },
    { couponCode: null },
    { giftCardCode: "ABCD1234" },
    { selections: [{ groupKey: "house@38119", rateKey: "ups|next-day-air", cents: 2995 }] },
    { shippingCents: 1495, totalCents: 2494, dueCents: 2494 },
    { deliveryMethod: "pickup", address: null, shippingCents: 0, totalCents: 999, dueCents: 999 },
    { taxCents: 200 },
    { taxBehavior: "exclusive" },
  ]
  for (const m of mutations) {
    assert.notEqual(quoteRevisionFor({ ...basePayload, ...m }), a, `mutation must stale the quote: ${JSON.stringify(m)}`)
  }
})

test("attempt decision: retrieve the open attempt at the same revision; never a superseded one", () => {
  const existing = [{ quoteRevision: "rev-1", state: "collecting" }]
  assert.equal(attemptDecisionFor(existing, "rev-1"), "retrieve", "second tab / retry reuses the attempt — no parallel charge path")
  assert.equal(attemptDecisionFor(existing, "rev-2"), "create")
  assert.equal(
    attemptDecisionFor([{ quoteRevision: "rev-1", state: "superseded" }], "rev-1"),
    "create",
    "a superseded attempt is never resurrected",
  )
  assert.equal(attemptDecisionFor([], "rev-1"), "create")
})

// --- Step 3: secret hygiene --------------------------------------------------

test("the canonical return path can never carry a client secret", () => {
  const p = checkoutReturnPath()
  assert.equal(p, "/shop/checkout/return")
  assert.ok(!p.includes("secret"), "no secret material in the return URL, by construction")
  assert.ok(!p.includes("?"), "the builder emits a bare path — Stripe appends its own params, which the page never reads for state")
})

// --- State machine -------------------------------------------------------------

test("paid derives ONLY from succeeded; processing pends; nothing else is success", () => {
  assert.equal(stateFromPaymentIntentStatus("succeeded"), "paid")
  assert.ok(isPaidState("paid"))
  for (const st of ["processing", "requires_action", "requires_payment_method", "requires_confirmation", "canceled"]) {
    assert.ok(!isPaidState(stateFromPaymentIntentStatus(st, { attempted: true })), `${st} must never read as paid`)
  }
  assert.equal(stateFromPaymentIntentStatus("processing"), "pending_resolution")
})

test("a fresh intent is collecting; a fallen-back confirm is sync_failed and retryable on the same attempt", () => {
  assert.equal(stateFromPaymentIntentStatus("requires_payment_method", { attempted: false }), "collecting")
  assert.equal(stateFromPaymentIntentStatus("requires_payment_method", { attempted: true }), "sync_failed")
  assert.ok(isRetryableOnSameAttempt("sync_failed"))
  assert.equal(stateFromPaymentIntentStatus("requires_action"), "awaiting_authentication")
})

test("expiry is decided by the persisted attempt clock, and an expired unknown reads abandoned — never paid", () => {
  const old = new Date(Date.now() - ATTEMPT_TTL_MS - 1000).toISOString()
  const fresh = new Date().toISOString()
  assert.equal(attemptExpired(old), true)
  assert.equal(attemptExpired(fresh), false)
  assert.equal(stateFromPaymentIntentStatus("canceled"), "abandoned_expired")
  assert.equal(stateFromPaymentIntentStatus(null, { expired: true }), "abandoned_expired")
  assert.equal(stateFromPaymentIntentStatus(null, { expired: false }), "pending_resolution")
  // …but a server read of succeeded wins over the clock:
  assert.equal(stateFromPaymentIntentStatus("succeeded", { expired: true }), "paid")
})
