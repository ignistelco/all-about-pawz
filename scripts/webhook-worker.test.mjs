// ---------------------------------------------------------------------------
// webhook-worker.test.mjs — automated evidence for the Marketplace
// Closed-Loop Contract step 7 (durable Stripe webhook intake +
// background finalization worker), against the PURE decision core the
// intake, store, worker, and handlers are built from:
//
//   node --test scripts/webhook-worker.test.mjs
//
// The scenario tests drive a faithful in-memory miniature of the
// store/worker contracts (persist = ON CONFLICT DO NOTHING on the
// provider event id; claim = lease + SKIP LOCKED semantics; settle =
// the §9.4 backoff) in which EVERY decision — claimability, settle
// state, the paid-flip claim, validation, effect dedupe keys, the ack
// rule — is made by the imported core functions, the same functions
// the production code paths call. The SQL in store.ts mirrors the
// claim/settle shapes asserted here.
// ---------------------------------------------------------------------------

import { test } from "node:test"
import assert from "node:assert/strict"

import {
  EFFECT_EVENT_TYPES,
  WEBHOOK_BACKOFF_MS,
  WEBHOOK_CLAIM_LEASE_MS,
  WEBHOOK_MAX_ATTEMPTS,
  claimDecisionFor,
  effectDedupeKeyFor,
  expectedDueCentsFor,
  failureSettleFor,
  intakeAckFor,
  intakeModeFor,
  keyLivemodeFor,
  moneyStringToCents,
  paidClaimFor,
  validatePaymentAgainstOrder,
} from "../src/lib/stripe-webhook/core.ts"

// ---------------------------------------------------------------------------
// In-memory miniature of the store + worker + shop-finalize contracts.
// ---------------------------------------------------------------------------
class FakeInbox {
  constructor() {
    this.rows = new Map() // providerEventId -> row
  }
  persist(eventId, { fail = false } = {}) {
    if (fail) throw new Error("db down")
    if (this.rows.has(eventId)) return { inserted: false }
    this.rows.set(eventId, {
      id: eventId,
      status: "pending",
      attempts: 0,
      claimedAtMs: null,
      availableAtMs: 0,
      progress: {},
    })
    return { inserted: true }
  }
  claim(nowMs) {
    // Reclaim / dead-letter sweep, then claim the first due row.
    for (const row of this.rows.values()) {
      const d = claimDecisionFor(row, nowMs)
      if (d === "exhausted" && row.status === "processing") row.status = "dead"
      if (d === "reclaimable") {
        row.status = "failed"
        row.availableAtMs = nowMs
        row.claimedAtMs = null
      }
    }
    for (const row of this.rows.values()) {
      if (claimDecisionFor(row, nowMs) === "claimable") {
        row.status = "processing"
        row.attempts += 1
        row.claimedAtMs = nowMs
        return row
      }
    }
    return null
  }
  settleProcessed(row) {
    row.status = "processed"
    row.claimedAtMs = null
  }
  settleFailed(row, nowMs) {
    const s = failureSettleFor(row.attempts, nowMs)
    row.status = s.status
    row.availableAtMs = s.availableAtMs
    row.claimedAtMs = null
  }
}

class FakeShopFinalize {
  constructor() {
    this.order = { payment_status: "unpaid" }
    this.movements = [] // { sourceId, skuId, qty }
    this.emittedEffects = new Set() // dedupe keys on the outbox
    this.receiptsSent = 0
  }
  // Mirrors handlers.ts: guarded flip → claim-gated effects; inventory
  // deduped on (source, sku); receipt deduped on its outbox key.
  finalize({ repairEffects = false, crashAfterFlip = false, orderId = "order-1" } = {}) {
    let runEffects = false
    if (paidClaimFor(this.order.payment_status) === "claim") {
      this.order.payment_status = "paid"
      runEffects = true
      if (crashAfterFlip) return { flipped: true, crashed: true }
    } else if (repairEffects) {
      runEffects = true
    }
    if (runEffects) {
      for (const [skuId, qty] of [["sku-1", 2]]) {
        const exists = this.movements.some(
          (m) => m.sourceId === orderId && m.skuId === skuId,
        )
        if (!exists) this.movements.push({ sourceId: orderId, skuId, qty })
      }
      const key = effectDedupeKeyFor("order_receipt", orderId)
      if (!this.emittedEffects.has(key)) {
        this.emittedEffects.add(key)
        this.receiptsSent += 1
      }
    }
    return { flipped: runEffects, crashed: false }
  }
}

