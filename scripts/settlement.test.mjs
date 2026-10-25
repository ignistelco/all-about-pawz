// ---------------------------------------------------------------------------
// settlement.test.mjs — automated evidence for the Marketplace
// Closed-Loop Contract step 11 (seller settlement + refund
// mechanics), against the PURE core the store runs (no DB, no Next
// runtime, no network):
//
//   node --test scripts/settlement.test.mjs
//
//   Settlement math: a 2-seller order's shares strip their
//     configured fees and sum back to the order total exactly.
//   Idempotent re-drive: an already-settled settlement's execution
//     decision is skip, and the transfer idempotency key is a pure
//     function of (order, seller) — a re-drive resolves to the SAME
//     Stripe transfer (the store's UNIQUE (tenant, order, seller)
//     row + ON CONFLICT DO NOTHING covers the record itself).
//   Destination charges: the settlement RECORDS the application fee
//     Stripe stripped; its execution decision is always skip — no
//     second transfer is ever created for it.
//   Unconnected sellers: the Connect preflight's block reasons are
//     explicit (no account / payouts not enabled); the settlement
//     stays pending with the reason, never silently skipped.
//   Refunds: apportionment by line detail when it exists, else by
//     remaining gross share; partial refunds accumulate against
//     cumulative caps and never reverse more than was transferred;
//     the platform commission reverses on the refunded portion at
//     the same effective rate it was charged.
// ---------------------------------------------------------------------------

import { test } from "node:test"
import assert from "node:assert/strict"

import {
  allocateProRata,
  computeSettlementAmounts,
  connectBlockFor,
  destinationSettlementAmounts,
  executionDecisionFor,
  feeCentsOnBasis,
  planRefundApportionment,
  settlementReversalKey,
  settlementTransferKey,
  sharesFromLegacyLines,
  sharesFromSnapshot,
} from "../src/lib/settlement/core.ts"

const NO_FEE = { source: "none", ratePct: null, flatCents: null }
const fees = (over = {}) => ({
  referral: NO_FEE,
  fulfillment: NO_FEE,
  storage: NO_FEE,
  advertising: NO_FEE,
  payment_processing: NO_FEE,
  ...over,
})

// ---------------------------------------------------------------- fees

test("feeOnBasis: rate percent, flat capped at basis, unconfigured charges nothing", () => {
  assert.equal(feeCentsOnBasis({ source: "seller_schedule", ratePct: 10, flatCents: null }, 5900), 590)
  assert.equal(feeCentsOnBasis({ source: "default_schedule", ratePct: null, flatCents: 2500 }, 5900), 2500)
  assert.equal(feeCentsOnBasis({ source: "default_schedule", ratePct: null, flatCents: 99999 }, 5900), 5900)
  assert.equal(feeCentsOnBasis(NO_FEE, 5900), 0)
})

test("allocateProRata sums exactly to the total", () => {
  assert.deepEqual(allocateProRata(1000, [6000, 4000]), [600, 400])
  assert.deepEqual(allocateProRata(100, [1, 1, 1]), [34, 33, 33])
  assert.deepEqual(allocateProRata(0, [5, 5]), [0, 0])
  assert.deepEqual(allocateProRata(500, [0, 0]), [0, 0])
})

// -------------------------------------------------------------- shares

test("sharesFromSnapshot: per-line totals + per-group charged shipping, exact", () => {
  const { shares, platformItemsCents } = sharesFromSnapshot(
    [
      { productId: "p1", quantity: 2, unitCents: 1500, sellerId: "seller-a" },
      { productId: "p2", quantity: 1, unitCents: 3000, sellerId: "seller-a" },
      { productId: "p3", quantity: 1, unitCents: 4000, sellerId: "seller-b" },
      { productId: "p4", quantity: 1, unitCents: 2000, sellerId: null },
    ],
    [
      { sellerId: "seller-a", shippingCents: 500 },
      { sellerId: "seller-b", shippingCents: 300 },
      { sellerId: null, shippingCents: 200 },
    ],
  )
  assert.equal(platformItemsCents, 2000)
  const a = shares.find((s) => s.sellerId === "seller-a")
  const b = shares.find((s) => s.sellerId === "seller-b")
  assert.deepEqual([a.itemsCents, a.shippingCents], [6000, 500])
  assert.deepEqual([b.itemsCents, b.shippingCents], [4000, 300])
})

