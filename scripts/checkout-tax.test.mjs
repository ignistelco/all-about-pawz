// ---------------------------------------------------------------------------
// checkout-tax.test.mjs — automated evidence for the Stripe Tax
// wiring of the shop checkout, against the PURE modules the pipeline
// is built from (no DB, no Stripe, no Next runtime):
//
//   node --test scripts/checkout-tax.test.mjs
//
//   Request shaping: the calculation body maps the quote's full
//     ship-to address (ZIP+4 preserved, address_source shipping),
//     discounted per-line amounts with per-category tax codes, and
//     the charged shipping as shipping_cost; zero-amount lines are
//     excluded (Stripe requires positive amounts; their tax is 0).
//     Pickup quotes pass the account head-office address as the
//     customer address — the service resolves it from Stripe Tax
//     settings; here the builder is asserted to use exactly the
//     address it is given.
//   Tax codes: pet categories map to Stripe's pet tax categories;
//     unmapped categories take the account default.
//   Mapping: an inclusive calculation's headline is
//     tax_amount_inclusive, an exclusive one's tax_amount_exclusive;
//     per-line tax + jurisdiction breakdowns survive onto the quote
//     (the seller-attribution record); shipping tax stays apart.
//   Totals: inclusive tax never changes the charged total; exclusive
//     tax is added before the gift-card tender clamps.
//   Revision: tax is INSIDE the revision — a tax-only change stales
//     the quote and re-locks the attempt.
//   Failure posture: an unanswered engine yields the quote FAILURE
//     (503), never a tax figure; an answered 0 is a valid tax.
//   Zero base: a zero discounted merchandise base skips the engine
//     (engineered zero, still recorded with behavior + codes).
//   Finalize: the tax-transaction decision creates exactly once —
//     no calculation → skip; a recorded transaction/reference →
//     skip; the Stripe idempotency key + reference are the order id.
//   Destination holdback: exclusive tax is held back in the
//     application fee; inclusive holds nothing.
// ---------------------------------------------------------------------------

import { test } from "node:test"
import assert from "node:assert/strict"

import {
  FALLBACK_DEFAULT_TAX_CODE,
  TAX_CODE_OTC_ANIMAL_DRUGS,
  TAX_CODE_PET_FOOD,
  TAX_CODE_PET_VITAMINS,
  TAX_CODE_RX_ANIMAL_DRUGS,
  TAX_CODE_RX_PET_FOOD,
  allocateDiscountCents,
  buildTaxCalculationParams,
  destinationTaxHoldbackCents,
  mapCalculationToQuoteTax,
  quoteTaxFromAnswer,
  taxAddressFor,
  taxCodeForCategory,
  taxEngineCallFor,
  taxLineReference,
  taxTransactionDecisionFor,
  taxTransactionIdempotencyKey,
  taxTransactionReference,
  zeroQuoteTax,
} from "../src/lib/shop/checkout-tax-core.ts"

import { computeQuoteTotals, quoteRevisionFor } from "../src/lib/shop/checkout-quote-core.ts"

// --- Tax codes ---------------------------------------------------------------

test("tax codes: pet categories map to Stripe's pet tax categories; the rest take the account default", () => {
  const d = FALLBACK_DEFAULT_TAX_CODE
  assert.equal(taxCodeForCategory("Dog Food · Dry Food · dog-food", d), TAX_CODE_PET_FOOD)
  assert.equal(taxCodeForCategory("Cat Treats · cat-treats", d), TAX_CODE_PET_FOOD)
  assert.equal(taxCodeForCategory("Health · Vitamins & Supplements", d), TAX_CODE_PET_VITAMINS)
  assert.equal(taxCodeForCategory("Flea & Tick Prevention · flea-tick", d), TAX_CODE_OTC_ANIMAL_DRUGS)
  assert.equal(taxCodeForCategory("Prescription Diet · Veterinary Food", d), TAX_CODE_RX_PET_FOOD)
  assert.equal(taxCodeForCategory("Pharmacy · Prescription Medication", d), TAX_CODE_RX_ANIMAL_DRUGS)
  assert.equal(taxCodeForCategory("Toys · Beds & Furniture", d), d, "unmapped → account default")
  assert.equal(taxCodeForCategory(null, d), d)
  assert.equal(taxCodeForCategory("", d), d)
})

// --- Discount allocation -------------------------------------------------------