function processNext(inbox, shop, nowMs) {
  const row = inbox.claim(nowMs)
  if (!row) return null
  const repair = !!row.progress.paid_flip
  const res = shop.finalize({ repairEffects: repair })
  if (res.flipped && !res.crashed) row.progress.paid_flip = { order_id: "order-1" }
  if (res.crashed) return { row, crashed: true } // no settle — the worker died
  inbox.settleProcessed(row)
  return { row, crashed: false }
}

// ---------------------------------------------------------------------------
// Intake: mode matrix + the ack rule.
// ---------------------------------------------------------------------------
test("intake mode: auto follows the store; the env switch overrides both ways", () => {
  assert.equal(intakeModeFor({ envOverride: null, storeAvailable: true }), "async")
  assert.equal(intakeModeFor({ envOverride: null, storeAvailable: false }), "sync")
  assert.equal(intakeModeFor({ envOverride: "sync", storeAvailable: true }), "sync")
  assert.equal(intakeModeFor({ envOverride: "async", storeAvailable: true }), "async")
  // Forced async without the store degrades honestly to sync — never ack-and-drop.
  assert.equal(intakeModeFor({ envOverride: "async", storeAvailable: false }), "sync")
})

test("persistence failure -> no success ack (500); duplicate -> 200 duplicate", () => {
  assert.deepEqual(intakeAckFor({ persistFailed: true, inserted: false }), { status: 500, duplicate: false })
  assert.deepEqual(intakeAckFor({ persistFailed: false, inserted: true }), { status: 200, duplicate: false })
  assert.deepEqual(intakeAckFor({ persistFailed: false, inserted: false }), { status: 200, duplicate: true })

  const inbox = new FakeInbox()
  let ack
  try {
    const r = inbox.persist("evt_1", { fail: true })
    ack = intakeAckFor({ persistFailed: false, inserted: r.inserted })
  } catch {
    ack = intakeAckFor({ persistFailed: true, inserted: false })
  }
  assert.equal(ack.status, 500)
})

// ---------------------------------------------------------------------------
// Claim state machine + backoff profile.
// ---------------------------------------------------------------------------
test("claim machine: pending claimable; live lease held; expired lease reclaimable", () => {
  const now = 1_000_000
  assert.equal(claimDecisionFor({ status: "pending", attempts: 0, claimedAtMs: null, availableAtMs: 0 }, now), "claimable")
  assert.equal(
    claimDecisionFor({ status: "processing", attempts: 1, claimedAtMs: now - 1_000, availableAtMs: 0 }, now),
    "leased",
  )
  assert.equal(
    claimDecisionFor(
      { status: "processing", attempts: 1, claimedAtMs: now - WEBHOOK_CLAIM_LEASE_MS, availableAtMs: 0 },
      now,
    ),
    "reclaimable",
  )
  assert.equal(
    claimDecisionFor({ status: "failed", attempts: 1, claimedAtMs: null, availableAtMs: now + 5_000 }, now),
    "backoff",
  )
  assert.equal(
    claimDecisionFor({ status: "failed", attempts: 1, claimedAtMs: null, availableAtMs: now - 1 }, now),
    "claimable",
  )
  assert.equal(claimDecisionFor({ status: "processed", attempts: 1, claimedAtMs: null, availableAtMs: 0 }, now), "terminal")
  assert.equal(claimDecisionFor({ status: "dead", attempts: 6, claimedAtMs: null, availableAtMs: 0 }, now), "terminal")
  assert.equal(
    claimDecisionFor({ status: "pending", attempts: WEBHOOK_MAX_ATTEMPTS, claimedAtMs: null, availableAtMs: 0 }, now),
    "exhausted",
  )
})

