// ---------------------------------------------------------------------------
// dropship-pipe/core.ts — the PURE core of the dropship order pipe:
// supplier registry, pre-flight validation, mapped-payload validation,
// the attempt state machine, and the pass orchestration (handlers
// injected, so scripts/dropship-pipe.test.mjs drives the whole pass
// against fakes — no DB, no network, no model).
//
// THE PIPE IN ONE PARAGRAPH: the Stripe webhook already splits every
// paid house order into commerce_supplier_orders rows (one per
// supplier, status 'to_order') via createSupplierOrders, and staff
// have always worked those rows BY HAND at the Supplier Orders desk —
// checking lines and addresses, then firing the supplier's push.
// This pipe is that desk, automated: it claims 'to_order' rows for
// the suppliers it manages, runs the AI mapping step (the checking /
// shaping work a human did), and fires the SAME push functions the
// desk fires (placed_by = 'dropship-pipe'). Suppliers it does not
// manage stay manual, exactly as before. Nothing here knows about
// seller-fulfilled packages: supplier-order rows only ever exist for
// house dropship lines.
// ---------------------------------------------------------------------------

import { createHash } from "node:crypto"

// ---------------------------------------------------------------------------
// Supplier registry — the suppliers this pipe manages, and how each
// one is transmitted. supplier_id values are the platform's own
// (erp_products.metadata->>'supplier_id' / commerce_suppliers.id).
// ---------------------------------------------------------------------------

export type SupplierTransport = "cj-api" | "api-anything"

export interface PipeSupplierDef {
  /** commerce_suppliers.id / metadata supplier_id value. */
  supplierId: string
  /** Short key used in app_settings switch names + docs. */
  key: "cj" | "petdropshipper" | "petkit"
  /** Supplier names are INTERNAL ONLY (never public UI). */
  displayName: string
  transport: SupplierTransport
  /** API Anything site id (taught spec name) for api-anything suppliers. */
  apiAnythingSite: string | null
}

export const CJ_SUPPLIER_ID = "cj-dropshipping"
export const PETDROPSHIPPER_SUPPLIER_ID = "3ca6dd5a-3291-4c95-916f-acff25b77b2e"
export const PETKIT_SUPPLIER_ID = "petkit"

export const PIPE_SUPPLIERS: readonly PipeSupplierDef[] = [
  {
    supplierId: CJ_SUPPLIER_ID,
    key: "cj",
    displayName: "CJ Dropshipping",
    transport: "cj-api",
    apiAnythingSite: null,
  },
  {
    supplierId: PETDROPSHIPPER_SUPPLIER_ID,
    key: "petdropshipper",
    displayName: "Pet Drop Shipper",
    transport: "api-anything",
    apiAnythingSite: "petdropshipper",
  },
  {
    supplierId: PETKIT_SUPPLIER_ID,
    key: "petkit",
    displayName: "PETKIT",
    transport: "api-anything",
    apiAnythingSite: "petkit",
  },
]

const BY_ID = new Map(PIPE_SUPPLIERS.map((s) => [s.supplierId, s]))

/** The pipe's definition for a supplier id, or null when the pipe
 *  does not manage that supplier (its rows stay on the manual desk). */
export function pipeSupplierDef(supplierId: string): PipeSupplierDef | null {
  return BY_ID.get(supplierId) ?? null
}

export function isPipeManagedSupplier(supplierId: string): boolean {
  return BY_ID.has(supplierId)
}

/** app_settings key of a supplier's live switch. Placement only fires
 *  when this holds the jsonb string 'true'; anything else = dry-run. */
export function liveSwitchKey(def: PipeSupplierDef): string {
  return `dropship_pipe.${def.key}_live`
}

// ---------------------------------------------------------------------------
// Attempt ledger — one attempt per supplier-order row, keyed
// dropship-place:<supplierOrderId> (the label system's attempt-key
// discipline: the claim IS the ledger row, so a package/row can never
// be placed twice by two runners).
// ---------------------------------------------------------------------------

export function attemptKeyFor(supplierOrderId: string): string {
  return `dropship-place:${supplierOrderId}`
}

export type AttemptState =
  | "pending"
  | "placing"
  | "placed"
  | "dry_run"
  | "unknown_outcome"
  | "reconciled"
  | "failed"
  | "blocked"

