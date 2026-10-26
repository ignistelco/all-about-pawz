// ---------------------------------------------------------------------------
// dropship-pipe.test.mjs — automated evidence for the dropship order
// pipe (lib/dropship-pipe) against the PURE core (no DB, no Next
// runtime, no model, no network):
//
//   node --test scripts/dropship-pipe.test.mjs
//
//   Attribution: only the pipe's three suppliers are managed — CJ
//     (cj-dropshipping), Pet Drop Shipper (its commerce_suppliers
//     uuid), PETKIT (petkit). Kole, the manual brand suppliers and
//     every other supplier_id stay on the manual desk; rows that
//     already left 'to_order' are never touched (seller-fulfilled
//     orders never produce supplier-order rows at all — the pipe's
//     universe is commerce_supplier_orders only).
//   Pre-flight: bad lines, a missing/unparseable ship-to and a bad
//     ZIP block the row before any mapping or money.
//   Mapping validation: a mapped payload that drops a line,
//     duplicates one, changes a quantity, omits a supplier sku or
//     carries a bad ZIP is rejected in code — the model's output is
//     never trusted into a live order.
//   State machine + idempotency: a placed attempt never places
//     again; a dry-run records the would-be payload and fires
//     nothing; an unknown outcome reconciles from supplier status
//     and never re-fires placement, whether the supplier is found
//     or not.
//   Cache: fully-cached orders assemble without the model; a single
//     uncached line defeats assembly (never a partial order).
// ---------------------------------------------------------------------------

import { test } from "node:test"
import assert from "node:assert/strict"

import {
  CJ_SUPPLIER_ID,
  PETDROPSHIPPER_SUPPLIER_ID,
  PETKIT_SUPPLIER_ID,
  attemptKeyFor,
  canAttemptTransition,
  isAttemptTerminal,
  isPipeManagedSupplier,
  pipeSupplierDef,
  liveSwitchKey,
  preflightRow,
  validateMappedPayload,
  lineCacheKey,
  assembleFromCache,
  decidePassAction,
  runPipePass,
} from "../src/lib/dropship-pipe/core.ts"

const NOW = 1_760_000_000_000
const OPTS = { nowMs: NOW, retryAfterMs: 15 * 60 * 1000, reconcileAfterMs: 10 * 60 * 1000 }

const SHIP_TO = { name: "Jamie Customer", street1: "12 Elm St", city: "Memphis", state: "TN", zip: "38104" }

function row(overrides = {}) {
  return {
    id: "so-1",
    tenantId: "tenant-1",
    orderId: "order-100",
    supplierId: CJ_SUPPLIER_ID,
    status: "to_order",
    items: [
      { productId: "prod-a", sku: "SKU-A", name: "Chew Toy", quantity: 2 },
      { productId: "prod-b", sku: "SKU-B", name: "Leash", quantity: 1 },
    ],
    customerEmail: "jamie@example.com",
    ...overrides,
  }
}

const PAYLOAD_SHIP_TO = {
  name: "Jamie Customer",
  address1: "12 Elm St",
  city: "Memphis",
  state: "TN",
  zip: "38104",
  country: "United States",
  email: "jamie@example.com",
}

function payload(overrides = {}) {
  return {
    orderRef: "order-100",
    shipTo: { ...PAYLOAD_SHIP_TO },
    lines: [
      { productId: "prod-a", supplierSku: "SUP-A", quantity: 2 },
      { productId: "prod-b", supplierSku: "SUP-B", quantity: 1 },
    ],
    ...overrides,
  }
}

// ---------------------------------------------------------------------------
// Attribution
// ---------------------------------------------------------------------------

test("attribution: the three pipe suppliers resolve, everything else does not", () => {
  assert.equal(pipeSupplierDef(CJ_SUPPLIER_ID)?.key, "cj")
  assert.equal(pipeSupplierDef(CJ_SUPPLIER_ID)?.transport, "cj-api")
  assert.equal(pipeSupplierDef(PETDROPSHIPPER_SUPPLIER_ID)?.key, "petdropshipper")
  assert.equal(pipeSupplierDef(PETDROPSHIPPER_SUPPLIER_ID)?.transport, "api-anything")
  assert.equal(pipeSupplierDef(PETKIT_SUPPLIER_ID)?.key, "petkit")
  assert.equal(pipeSupplierDef(PETKIT_SUPPLIER_ID)?.apiAnythingSite, "petkit")
  // Not pipe-managed: Kole (feed supplier), the manual brands, junk.
  for (const other of ["koleimports", "daa27d71-7575-4ca0-ac5d-b66fc2e8b38a", "a94408c3-6926-470c-b9b6-604a37e6133f", "", "seller-123"]) {
    assert.equal(pipeSupplierDef(other), null, other)
    assert.equal(isPipeManagedSupplier(other), false, other)
  }
  assert.equal(liveSwitchKey(pipeSupplierDef(CJ_SUPPLIER_ID)), "dropship_pipe.cj_live")
  assert.equal(liveSwitchKey(pipeSupplierDef(PETKIT_SUPPLIER_ID)), "dropship_pipe.petkit_live")
})