test("failure settle: §9.4 backoff steps, dead-letter at the ceiling", () => {
  const now = 500_000
  assert.deepEqual(failureSettleFor(1, now), { status: "failed", availableAtMs: now + WEBHOOK_BACKOFF_MS[0] })
  assert.deepEqual(failureSettleFor(3, now), { status: "failed", availableAtMs: now + WEBHOOK_BACKOFF_MS[2] })
  assert.deepEqual(failureSettleFor(WEBHOOK_MAX_ATTEMPTS, now), { status: "dead", availableAtMs: null })
})

// ---------------------------------------------------------------------------
// The headline scenarios.
// ---------------------------------------------------------------------------
test("duplicate delivery -> single finalization, zero additional side effects", () => {
  const inbox = new FakeInbox()
  const shop = new FakeShopFinalize()
  const now = 2_000_000

  assert.deepEqual(inbox.persist("evt_dup"), { inserted: true })
  assert.deepEqual(inbox.persist("evt_dup"), { inserted: false }) // redelivery deduped at intake

  processNext(inbox, shop, now)
  assert.equal(shop.order.payment_status, "paid")
  assert.equal(shop.movements.length, 1)
  assert.equal(shop.receiptsSent, 1)

  // Stripe redelivers again after success: persist refuses, worker never sees it.
  assert.deepEqual(inbox.persist("evt_dup"), { inserted: false })
  assert.equal(processNext(inbox, shop, now + 60_000), null)
  assert.equal(shop.movements.length, 1)
  assert.equal(shop.receiptsSent, 1)
})

test("two distinct events for one order (session + PI) -> effects exactly once, either order", () => {
  for (const order of [["evt_session", "evt_pi"], ["evt_pi", "evt_session"]]) {
    const inbox = new FakeInbox()
    const shop = new FakeShopFinalize()
    const now = 3_000_000
    inbox.persist(order[0])
    inbox.persist(order[1])
    processNext(inbox, shop, now) // first event finalizes (out-of-order safe)
    processNext(inbox, shop, now + 1_000) // second event: already paid, no repair flag
    assert.equal(shop.order.payment_status, "paid")
    assert.equal(shop.movements.length, 1, `inventory once for ${order.join(">")}`)
    assert.equal(shop.movements[0].qty, 2)
    assert.equal(shop.receiptsSent, 1, `receipt once for ${order.join(">")}`)
  }
})

test("crash recovery: claimed, worker dies before finalize -> reclaimed and completed", () => {
  const inbox = new FakeInbox()
  const shop = new FakeShopFinalize()
  const t0 = 4_000_000
  inbox.persist("evt_crash")
  const claimed = inbox.claim(t0)
  assert.equal(claimed.status, "processing")
  // Worker dies: no settle. Lease still live shortly after.
  assert.equal(inbox.claim(t0 + 30_000), null)
  // After the lease, the event is reclaimed and processed to completion.
  const done = processNext(inbox, shop, t0 + WEBHOOK_CLAIM_LEASE_MS + 1)
  assert.equal(done.row.status, "processed")
  assert.equal(shop.movements.length, 1)
  assert.equal(shop.receiptsSent, 1)
})

test("crash after the paid-flip: repair re-drive re-emits the receipt, never re-decrements", () => {
  const inbox = new FakeInbox()
  const shop = new FakeShopFinalize()
  const t0 = 5_000_000
  inbox.persist("evt_midcrash")

  // First drive: flip lands (+ progress marker), worker dies before effects.
  const row = inbox.claim(t0)
  const res = shop.finalize({ crashAfterFlip: true })
  assert.equal(res.flipped, true)
  row.progress.paid_flip = { order_id: "order-1" } // markStage, as the worker records it
  assert.equal(shop.receiptsSent, 0)

  // Re-drive after the lease: repairEffects comes from the marker.
  const done = processNext(inbox, shop, t0 + WEBHOOK_CLAIM_LEASE_MS + 1)
  assert.equal(done.row.status, "processed")
  assert.equal(shop.receiptsSent, 1) // the receipt was NOT lost
  assert.equal(shop.movements.length, 1) // and inventory moved exactly once
})