test("sharesFromLegacyLines: order shipping allocates pro-rata by line totals", () => {
  const { shares } = sharesFromLegacyLines(
    [
      { productId: "p1", quantity: 1, unitCents: 6000, sellerId: "seller-a" },
      { productId: "p2", quantity: 1, unitCents: 4000, sellerId: "seller-b" },
      { productId: "p3", quantity: 1, unitCents: 2000, sellerId: null },
    ],
    1000,
  )
  const a = shares.find((s) => s.sellerId === "seller-a")
  const b = shares.find((s) => s.sellerId === "seller-b")
  assert.equal(a.shippingCents, 500)
  assert.equal(b.shippingCents, 333)
})

// ------------------------------------------------- settlement amounts

test("2-seller order: shares + commission + net sum back to the order totals", () => {
  const amounts = computeSettlementAmounts({
    shares: [
      { sellerId: "seller-a", sellerOrderId: "child-a", itemsCents: 6000, shippingCents: 500 },
      { sellerId: "seller-b", sellerOrderId: "child-b", itemsCents: 4000, shippingCents: 300 },
    ],
    platformItemsCents: 0,
    discountCents: 1000,
    feesBySeller: new Map([
      ["seller-a", fees({ referral: { source: "seller_schedule", ratePct: 10, flatCents: null } })],
      [
        "seller-b",
        fees({
          referral: { source: "commission_rate", ratePct: 12.5, flatCents: null },
          payment_processing: { source: "default_schedule", ratePct: null, flatCents: 2500 },
        }),
      ],
    ]),
  })
  const a = amounts.find((x) => x.sellerId === "seller-a")
  const b = amounts.find((x) => x.sellerId === "seller-b")
  // Discount allocates by line totals: A 600, B 400.
  assert.deepEqual([a.discountCents, b.discountCents], [600, 400])
  // Gross = items - discount + shipping.
  assert.deepEqual([a.grossCents, b.grossCents], [5900, 3900])
  // Commission is the referral fee: A 10% of 5900; B 12.5% of 3900.
  assert.deepEqual([a.commissionCents, b.commissionCents], [590, 488])
  // B also strips a $25 flat payment-processing fee.
  assert.equal(b.feeBreakdown.payment_processing.amountCents, 2500)
  assert.deepEqual([a.feesCents, b.feesCents], [590, 2988])
  assert.deepEqual([a.netCents, b.netCents], [5310, 912])
  // Sum-back identities: grosses = order total (items - discount +
  // shipping); nets + fees = grosses.
  const grossSum = a.grossCents + b.grossCents
  assert.equal(grossSum, 10000 - 1000 + 800)
  assert.equal(a.netCents + b.netCents + a.feesCents + b.feesCents, grossSum)
})

test("no configured fee anywhere: commission is zero, net equals gross (never invented)", () => {
  const [a] = computeSettlementAmounts({
    shares: [{ sellerId: "seller-a", sellerOrderId: null, itemsCents: 4200, shippingCents: 0 }],
    platformItemsCents: 0,
    discountCents: 0,
    feesBySeller: new Map([["seller-a", fees()]]),
  })
  assert.equal(a.commissionCents, 0)
  assert.equal(a.feeBreakdown.referral.source, "none")
  assert.equal(a.netCents, 4200)
})

// ------------------------------------------------- destination charges

test("destination-charge order: records the stripped application fee, never transfers", () => {
  const amounts = destinationSettlementAmounts({
    share: { sellerId: "seller-a", sellerOrderId: "order-1", itemsCents: 6000, shippingCents: 500 },
    allShares: [{ sellerId: "seller-a", sellerOrderId: "order-1", itemsCents: 6000, shippingCents: 500 }],
    platformItemsCents: 0,
    discountCents: 600,
    applicationFeeCents: 590,
  })
  assert.equal(amounts.grossCents, 5900)
  assert.equal(amounts.commissionCents, 590)
  assert.equal(amounts.feesCents, 590)
  assert.equal(amounts.netCents, 5310)
  assert.equal(amounts.feeBreakdown.referral.amountCents, 590)
  assert.equal(amounts.feeBreakdown.storage.amountCents, 0)
  // Its execution decision is skip in every state — the net moved at
  // charge time; a transfer here would pay the seller twice.
  for (const state of ["pending", "settled"]) {
    assert.deepEqual(
      executionDecisionFor({ state, via: "destination_charge", netCents: 5310, executeAfter: null, now: new Date() }),
      { action: "skip", reason: "destination_charge_record" },
    )
  }
})