const TRANSITIONS: Record<AttemptState, readonly AttemptState[]> = {
  pending: ["placing", "blocked"],
  placing: ["placed", "dry_run", "unknown_outcome", "reconciled", "failed", "blocked"],
  placed: [],
  // A dry-run attempt is reclaimable once the supplier goes live (or
  // the payload inputs change): it re-enters placing.
  dry_run: ["placing"],
  // Unknown outcomes reconcile from the supplier's own status — they
  // NEVER re-enter placing (that is the double-order path).
  unknown_outcome: ["reconciled", "failed"],
  reconciled: [],
  // Failed (the placement provably never reached the supplier — a
  // config error, a validation refusal, a pre-send rejection) may be
  // retried by a later pass.
  failed: ["placing"],
  // Blocked = the row's own facts are wrong (bad lines, unparseable
  // address). A later pass re-checks after a human fixes the facts.
  blocked: ["placing"],
}

export function canAttemptTransition(from: AttemptState, to: AttemptState): boolean {
  return (TRANSITIONS[from] ?? []).includes(to)
}

/** States after which a pass must never touch the row again. */
export function isAttemptTerminal(state: AttemptState): boolean {
  return state === "placed" || state === "reconciled"
}

// ---------------------------------------------------------------------------
// Row + line shapes (commerce_supplier_orders rows, as the desk reads
// them) and the ship-to the parser recovered.
// ---------------------------------------------------------------------------

export interface SupplierOrderLineLike {
  productId: string
  sku?: string | null
  name?: string | null
  quantity: number
}

export interface SupplierOrderRowLike {
  id: string
  tenantId: string
  orderId: string
  supplierId: string
  status: string // 'to_order' | 'ordered' | 'shipped' | 'cancelled'
  items: SupplierOrderLineLike[]
  customerEmail?: string | null
}

export interface ShipToLike {
  name: string
  street1: string
  city: string
  state: string
  zip: string
}

// ---------------------------------------------------------------------------
// Pre-flight — the deterministic half of the human's desk check. The
// AI step never gets to rescue a row that fails here: money never
// moves on guessed facts.
// ---------------------------------------------------------------------------

export interface PreflightResult {
  ok: boolean
  issues: string[]
}

export function preflightRow(
  row: SupplierOrderRowLike,
  shipTo: ShipToLike | null,
): PreflightResult {
  const issues: string[] = []
  if (!pipeSupplierDef(row.supplierId)) {
    issues.push(`supplier '${row.supplierId}' is not managed by the dropship pipe`)
  }
  if (row.status !== "to_order") {
    issues.push(`supplier order is '${row.status}', not 'to_order' — refusing to place twice`)
  }
  if (!Array.isArray(row.items) || row.items.length === 0) {
    issues.push("supplier order has no lines")
  } else {
    for (const [i, line] of row.items.entries()) {
      if (!line.productId) issues.push(`line ${i + 1} has no productId`)
      if (!Number.isFinite(line.quantity) || Math.trunc(line.quantity) <= 0) {
        issues.push(`line ${i + 1} (${line.name || line.productId || "?"}) has no positive quantity`)
      }
    }
  }
  if (!shipTo) {
    issues.push("no parseable ship-to address with a ZIP — refusing to push a guessed address")
  } else {
    if (!shipTo.street1?.trim()) issues.push("ship-to has no street address")
    if (!shipTo.city?.trim()) issues.push("ship-to has no city")
    if (!shipTo.state?.trim()) issues.push("ship-to has no state")
    if (!/^\d{5}(-\d{4})?$/.test(shipTo.zip?.trim() || "")) {
      issues.push(`ship-to ZIP '${shipTo.zip || ""}' is not a US ZIP`)
    }
  }
  return { ok: issues.length === 0, issues }
}

// ---------------------------------------------------------------------------
// The mapping contract — what the AI step produces for a supplier
// whose payload WE shape (the api-anything taught operations), and
// the schema the produced payload is validated against IN CODE. A
// malformed mapping fails the attempt; it never guesses into a live
// order.
// ---------------------------------------------------------------------------

export interface MappedLine {
  /** Our catalog product id — must cover every order line once. */
  productId: string
  /** The supplier's own sku / variant id for the product. */
  supplierSku: string
  quantity: number
  /** Supplier-specific option choices (variant, color, …). */
  options?: Record<string, string>
}

export interface MappedOrderPayload {
  /** Our platform order id — the supplier-side idempotency anchor
   *  where the taught operation accepts one. */
  orderRef: string
  shipTo: {
    name: string
    address1: string
    address2?: string
    city: string
    state: string
    zip: string
    country: string
    phone?: string
    email?: string
  }
  lines: MappedLine[]
  notes?: string
}