test("attempt key: dropship-place:<supplierOrderId>", () => {
  assert.equal(attemptKeyFor("so-9"), "dropship-place:so-9")
})

// ---------------------------------------------------------------------------
// State machine
// ---------------------------------------------------------------------------

test("state machine: legal and illegal transitions", () => {
  assert.equal(canAttemptTransition("pending", "placing"), true)
  assert.equal(canAttemptTransition("placing", "placed"), true)
  assert.equal(canAttemptTransition("placing", "unknown_outcome"), true)
  assert.equal(canAttemptTransition("unknown_outcome", "reconciled"), true)
  assert.equal(canAttemptTransition("dry_run", "placing"), true)
  assert.equal(canAttemptTransition("failed", "placing"), true)
  // The double-order paths are closed:
  assert.equal(canAttemptTransition("unknown_outcome", "placing"), false)
  assert.equal(canAttemptTransition("unknown_outcome", "placed"), false)
  assert.equal(canAttemptTransition("placed", "placing"), false)
  assert.equal(canAttemptTransition("reconciled", "placing"), false)
  assert.equal(isAttemptTerminal("placed"), true)
  assert.equal(isAttemptTerminal("reconciled"), true)
  assert.equal(isAttemptTerminal("unknown_outcome"), false)
})

// ---------------------------------------------------------------------------
// Pre-flight
// ---------------------------------------------------------------------------

test("preflight: a clean row passes; each defect is named", () => {
  assert.deepEqual(preflightRow(row(), SHIP_TO), { ok: true, issues: [] })

  const unmanaged = preflightRow(row({ supplierId: "koleimports" }), SHIP_TO)
  assert.equal(unmanaged.ok, false)
  assert.match(unmanaged.issues.join(" "), /not managed/)

  const placed = preflightRow(row({ status: "ordered" }), SHIP_TO)
  assert.equal(placed.ok, false)
  assert.match(placed.issues.join(" "), /not 'to_order'/)

  const noLines = preflightRow(row({ items: [] }), SHIP_TO)
  assert.equal(noLines.ok, false)

  const zeroQty = preflightRow(row({ items: [{ productId: "p", quantity: 0 }] }), SHIP_TO)
  assert.equal(zeroQty.ok, false)
  assert.match(zeroQty.issues.join(" "), /quantity/)

  const noShip = preflightRow(row(), null)
  assert.equal(noShip.ok, false)
  assert.match(noShip.issues.join(" "), /ship-to/)

  const badZip = preflightRow(row(), { ...SHIP_TO, zip: "3810" })
  assert.equal(badZip.ok, false)
  assert.match(badZip.issues.join(" "), /ZIP/)
})

// ---------------------------------------------------------------------------
// Mapping validation
// ---------------------------------------------------------------------------

test("mapping validation: the good payload passes; each corruption is rejected", () => {
  const lines = row().items
  assert.deepEqual(validateMappedPayload(payload(), lines), { ok: true, errors: [] })

  const dropped = payload({ lines: [{ productId: "prod-a", supplierSku: "SUP-A", quantity: 2 }] })
  assert.equal(validateMappedPayload(dropped, lines).ok, false)

  const dup = payload({
    lines: [
      { productId: "prod-a", supplierSku: "SUP-A", quantity: 2 },
      { productId: "prod-a", supplierSku: "SUP-A", quantity: 2 },
      { productId: "prod-b", supplierSku: "SUP-B", quantity: 1 },
    ],
  })
  assert.equal(validateMappedPayload(dup, lines).ok, false)

  const wrongQty = payload({
    lines: [
      { productId: "prod-a", supplierSku: "SUP-A", quantity: 1 },
      { productId: "prod-b", supplierSku: "SUP-B", quantity: 1 },
    ],
  })
  const wrongQtyResult = validateMappedPayload(wrongQty, lines)
  assert.equal(wrongQtyResult.ok, false)
  assert.match(wrongQtyResult.errors.join(" "), /quantity/)

  const noSku = payload({
    lines: [
      { productId: "prod-a", supplierSku: "", quantity: 2 },
      { productId: "prod-b", supplierSku: "SUP-B", quantity: 1 },
    ],
  })
  assert.equal(validateMappedPayload(noSku, lines).ok, false)

  const badZip = payload({ shipTo: { ...PAYLOAD_SHIP_TO, zip: "ABCDE" } })
  assert.equal(validateMappedPayload(badZip, lines).ok, false)

  assert.equal(validateMappedPayload(null, lines).ok, false)
  assert.equal(validateMappedPayload("a string", lines).ok, false)
  assert.equal(validateMappedPayload({ orderRef: "order-100" }, lines).ok, false)
})