// ------------------------------------------------------- execution gate

test("execution decision: due/immediate, delay window, zero-net, terminal states", () => {
  const now = new Date("2026-10-25T12:00:00Z")
  assert.deepEqual(
    executionDecisionFor({ state: "pending", via: "collect", netCents: 100, executeAfter: null, now }),
    { action: "execute" },
  )
  assert.deepEqual(
    executionDecisionFor({
      state: "pending", via: "collect", netCents: 100,
      executeAfter: "2026-10-26T12:00:00Z", now,
    }),
    { action: "wait", reason: "delay_window" },
  )
  assert.deepEqual(
    executionDecisionFor({ state: "pending", via: "collect", netCents: 0, executeAfter: null, now }),
    { action: "settle_zero" },
  )
  // Idempotent re-drive: a settled (or reversed) settlement never
  // executes again.
  for (const state of ["settled", "partially_reversed", "reversed"]) {
    assert.deepEqual(
      executionDecisionFor({ state, via: "collect", netCents: 100, executeAfter: null, now }),
      { action: "skip", reason: "not_pending" },
    )
  }
})

test("transfer idempotency key is a pure function of (order, seller)", () => {
  assert.equal(settlementTransferKey("order-1", "seller-a"), "settlement-transfer:order-1:seller-a")
  assert.equal(settlementTransferKey("order-1", "seller-a"), settlementTransferKey("order-1", "seller-a"))
  assert.notEqual(settlementTransferKey("order-1", "seller-a"), settlementTransferKey("order-1", "seller-b"))
  assert.equal(settlementReversalKey("re_1", "stl-1"), "settlement-reversal:re_1:stl-1")
})

test("unconnected seller: the preflight block reason is explicit, never a silent skip", () => {
  assert.equal(connectBlockFor(null), "no_connect_account")
  assert.equal(connectBlockFor({ stripeAccountId: null, payoutsEnabled: false }), "no_connect_account")
  assert.equal(connectBlockFor({ stripeAccountId: "acct_1", payoutsEnabled: false }), "payouts_not_enabled")
  assert.equal(connectBlockFor({ stripeAccountId: "acct_1", payoutsEnabled: true }), null)
})

// -------------------------------------------------------------- refunds

const settledPair = () => [
  {
    settlementId: "stl-a", sellerId: "seller-a", state: "settled", via: "collect",
    grossCents: 5900, commissionCents: 590, netCents: 5310, transferredCents: 5310,
    reversedGrossCents: 0, reversedCommissionCents: 0, reversedNetCents: 0,
  },
  {
    settlementId: "stl-b", sellerId: "seller-b", state: "settled", via: "collect",
    grossCents: 3900, commissionCents: 488, netCents: 3412, transferredCents: 3412,
    reversedGrossCents: 0, reversedCommissionCents: 0, reversedNetCents: 0,
  },
]

test("refund with line detail apportions to the refunded lines' sellers only", () => {
  const { allocations, unapportionedCents } = planRefundApportionment({
    refundCents: 1500,
    lineShares: [{ sellerId: "seller-a", cents: 1500 }],
    settlements: settledPair(),
  })
  const a = allocations.find((x) => x.settlementId === "stl-a")
  const b = allocations.find((x) => x.settlementId === "stl-b")
  assert.equal(a.grossShareCents, 1500)
  assert.equal(a.commissionReversedCents, 150) // 10% — the rate it was charged at
  assert.equal(a.netReversedCents, 1350)
  assert.equal(a.mode, "transfer")
  assert.equal(a.newState, "partially_reversed")
  assert.equal(b.grossShareCents, 0)
  assert.equal(unapportionedCents, 0)
})

test("commission reverses on the refunded portion at the charged rate", () => {
  const { allocations } = planRefundApportionment({
    refundCents: 2500,
    settlements: [
      {
        settlementId: "stl-1", sellerId: "seller-a", state: "settled", via: "collect",
        grossCents: 10000, commissionCents: 1000, netCents: 9000, transferredCents: 9000,
        reversedGrossCents: 0, reversedCommissionCents: 0, reversedNetCents: 0,
      },
    ],
  })
  assert.equal(allocations[0].commissionReversedCents, 250)
  assert.equal(allocations[0].netReversedCents, 2250)
})