test("discount allocation: pro-rata by line total, largest remainder, sums exactly, capped per line", () => {
  const a = allocateDiscountCents([1110, 2000], 111)
  assert.deepEqual(a, [40, 71])
  assert.equal(a.reduce((s, v) => s + v, 0), 111)
  assert.deepEqual(allocateDiscountCents([500, 0, 500], 100), [50, 0, 50], "zero lines take no discount")
  assert.deepEqual(allocateDiscountCents([100], 250), [100], "discount never exceeds the base")
  assert.deepEqual(allocateDiscountCents([100, 100], 0), [0, 0])
})

// --- Request shaping -----------------------------------------------------------

const shipAddress = taxAddressFor({
  line1: "1315 Winchester Dr",
  line2: "",
  city: "Memphis",
  state: "tn",
  postalCode: "38116-1234",
})

const engineLines = [
  { reference: "prod-food", productId: "prod-food", sellerId: null, amountCents: 999, quantity: 1, taxCode: TAX_CODE_PET_FOOD },
  { reference: "prod-toy", productId: "prod-toy", sellerId: "seller-1", amountCents: 2000, quantity: 2, taxCode: FALLBACK_DEFAULT_TAX_CODE },
  { reference: "prod-free", productId: "prod-free", sellerId: null, amountCents: 0, quantity: 1, taxCode: FALLBACK_DEFAULT_TAX_CODE },
]

test("shaping: full ship-to address, discounted lines with codes, shipping cost, zero lines excluded", () => {
  const p = buildTaxCalculationParams({
    currency: "usd",
    taxBehavior: "inclusive",
    customerAddress: shipAddress,
    lines: engineLines,
    shippingCents: 695,
  })
  assert.equal(p.customer_details.address_source, "shipping")
  assert.deepEqual(p.customer_details.address, {
    line1: "1315 Winchester Dr",
    city: "Memphis",
    state: "TN",
    postal_code: "38116-1234",
    country: "US",
  })
  assert.equal(p.line_items.length, 2, "the zero-amount line is excluded — Stripe requires positive amounts")
  assert.deepEqual(p.line_items[0], {
    amount: 999, quantity: 1, reference: "prod-food", tax_behavior: "inclusive", tax_code: TAX_CODE_PET_FOOD,
  })
  assert.deepEqual(p.shipping_cost, { amount: 695, tax_behavior: "inclusive" })
  assert.ok(p.expand.includes("line_items.data.tax_breakdown"))
})

test("shaping: no shipping cost block when shipping is free/pickup; pickup passes the head-office address verbatim", () => {
  const headOffice = taxAddressFor({
    line1: "5619 Ackerman Cove", city: "Bartlett", state: "TN", postalCode: "38134", country: "US",
  })
  const p = buildTaxCalculationParams({
    currency: "usd",
    taxBehavior: "inclusive",
    customerAddress: headOffice,
    lines: engineLines,
    shippingCents: 0,
  })
  assert.equal(p.shipping_cost, undefined)
  assert.equal(p.customer_details.address.city, "Bartlett")
  assert.equal(p.customer_details.address.postal_code, "38134")
})

test("address normalization: state uppercases, country defaults to US, ZIP+4 survives", () => {
  const a = taxAddressFor({ line1: " 1 Main St ", city: "Memphis", state: "tn", postalCode: "38116-1234" })
  assert.equal(a.line1, "1 Main St")
  assert.equal(a.state, "TN")
  assert.equal(a.country, "US")
  assert.equal(a.postalCode, "38116-1234")
})

test("line references: first occurrence is the bare product id, repeats are suffixed (Stripe requires uniqueness)", () => {
  assert.equal(taxLineReference("prod-1", 1), "prod-1")
  assert.equal(taxLineReference("prod-1", 2), "prod-1#2")
  assert.equal(taxLineReference("prod-1", 3), "prod-1#3")
})

// --- Response mapping ----------------------------------------------------------

const tnBreakdown = (amount, rate) => ([{
  amount,
  taxable_amount: 999,
  taxability_reason: "standard_rated",
  jurisdiction: { country: "US", state: "TN", display_name: "Tennessee", level: "state" },
  tax_rate_details: { percentage_decimal: rate },
}])

const inclusiveCalc = {
  id: "taxcalc_inclusive_1",
  tax_amount_inclusive: 313,
  tax_amount_exclusive: 0,
  line_items: {
    data: [
      { reference: "prod-food", amount: 999, amount_tax: 85, tax_breakdown: tnBreakdown(85, "9.25") },
      { reference: "prod-toy", amount: 2000, amount_tax: 169, tax_breakdown: tnBreakdown(169, "9.25") },
    ],
  },
  shipping_cost: { amount: 695, amount_tax: 59, tax_breakdown: tnBreakdown(59, "9.25") },
}