type FieldType = "string" | "number" | "object" | "array"
interface FieldRule {
  type: FieldType
  required?: boolean
  maxLength?: number
  minItems?: number
}

/** The create-order payload schema for taught-operation suppliers —
 *  this is ALSO the contract TEACHING.md teaches against: the taught
 *  `create-order` operation takes this object as its `payload` arg. */
export const CREATE_ORDER_PAYLOAD_SCHEMA: Record<string, FieldRule> = {
  orderRef: { type: "string", required: true, maxLength: 64 },
  shipTo: { type: "object", required: true },
  lines: { type: "array", required: true, minItems: 1 },
}

const SHIPTO_SCHEMA: Record<string, FieldRule> = {
  name: { type: "string", required: true, maxLength: 80 },
  address1: { type: "string", required: true, maxLength: 120 },
  city: { type: "string", required: true, maxLength: 60 },
  state: { type: "string", required: true, maxLength: 60 },
  zip: { type: "string", required: true, maxLength: 16 },
  country: { type: "string", required: true, maxLength: 60 },
}

function checkFields(
  schema: Record<string, FieldRule>,
  obj: Record<string, unknown>,
  path: string,
  errors: string[],
): void {
  for (const [field, rule] of Object.entries(schema)) {
    const v = obj[field]
    const at = path ? `${path}.${field}` : field
    if (v === undefined || v === null || v === "") {
      if (rule.required) errors.push(`${at} is required`)
      continue
    }
    const t = Array.isArray(v) ? "array" : typeof v
    if (t !== rule.type) {
      errors.push(`${at} must be a ${rule.type}, got ${t}`)
      continue
    }
    if (rule.type === "string" && rule.maxLength && String(v).length > rule.maxLength) {
      errors.push(`${at} exceeds ${rule.maxLength} chars`)
    }
    if (rule.type === "array" && rule.minItems && (v as unknown[]).length < rule.minItems) {
      errors.push(`${at} must have at least ${rule.minItems} item(s)`)
    }
  }
}

export interface PayloadValidation {
  ok: boolean
  errors: string[]
}

/**
 * Validate a mapped payload against the create-order schema AND the
 * order it claims to map: every order line covered exactly once, with
 * matching quantities, and a US ship-to with a real ZIP. This is the
 * gate between the model's output and any live order.
 */
export function validateMappedPayload(
  payload: unknown,
  orderLines: SupplierOrderLineLike[],
): PayloadValidation {
  const errors: string[] = []
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, errors: ["payload is not an object"] }
  }
  const p = payload as Record<string, unknown>
  checkFields(CREATE_ORDER_PAYLOAD_SCHEMA, p, "", errors)

  const shipTo = p.shipTo as Record<string, unknown> | undefined
  if (shipTo && typeof shipTo === "object" && !Array.isArray(shipTo)) {
    checkFields(SHIPTO_SCHEMA, shipTo, "shipTo", errors)
    const zip = String(shipTo.zip || "")
    if (zip && !/^\d{5}(-\d{4})?$/.test(zip)) errors.push(`shipTo.zip '${zip}' is not a US ZIP`)
  }

  const lines = p.lines as unknown
  if (Array.isArray(lines)) {
    const seen = new Map<string, number>()
    for (const [i, raw] of lines.entries()) {
      const line = (raw ?? {}) as Record<string, unknown>
      if (typeof line.productId !== "string" || !line.productId) {
        errors.push(`lines[${i}].productId is required`)
        continue
      }
      if (typeof line.supplierSku !== "string" || !line.supplierSku) {
        errors.push(`lines[${i}].supplierSku is required`)
      }
      const qty = Number(line.quantity)
      if (!Number.isFinite(qty) || Math.trunc(qty) <= 0) {
        errors.push(`lines[${i}].quantity must be a positive integer`)
      }
      seen.set(line.productId, (seen.get(line.productId) ?? 0) + 1)
    }
    for (const want of orderLines) {
      const count = seen.get(want.productId) ?? 0
      if (count === 0) errors.push(`order line ${want.productId} (${want.name || "?"}) is not covered by the mapping`)
      if (count > 1) errors.push(`order line ${want.productId} is mapped ${count} times`)
      const mapped = (lines as Record<string, unknown>[]).find((l) => l.productId === want.productId)
      if (mapped && Number(mapped.quantity) !== Math.trunc(want.quantity)) {
        errors.push(
          `order line ${want.productId} quantity ${want.quantity} mapped as ${String(mapped.quantity)}`,
        )
      }
    }
  }
  return { ok: errors.length === 0, errors }
}