test("two partial refunds accumulate and never reverse more than was transferred", () => {
  const pair = settledPair()
  const cum = new Map(pair.map((s) => [s.settlementId, { gross: 0, commission: 0, net: 0 }]))
  const apply = (refundCents) => {
    const settlements = pair.map((s) => ({
      ...s,
      reversedGrossCents: cum.get(s.settlementId).gross,
      reversedCommissionCents: cum.get(s.settlementId).commission,
      reversedNetCents: cum.get(s.settlementId).net,
    }))
    const { allocations } = planRefundApportionment({ refundCents, settlements })
    for (const al of allocations) {
      const c = cum.get(al.settlementId)
      c.gross += al.grossShareCents
      c.commission += al.commissionReversedCents
      c.net += al.netReversedCents
      const orig = pair.find((s) => s.settlementId === al.settlementId)
      assert.ok(c.gross <= orig.grossCents, "gross never over-reverses")
      assert.ok(c.commission <= orig.commissionCents, "commission never over-reverses")
      assert.ok(c.net <= orig.transferredCents, "net never exceeds what was transferred")
    }
    return allocations
  }

  const r1 = apply(2000)
  assert.deepEqual(
    r1.map((x) => [x.grossShareCents, x.commissionReversedCents, x.netReversedCents]),
    [
      [1204, 120, 1084],
      [796, 100, 696],
    ],
  )
  const r2 = apply(3000)
  assert.deepEqual(
    r2.map((x) => [x.grossShareCents, x.commissionReversedCents, x.netReversedCents]),
    [
      [1806, 181, 1625],
      [1194, 149, 1045],
    ],
  )
  // An over-ask drains exactly what remains — to the cent, no more.
  const r3 = apply(99999)
  assert.equal(r3.find((x) => x.settlementId === "stl-a").newState, "reversed")
  assert.equal(r3.find((x) => x.settlementId === "stl-b").newState, "reversed")
  assert.equal(cum.get("stl-a").net, 5310)
  assert.equal(cum.get("stl-b").net, 3412)
  assert.equal(cum.get("stl-a").commission, 590)
  assert.equal(cum.get("stl-b").commission, 488)
})

test("a refund against a pending settlement reduces it in place", () => {
  const pending = [
    {
      settlementId: "stl-p", sellerId: "seller-a", state: "pending", via: "collect",
      grossCents: 2000, commissionCents: 200, netCents: 1800, transferredCents: 0,
      reversedGrossCents: 0, reversedCommissionCents: 0, reversedNetCents: 0,
    },
  ]
  const partial = planRefundApportionment({ refundCents: 500, settlements: pending })
  assert.equal(partial.allocations[0].mode, "reduce_pending")
  assert.equal(partial.allocations[0].netReversedCents, 450)
  // Still owed the reduced remainder — the state stays pending.
  assert.equal(partial.allocations[0].newState, "pending")

  const full = planRefundApportionment({ refundCents: 2000, settlements: pending })
  assert.equal(full.allocations[0].netReversedCents, 1800)
  assert.equal(full.allocations[0].newState, "reversed")
})

test("a destination settlement's refund targets the charge's transfer", () => {
  const { allocations } = planRefundApportionment({
    refundCents: 1500,
    settlements: [
      {
        settlementId: "stl-d", sellerId: "seller-a", state: "settled", via: "destination_charge",
        grossCents: 5900, commissionCents: 590, netCents: 5310, transferredCents: 0,
        reversedGrossCents: 0, reversedCommissionCents: 0, reversedNetCents: 0,
      },
    ],
  })
  assert.equal(allocations[0].mode, "destination")
  assert.equal(allocations[0].netReversedCents, 1350)
})

test("platform share of a refund apportions to no seller", () => {
  const { allocations, unapportionedCents } = planRefundApportionment({
    refundCents: 1000,
    lineShares: [{ sellerId: "seller-a", cents: 400 }],
    settlements: settledPair(),
  })
  assert.equal(allocations.reduce((s, x) => s + x.grossShareCents, 0), 400)
  assert.equal(unapportionedCents, 600)
})