const basisShip = { kind: "ship_to", state: "TN", postalCode: "38116-1234" }

test("mapping (inclusive): taxCents is the included portion; per-line tax + jurisdictions + shipping tax survive", () => {
  const tax = mapCalculationToQuoteTax(inclusiveCalc, {
    taxBehavior: "inclusive", lines: engineLines, basis: basisShip,
  })
  assert.equal(tax.taxCents, 313)
  assert.equal(tax.calculationId, "taxcalc_inclusive_1")
  assert.equal(tax.source, "stripe_tax")
  assert.equal(tax.lines[0].taxCents, 85)
  assert.equal(tax.lines[0].sellerId, null)
  assert.equal(tax.lines[1].taxCents, 169)
  assert.equal(tax.lines[1].sellerId, "seller-1", "per-line seller attribution is carried for reporting")
  assert.equal(tax.lines[0].jurisdictions[0].state, "TN")
  assert.equal(tax.lines[0].jurisdictions[0].ratePercent, "9.25")
  assert.equal(tax.lines[2].taxCents, 0, "the excluded zero line maps at 0")
  assert.equal(tax.shippingTaxCents, 59)
  assert.equal(tax.shippingJurisdictions[0].state, "TN")
  const attributed = tax.lines.reduce((s, l) => s + l.taxCents, 0) + tax.shippingTaxCents
  assert.equal(attributed, tax.taxCents, "line + shipping attribution sums to the headline tax")
})

test("mapping (exclusive): taxCents is the amount on top; a no-registration answer is a real 0", () => {
  const noNexus = {
    id: "taxcalc_zero_1",
    tax_amount_inclusive: 0,
    tax_amount_exclusive: 0,
    line_items: {
      data: [
        { reference: "prod-food", amount: 999, amount_tax: 0, tax_breakdown: [{ amount: 0, taxable_amount: 0, taxability_reason: "not_collecting", jurisdiction: { country: "US", state: "OR", display_name: "Oregon", level: "state" }, tax_rate_details: null }] },
      ],
    },
    shipping_cost: { amount: 695, amount_tax: 0, tax_breakdown: [] },
  }
  const tax = mapCalculationToQuoteTax(noNexus, {
    taxBehavior: "exclusive", lines: engineLines, basis: { kind: "ship_to", state: "OR", postalCode: "97035" },
  })
  assert.equal(tax.taxCents, 0, "Stripe answered 0 (no registration there) — that is data, not a failure")
  assert.equal(tax.lines[0].jurisdictions[0].reason, "not_collecting")
})

// --- Totals ----------------------------------------------------------------------

test("totals: inclusive tax is a breakout (total unchanged); exclusive tax adds before the tender clamps", () => {
  const incl = computeQuoteTotals({
    subtotalCents: 3110, discountCents: 111, shippingCents: 695,
    giftCardBalanceCents: null, taxCents: 313, taxBehavior: "inclusive",
  })
  assert.equal(incl.totalCents, 3694, "inclusive: subtotal − discount + shipping, tax inside")

  const excl = computeQuoteTotals({
    subtotalCents: 3110, discountCents: 111, shippingCents: 695,
    giftCardBalanceCents: null, taxCents: 313, taxBehavior: "exclusive",
  })
  assert.equal(excl.totalCents, 4007, "exclusive: the tax is collected on top")
  assert.equal(excl.dueCents, 4007)

  const tendered = computeQuoteTotals({
    subtotalCents: 3110, discountCents: 111, shippingCents: 695,
    giftCardBalanceCents: 5000, taxCents: 313, taxBehavior: "exclusive",
  })
  assert.equal(tendered.giftCardAppliedCents, 4007, "the gift card tenders against the taxed total")
  assert.equal(tendered.dueCents, 0)
  assert.equal(tendered.giftCardOnly, true)
})

// --- Revision ----------------------------------------------------------------------