// ---------------------------------------------------------------------------
// Mapping cache — per (supplier, product): the model's line mapping
// is cached so repeat orders of the same product skip the model.
// ---------------------------------------------------------------------------

export function lineCacheKey(supplierId: string, productId: string, sku: string | null | undefined): string {
  return createHash("sha256")
    .update(`${supplierId}\u0000${productId}\u0000${sku ?? ""}`)
    .digest("hex")
    .slice(0, 32)
}

export interface CachedLineMapping {
  supplierSku: string
  options?: Record<string, string>
}

/** Assemble a payload from fully-cached line mappings + the order's
 *  own ship-to. Returns null when ANY line is uncached (the model
 *  must run) — a partial assembly never ships. */
export function assembleFromCache(
  row: SupplierOrderRowLike,
  shipTo: ShipToLike,
  cache: Map<string, CachedLineMapping>,
): MappedOrderPayload | null {
  const lines: MappedLine[] = []
  for (const line of row.items) {
    const hit = cache.get(lineCacheKey(row.supplierId, line.productId, line.sku))
    if (!hit) return null
    lines.push({
      productId: line.productId,
      supplierSku: hit.supplierSku,
      quantity: Math.trunc(line.quantity),
      ...(hit.options ? { options: hit.options } : {}),
    })
  }
  return {
    orderRef: row.orderId,
    shipTo: {
      name: shipTo.name,
      address1: shipTo.street1,
      city: shipTo.city,
      state: shipTo.state,
      zip: shipTo.zip,
      country: "United States",
      ...(row.customerEmail ? { email: row.customerEmail } : {}),
    },
    lines,
  }
}

// ---------------------------------------------------------------------------
// Pass decisions — pure: given a row + its attempt, what (if anything)
// may this pass do? The runner (pipe.ts) executes the decision; the
// tests pin the decision table.
// ---------------------------------------------------------------------------

export interface AttemptLike {
  state: AttemptState
  updatedAtMs: number
}

export type PassAction =
  | { kind: "place" }
  | { kind: "reconcile" }
  | { kind: "skip"; reason: string }

export interface DecideOpts {
  nowMs: number
  /** How long a failed/blocked/dry-run attempt waits before retry. */
  retryAfterMs: number
  /** How long an unknown outcome waits before a reconcile probe. */
  reconcileAfterMs: number
}

export function decidePassAction(
  row: SupplierOrderRowLike,
  attempt: AttemptLike | null,
  opts: DecideOpts,
): PassAction {
  // The row already left 'to_order' (placed by the pipe, the desk, or
  // anyone): there is nothing to place, whatever the ledger says.
  if (row.status !== "to_order") {
    return { kind: "skip", reason: `row is '${row.status}'` }
  }
  if (!attempt) return { kind: "place" }
  switch (attempt.state) {
    case "placed":
    case "reconciled":
      return { kind: "skip", reason: `attempt already ${attempt.state}` }
    case "unknown_outcome":
      return opts.nowMs - attempt.updatedAtMs >= opts.reconcileAfterMs
        ? { kind: "reconcile" }
        : { kind: "skip", reason: "unknown outcome inside its reconcile wait" }
    case "placing":
      // A claim whose runner died. Never re-place blind: reconcile
      // first — the placement may have landed before the crash.
      return opts.nowMs - attempt.updatedAtMs >= opts.reconcileAfterMs
        ? { kind: "reconcile" }
        : { kind: "skip", reason: "attempt is inside its claim lease" }
    case "dry_run":
    case "failed":
    case "blocked":
    case "pending":
      return opts.nowMs - attempt.updatedAtMs >= opts.retryAfterMs
        ? { kind: "place" }
        : { kind: "skip", reason: `attempt ${attempt.state} inside its retry wait` }
  }
}

// ---------------------------------------------------------------------------
// Pass orchestration — pure control flow over injected handlers.
// pipe.ts wires the real handlers (SQL claim, AI map, supplier push,
// status reconcile, ledger writes); the tests wire fakes and pin the
// money-safety properties:
//   • a placed attempt is never placed again;
//   • an unknown outcome reconciles from supplier status and never
//     re-fires placement;
//   • a dry-run records the would-be payload and fires nothing.
// ---------------------------------------------------------------------------