test("a failing event backs off, retries, and dead-letters at the ceiling", () => {
  const inbox = new FakeInbox()
  let now = 6_000_000
  inbox.persist("evt_bad")
  for (let i = 1; i <= WEBHOOK_MAX_ATTEMPTS; i++) {
    const row = inbox.claim(now)
    assert.ok(row, `attempt ${i} claimable`)
    inbox.settleFailed(row, now)
    if (i < WEBHOOK_MAX_ATTEMPTS) {
      assert.equal(row.status, "failed")
      assert.equal(inbox.claim(now + 1), null) // backoff holds
      now = row.availableAtMs + 1
    } else {
      assert.equal(row.status, "dead")
    }
  }
})

// ---------------------------------------------------------------------------
// Validation (addendum §4C) + money/key helpers.
// ---------------------------------------------------------------------------
const VALID_BASE = {
  eventLivemode: true,
  keyLivemode: true,
  eventCurrency: "usd",
  expectedCurrency: "USD",
  eventAmountCents: 5805,
  expectedDueCents: 5805,
  paymentQuoteRevision: "rev-1",
  orderQuoteRevision: "rev-1",
  sessionPaymentStatus: "paid",
  orderPaymentStatus: "unpaid",
}

test("validation: a matching payment passes clean", () => {
  assert.deepEqual(validatePaymentAgainstOrder(VALID_BASE), { block: null, warnings: [], alreadyPaid: false })
})

test("validation: livemode mismatch BLOCKS; unknown key mode skips the check", () => {
  assert.equal(validatePaymentAgainstOrder({ ...VALID_BASE, eventLivemode: false }).block, "livemode_mismatch")
  assert.equal(validatePaymentAgainstOrder({ ...VALID_BASE, eventLivemode: false, keyLivemode: null }).block, null)
})

test("validation: amount, currency, revision, payment-state are recorded warnings, never blocks", () => {
  const v = validatePaymentAgainstOrder({
    ...VALID_BASE,
    eventAmountCents: 9999,
    eventCurrency: "eur",
    paymentQuoteRevision: "rev-2",
    sessionPaymentStatus: "unpaid",
  })
  assert.equal(v.block, null)
  assert.equal(v.warnings.length, 4)
  assert.ok(v.warnings.some((w) => w.startsWith("amount_mismatch")))
  assert.ok(v.warnings.some((w) => w.startsWith("currency_mismatch")))
  assert.ok(v.warnings.some((w) => w.startsWith("quote_revision_mismatch")))
  assert.ok(v.warnings.some((w) => w.startsWith("payment_state")))
  // 1¢ tolerance: a rounding cent is not a discrepancy.
  assert.deepEqual(validatePaymentAgainstOrder({ ...VALID_BASE, eventAmountCents: 5806 }).warnings, [])
})

test("validation: expected due nets the gift-card tender; already-paid is reported", () => {
  assert.equal(expectedDueCentsFor(6805, 1000), 5805)
  assert.equal(expectedDueCentsFor(null, 1000), null)
  const v = validatePaymentAgainstOrder({ ...VALID_BASE, orderPaymentStatus: "paid" })
  assert.equal(v.alreadyPaid, true)
  assert.equal(paidClaimFor("paid"), "already_paid")
  assert.equal(paidClaimFor("unpaid"), "claim")
  assert.equal(paidClaimFor(null), "claim")
})

test("helpers: money strings and key modes parse without guessing", () => {
  assert.equal(moneyStringToCents("$49.99"), 4999)
  assert.equal(moneyStringToCents("49.99"), 4999)
  assert.equal(moneyStringToCents(12.5), 1250)
  assert.equal(moneyStringToCents("not-a-price"), null)
  assert.equal(moneyStringToCents(null), null)
  assert.equal(keyLivemodeFor("sk_live_abc"), true)
  assert.equal(keyLivemodeFor("sk_test_abc"), false)
  assert.equal(keyLivemodeFor("whsec_abc"), null)
  assert.equal(keyLivemodeFor(undefined), null)
})

test("effect identity: dedupe keys are stable and typed per effect", () => {
  assert.equal(effectDedupeKeyFor("order_receipt", "order-9"), "order_receipt:order-9")
  assert.equal(effectDedupeKeyFor("order_receipt", "order-9"), effectDedupeKeyFor("order_receipt", "order-9"))
  assert.equal(EFFECT_EVENT_TYPES.orderReceipt, "stripe.order.receipt")
  assert.equal(EFFECT_EVENT_TYPES.membershipNotifications, "stripe.membership.notifications")
})