// ---------------------------------------------------------------------------
// Mapping cache
// ---------------------------------------------------------------------------

test("cache: keys are stable per (supplier, product, sku); assembly needs every line", () => {
  assert.equal(lineCacheKey("cj", "p1", "s1"), lineCacheKey("cj", "p1", "s1"))
  assert.notEqual(lineCacheKey("cj", "p1", "s1"), lineCacheKey("cj", "p1", "s2"))
  assert.notEqual(lineCacheKey("cj", "p1", "s1"), lineCacheKey("petkit", "p1", "s1"))

  const r = row()
  const cache = new Map([
    [lineCacheKey(r.supplierId, "prod-a", "SKU-A"), { supplierSku: "SUP-A" }],
    [lineCacheKey(r.supplierId, "prod-b", "SKU-B"), { supplierSku: "SUP-B", options: { size: "M" } }],
  ])
  const assembled = assembleFromCache(r, SHIP_TO, cache)
  assert.ok(assembled)
  assert.equal(assembled.orderRef, "order-100")
  assert.equal(assembled.lines.length, 2)
  assert.equal(assembled.lines[0].quantity, 2)
  assert.deepEqual(validateMappedPayload(assembled, r.items), { ok: true, errors: [] })

  cache.delete(lineCacheKey(r.supplierId, "prod-b", "SKU-B"))
  assert.equal(assembleFromCache(r, SHIP_TO, cache), null)
})

// ---------------------------------------------------------------------------
// Pass decisions
// ---------------------------------------------------------------------------

test("decisions: place / reconcile / skip follow the table", () => {
  const r = row()
  assert.deepEqual(decidePassAction(r, null, OPTS), { kind: "place" })
  assert.equal(decidePassAction(row({ status: "ordered" }), null, OPTS).kind, "skip")
  assert.equal(decidePassAction(row({ status: "cancelled" }), null, OPTS).kind, "skip")
  assert.equal(decidePassAction(r, { state: "placed", updatedAtMs: NOW - 999999 }, OPTS).kind, "skip")
  assert.equal(decidePassAction(r, { state: "reconciled", updatedAtMs: NOW - 999999 }, OPTS).kind, "skip")
  // Unknown outcomes: fresh waits, stale reconciles — never places.
  assert.equal(decidePassAction(r, { state: "unknown_outcome", updatedAtMs: NOW - 1000 }, OPTS).kind, "skip")
  assert.equal(decidePassAction(r, { state: "unknown_outcome", updatedAtMs: NOW - 3600000 }, OPTS).kind, "reconcile")
  // A stale claim reconciles first (the placement may have landed).
  assert.equal(decidePassAction(r, { state: "placing", updatedAtMs: NOW - 3600000 }, OPTS).kind, "reconcile")
  assert.equal(decidePassAction(r, { state: "placing", updatedAtMs: NOW - 1000 }, OPTS).kind, "skip")
  // Retryable states: fresh waits, stale places.
  assert.equal(decidePassAction(r, { state: "failed", updatedAtMs: NOW - 1000 }, OPTS).kind, "skip")
  assert.equal(decidePassAction(r, { state: "failed", updatedAtMs: NOW - 3600000 }, OPTS).kind, "place")
  assert.equal(decidePassAction(r, { state: "dry_run", updatedAtMs: NOW - 3600000 }, OPTS).kind, "place")
  assert.equal(decidePassAction(r, { state: "blocked", updatedAtMs: NOW - 3600000 }, OPTS).kind, "place")
})

// ---------------------------------------------------------------------------
// Pass orchestration — fake handlers, the money-safety properties
// ---------------------------------------------------------------------------

function makeWorld(placeImpl) {
  const world = {
    events: [],
    calls: { map: 0, place: 0, reconcile: 0 },
    handlers: null,
  }
  world.handlers = {
    async map() {
      world.calls.map += 1
      return payload()
    },
    async place(item, p) {
      world.calls.place += 1
      return placeImpl(item, p)
    },
    async reconcile() {
      world.calls.reconcile += 1
      return world.reconcileOutcome
    },
    async record(event) {
      world.events.push(event)
    },
  }
  world.reconcileOutcome = { kind: "not_found" }
  return world
}