export interface WorkItem {
  row: SupplierOrderRowLike
  shipTo: ShipToLike | null
  attempt: AttemptLike | null
  live: boolean
}

export type PlaceOutcome =
  | { kind: "placed"; supplierOrderRef: string }
  | { kind: "not_sent"; error: string } // provably never reached the supplier
  | { kind: "unknown"; error: string } // may have landed — reconcile, never re-fire

export type ReconcileOutcome =
  | { kind: "found"; supplierOrderRef: string }
  | { kind: "not_found" }
  | { kind: "inconclusive"; error: string }

export interface PipeHandlers {
  /** AI mapping step. Returns the validated payload, or throws /
   *  returns null when no valid mapping exists. For suppliers whose
   *  push shapes its own payload (CJ), returns the deterministic
   *  pre-flight record instead. */
  map(item: WorkItem): Promise<MappedOrderPayload | null>
  place(item: WorkItem, payload: MappedOrderPayload | null): Promise<PlaceOutcome>
  reconcile(item: WorkItem): Promise<ReconcileOutcome>
  record(event: AttemptEvent): Promise<void>
}

export interface AttemptEvent {
  supplierOrderId: string
  to: AttemptState
  payload?: MappedOrderPayload | null
  supplierOrderRef?: string
  error?: string
}

export interface PassSummary {
  considered: number
  placed: number
  dryRun: number
  blocked: number
  failed: number
  unknownOutcome: number
  reconciled: number
  reconcilePending: number
  skipped: number
}

export async function runPipePass(items: WorkItem[], handlers: PipeHandlers, opts: DecideOpts): Promise<PassSummary> {
  const summary: PassSummary = {
    considered: items.length,
    placed: 0,
    dryRun: 0,
    blocked: 0,
    failed: 0,
    unknownOutcome: 0,
    reconciled: 0,
    reconcilePending: 0,
    skipped: 0,
  }
  for (const item of items) {
    const action = decidePassAction(item.row, item.attempt, opts)
    if (action.kind === "skip") {
      summary.skipped += 1
      continue
    }
    if (action.kind === "reconcile") {
      const outcome = await handlers.reconcile(item)
      if (outcome.kind === "found") {
        await handlers.record({
          supplierOrderId: item.row.id,
          to: "reconciled",
          supplierOrderRef: outcome.supplierOrderRef,
        })
        summary.reconciled += 1
      } else {
        // Not found / inconclusive: the attempt STAYS unknown_outcome
        // (its updatedAt refreshes via the probe record) — it is never
        // converted into a fresh placement.
        await handlers.record({
          supplierOrderId: item.row.id,
          to: "unknown_outcome",
          error: outcome.kind === "not_found" ? "reconcile: supplier has no record of this order yet" : outcome.error,
        })
        summary.reconcilePending += 1
      }
      continue
    }
    // action.kind === "place"
    const pre = preflightRow(item.row, item.shipTo)
    if (!pre.ok) {
      await handlers.record({ supplierOrderId: item.row.id, to: "blocked", error: pre.issues.join("; ") })
      summary.blocked += 1
      continue
    }
    let payload: MappedOrderPayload | null
    try {
      payload = await handlers.map(item)
    } catch (e) {
      await handlers.record({
        supplierOrderId: item.row.id,
        to: "failed",
        error: `mapping failed: ${e instanceof Error ? e.message : String(e)}`,
      })
      summary.failed += 1
      continue
    }
    if (!item.live) {
      // Dry-run: the would-be payload is the deliverable. Nothing is
      // fired, the row stays 'to_order' for the desk / a live pass.
      await handlers.record({ supplierOrderId: item.row.id, to: "dry_run", payload })
      summary.dryRun += 1
      continue
    }
    const outcome = await handlers.place(item, payload)
    if (outcome.kind === "placed") {
      await handlers.record({
        supplierOrderId: item.row.id,
        to: "placed",
        payload,
        supplierOrderRef: outcome.supplierOrderRef,
      })
      summary.placed += 1
    } else if (outcome.kind === "not_sent") {
      await handlers.record({ supplierOrderId: item.row.id, to: "failed", payload, error: outcome.error })
      summary.failed += 1
    } else {
      await handlers.record({ supplierOrderId: item.row.id, to: "unknown_outcome", payload, error: outcome.error })
      summary.unknownOutcome += 1
    }
  }
  return summary
}