test("revision: a tax-only change stales the quote (tax is inside the revision)", () => {
  const base = {
    items: [{ productId: "p1", quantity: 1 }],
    deliveryMethod: "ship",
    email: "buyer@test.com",
    address: { line1: "1315 Winchester Dr", line2: "", city: "Memphis", state: "TN", postalCode: "38116" },
    couponCode: null,
    giftCardCode: null,
    selections: [{ groupKey: "house@38119", rateKey: "usps|ground-advantage", cents: 695 }],
    subtotalCents: 1110, discountCents: 111, shippingCents: 695,
    taxCents: 152, taxBehavior: "inclusive",
    giftCardAppliedCents: 0, totalCents: 1694, dueCents: 1694,
  }
  const a = quoteRevisionFor(base)
  assert.notEqual(quoteRevisionFor({ ...base, taxCents: 153 }), a, "a different tax figure is a different quote")
  assert.notEqual(quoteRevisionFor({ ...base, taxBehavior: "exclusive", totalCents: 1846, dueCents: 1846 }), a)
  assert.equal(quoteRevisionFor({ ...base }), a, "identical tax → identical revision (deterministic re-quote retrieves the attempt)")
})

// --- Failure posture -----------------------------------------------------------------

test("failure posture: an unanswered engine fails the quote (503) — it never produces a tax figure", () => {
  const out = quoteTaxFromAnswer(
    { answered: false, error: "stripe_timeout" },
    { taxBehavior: "inclusive", lines: engineLines, basis: basisShip },
  )
  assert.equal(out.ok, false)
  assert.equal(out.status, 503)
  assert.match(out.error, /not been charged/)
  assert.equal("tax" in out, false, "no silent zero, no null-tax quote — the quote fails")
})

test("failure posture: an answered engine — even answering 0 — produces the quote's tax", () => {
  const out = quoteTaxFromAnswer(
    { answered: true, calculation: { ...inclusiveCalc, tax_amount_inclusive: 0, line_items: { data: [] }, shipping_cost: { amount: 695, amount_tax: 0, tax_breakdown: [] } } },
    { taxBehavior: "inclusive", lines: engineLines, basis: basisShip },
  )
  assert.equal(out.ok, true)
  assert.equal(out.tax.taxCents, 0)
  assert.equal(out.tax.calculationId, "taxcalc_inclusive_1", "a real calculation id persists even at 0 — finalization files from it")
})

// --- Zero base -------------------------------------------------------------------------

test("zero base: the engine is skipped only when the discounted merchandise base is zero", () => {
  assert.equal(taxEngineCallFor(0), "skip_zero_base")
  assert.equal(taxEngineCallFor(-50), "skip_zero_base")
  assert.equal(taxEngineCallFor(1), "calculate")
  const z = zeroQuoteTax({ taxBehavior: "exclusive", lines: engineLines, basis: basisShip })
  assert.equal(z.taxCents, 0)
  assert.equal(z.calculationId, null)
  assert.equal(z.taxBehavior, "exclusive", "the engineered zero still carries the account's behavior")
  assert.equal(z.lines.length, 3)
  assert.ok(z.lines.every((l) => l.taxCents === 0 && l.taxCode), "lines recorded at 0 with their codes")
})

// --- Finalize decision -------------------------------------------------------------------

test("finalize: the tax transaction is created exactly once — decision, key and reference are order-keyed", () => {
  assert.deepEqual(taxTransactionDecisionFor(null), { action: "skip", reason: "no_calculation" })
  assert.deepEqual(taxTransactionDecisionFor({}), { action: "skip", reason: "no_calculation" })
  assert.deepEqual(taxTransactionDecisionFor({ calculation_id: null }), { action: "skip", reason: "no_calculation" })
  assert.deepEqual(
    taxTransactionDecisionFor({ calculation_id: "taxcalc_1" }),
    { action: "create", calculationId: "taxcalc_1" },
  )
  assert.deepEqual(
    taxTransactionDecisionFor({ calculation_id: "taxcalc_1", transaction_id: "taxtxn_1" }),
    { action: "skip", reason: "already_recorded" },
    "a replay after the stamp landed creates nothing",
  )
  assert.deepEqual(
    taxTransactionDecisionFor({ calculation_id: "taxcalc_1", transaction_reference: "order-9" }),
    { action: "skip", reason: "already_recorded" },
    "the recovered-reference stamp also closes the order",
  )
  assert.equal(taxTransactionIdempotencyKey("order-9"), "tax-txn:order-9")
  assert.equal(taxTransactionReference("order-9"), "order-9", "Stripe requires a unique reference — the order id is exactly that")
})

// --- Destination holdback ------------------------------------------------------------------

test("destination holdback: exclusive tax is held in the application fee; inclusive holds nothing", () => {
  assert.equal(destinationTaxHoldbackCents("inclusive", 313), 0)
  assert.equal(destinationTaxHoldbackCents("exclusive", 313), 313)
  assert.equal(destinationTaxHoldbackCents("exclusive", null), 0)
  assert.equal(destinationTaxHoldbackCents("exclusive", 0), 0)
})