function item(r, { live = true, attempt = null } = {}) {
  return { row: r, shipTo: SHIP_TO, attempt, live }
}

test("pass: a live row places once — and a second pass never places it again", async () => {
  const world = makeWorld(async () => ({ kind: "placed", supplierOrderRef: "CJ-123" }))
  const first = await runPipePass([item(row())], world.handlers, OPTS)
  assert.equal(first.placed, 1)
  assert.equal(world.calls.place, 1)
  assert.equal(world.events.at(-1).to, "placed")
  assert.equal(world.events.at(-1).supplierOrderRef, "CJ-123")

  // The ledger now says placed (and in life the row is 'ordered'
  // too — either guard alone must stop a re-place).
  const second = await runPipePass(
    [item(row(), { attempt: { state: "placed", updatedAtMs: NOW } })],
    world.handlers,
    OPTS,
  )
  assert.equal(second.skipped, 1)
  assert.equal(world.calls.place, 1)
})

test("pass: dry-run records the would-be payload and fires nothing", async () => {
  const world = makeWorld(async () => ({ kind: "placed", supplierOrderRef: "X" }))
  const summary = await runPipePass([item(row({ supplierId: PETKIT_SUPPLIER_ID }), { live: false })], world.handlers, OPTS)
  assert.equal(summary.dryRun, 1)
  assert.equal(world.calls.place, 0)
  assert.equal(world.calls.map, 1)
  const event = world.events.at(-1)
  assert.equal(event.to, "dry_run")
  assert.deepEqual(event.payload, payload())
})

test("pass: unknown outcome reconciles from supplier status — found", async () => {
  const world = makeWorld(async () => ({ kind: "unknown", error: "network died mid-call" }))
  const first = await runPipePass([item(row())], world.handlers, OPTS)
  assert.equal(first.unknownOutcome, 1)
  assert.equal(world.calls.place, 1)

  world.reconcileOutcome = { kind: "found", supplierOrderRef: "CJ-999" }
  const second = await runPipePass(
    [item(row(), { attempt: { state: "unknown_outcome", updatedAtMs: NOW - 3600000 } })],
    world.handlers,
    OPTS,
  )
  assert.equal(second.reconciled, 1)
  assert.equal(world.calls.reconcile, 1)
  assert.equal(world.calls.place, 1) // never re-fired
  assert.equal(world.events.at(-1).to, "reconciled")
  assert.equal(world.events.at(-1).supplierOrderRef, "CJ-999")
})

test("pass: unknown outcome, supplier has no record — stays unknown, still never re-fires", async () => {
  const world = makeWorld(async () => ({ kind: "unknown", error: "timeout" }))
  await runPipePass([item(row())], world.handlers, OPTS)
  world.reconcileOutcome = { kind: "not_found" }
  const second = await runPipePass(
    [item(row(), { attempt: { state: "unknown_outcome", updatedAtMs: NOW - 3600000 } })],
    world.handlers,
    OPTS,
  )
  assert.equal(second.reconcilePending, 1)
  assert.equal(world.calls.place, 1)
  assert.equal(world.events.at(-1).to, "unknown_outcome")
})

test("pass: not_sent is a retryable failure; a mapping failure fires nothing", async () => {
  const world = makeWorld(async () => ({ kind: "not_sent", error: "CJ not configured" }))
  const summary = await runPipePass([item(row())], world.handlers, OPTS)
  assert.equal(summary.failed, 1)
  assert.equal(world.events.at(-1).to, "failed")

  const badMap = makeWorld(async () => ({ kind: "placed", supplierOrderRef: "X" }))
  badMap.handlers.map = async () => {
    throw new Error("AI mapping invalid: order line prod-b is not covered")
  }
  const s2 = await runPipePass([item(row())], badMap.handlers, OPTS)
  assert.equal(s2.failed, 1)
  assert.equal(badMap.calls.place, 0)
  assert.match(badMap.events.at(-1).error, /mapping failed/)
})

test("pass: preflight blocks before mapping — unmanaged supplier, bad address", async () => {
  const world = makeWorld(async () => ({ kind: "placed", supplierOrderRef: "X" }))
  const unmanaged = await runPipePass([item(row({ supplierId: "koleimports" }))], world.handlers, OPTS)
  assert.equal(unmanaged.blocked, 1)
  assert.equal(world.calls.map, 0)
  assert.equal(world.calls.place, 0)

  const noShip = await runPipePass([{ ...item(row()), shipTo: null }], world.handlers, OPTS)
  assert.equal(noShip.blocked, 1)
  assert.match(world.events.at(-1).error, /ship-to/)
})
