// ---------------------------------------------------------------------------
// dropship-pipe/pipe.ts — the runner: the Supplier Orders desk,
// automated. One pass =
//   1. CLAIM — 'to_order' commerce_supplier_orders rows for the
//      pipe's suppliers, taken FOR UPDATE SKIP LOCKED (the webhook
//      worker's claim discipline), each backed by its attempt-ledger
//      row (dropship-place:<supplierOrderId>). Place-bound claims
//      flip the attempt to 'placing' before anything fires, so two
//      runners can never place the same row, and a crash mid-pass
//      leaves a stale claim the next pass reconciles — never
//      re-fires.
//   2. PLACE / RECONCILE — core.runPipePass executes the pure
//      decision table over the claimed items with the handlers wired
//      below: pre-flight → AI mapping → per-supplier live switch
//      (dry-run unless app_settings dropship_pipe.<supplier>_live
//      holds the jsonb string 'true') → the desk's own push
//      functions → outcome classification onto the attempt ledger.
//   3. TRACKING — pipe-placed rows still 'ordered' without tracking
//      get the supplier's tracking sync (the desk's functions own
//      the shipped effects, unchanged).
//
// Pre-cutover honesty: until migration 20261201 is applied live the
// probe reports the store absent and every pass no-ops — the pipe
// never half-runs without its ledger.
// ---------------------------------------------------------------------------

import { pgQuery } from "@/lib/pg"
import { withPg } from "@/lib/crm/enterprise"
import {
  PIPE_SUPPLIERS,
  attemptKeyFor,
  decidePassAction,
  liveSwitchKey,
  pipeSupplierDef,
  runPipePass,
  type AttemptEvent,
  type AttemptState,
  type PassSummary,
  type PipeHandlers,
  type PlaceOutcome,
  type SupplierOrderRowLike,
  type WorkItem,
} from "./core"
import { mapOrderForSupplier } from "./ai-map"
import {
  ApiAnythingError,
  ApiAnythingNotTaughtError,
  lookupTaughtOrderByOrderRef,
} from "./suppliers/api-anything"
import {
  loadShipToForRow,
  placeCjForPipe,
  reconcileCjForPipe,
  syncCjTrackingForPipe,
  PIPE_PLACED_BY,
} from "./suppliers/cj"
import { pushPetdropshipperSupplierOrder, syncPetdropshipperSupplierOrderTracking } from "./suppliers/petdropshipper"
import { pushPetkitSupplierOrder, syncPetkitSupplierOrderTracking } from "./suppliers/petkit"

const RETRY_AFTER_MS = 15 * 60 * 1000
const RECONCILE_AFTER_MS = 10 * 60 * 1000
const DEFAULT_LIMIT = 20
const TRACKING_LIMIT = 20
const DECIDE_OPTS = { retryAfterMs: RETRY_AFTER_MS, reconcileAfterMs: RECONCILE_AFTER_MS }

// ---------------------------------------------------------------------------
// Store probe + live switches
// ---------------------------------------------------------------------------

export async function probeDropshipPipeStore(): Promise<boolean> {
  try {
    const rows = await pgQuery<{ ok: boolean }>(
      `SELECT to_regclass('public.dropship_pipe_attempts') IS NOT NULL AS ok`,
      [],
    )
    return rows[0]?.ok === true
  } catch {
    return false
  }
}

async function readLiveSwitches(): Promise<Map<string, boolean>> {
  const out = new Map<string, boolean>(PIPE_SUPPLIERS.map((d) => [d.supplierId, false]))
  const rows = await pgQuery<{ key: string; value: unknown }>(
    `SELECT key, value FROM app_settings WHERE key = ANY($1::text[])`,
    [PIPE_SUPPLIERS.map((d) => liveSwitchKey(d))],
  )
  for (const r of rows) {
    const def = PIPE_SUPPLIERS.find((d) => liveSwitchKey(d) === r.key)
    if (!def) continue
    const v = r.value
    out.set(def.supplierId, v === true || (typeof v === "string" && v.trim().toLowerCase() === "true"))
  }
  return out
}

// ---------------------------------------------------------------------------
// Claim
// ---------------------------------------------------------------------------

interface ClaimedRow {
  row: SupplierOrderRowLike
  attemptState: AttemptState | null
  attemptUpdatedAtMs: number
}

async function claimWorkItems(limit: number): Promise<ClaimedRow[] | null> {
  const managed = PIPE_SUPPLIERS.map((d) => d.supplierId)
  return withPg(async (c) => {
    await c.query("BEGIN")
    try {
      const { rows } = await c.query(
        `SELECT so.id::text AS id, so.tenant_id::text AS tenant_id,
                so.order_id, so.supplier_id, so.status, so.items, so.customer_email,
                a.state AS attempt_state, a.updated_at AS attempt_updated_at
           FROM public.commerce_supplier_orders so
           LEFT JOIN public.dropship_pipe_attempts a ON a.supplier_order_id = so.id
          WHERE so.status = 'to_order'
            AND so.supplier_id = ANY($1::text[])
            AND (
              a.attempt_key IS NULL
              OR (a.state IN ('dry_run','failed','blocked','pending')
                  AND a.updated_at <= now() - make_interval(secs => $2::double precision / 1000))
              OR (a.state IN ('placing','unknown_outcome')
                  AND a.updated_at <= now() - make_interval(secs => $3::double precision / 1000))
            )
          ORDER BY so.created_at ASC
          LIMIT $4
          FOR UPDATE OF so SKIP LOCKED`,
        [managed, RETRY_AFTER_MS, RECONCILE_AFTER_MS, limit],
      )
      const claimed: ClaimedRow[] = (rows as any[]).map((r) => ({
        row: {
          id: String(r.id),
          tenantId: String(r.tenant_id),
          orderId: String(r.order_id),
          supplierId: String(r.supplier_id),
          status: String(r.status),
          items: (Array.isArray(r.items) ? r.items : []).map((li: any) => ({
            productId: String(li?.productId || ""),
            sku: li?.sku ? String(li.sku) : null,
            name: li?.name ? String(li.name) : null,
            quantity: Math.max(0, Math.trunc(Number(li?.quantity) || 0)),
          })),
          customerEmail: r.customer_email ? String(r.customer_email) : null,
        },
        attemptState: r.attempt_state ? (String(r.attempt_state) as AttemptState) : null,
        attemptUpdatedAtMs: r.attempt_updated_at ? new Date(r.attempt_updated_at).getTime() : 0,
      }))
      await c.query("COMMIT")
      return claimed
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {})
      throw e
    }
  })
}

/** The claim write for one item: place-bound attempts flip to
 *  'placing' (attempts+1) BEFORE anything fires; reconcile-bound
 *  attempts keep their state and only stamp claimed_at. */
async function stampClaim(item: WorkItem, action: "place" | "reconcile"): Promise<void> {
  const key = attemptKeyFor(item.row.id)
  await withPg(async (c) => {
    if (action === "place") {
      await c.query(
        `INSERT INTO public.dropship_pipe_attempts
           (attempt_key, supplier_order_id, tenant_id, order_id, supplier_id, state, attempts, claimed_at)
         VALUES ($1, $2, $3, $4, $5, 'placing', 1, now())
         ON CONFLICT (attempt_key) DO UPDATE
           SET state = 'placing',
               attempts = public.dropship_pipe_attempts.attempts + 1,
               claimed_at = now(), updated_at = now()`,
        [key, item.row.id, item.row.tenantId, item.row.orderId, item.row.supplierId],
      )
    } else {
      await c.query(`UPDATE public.dropship_pipe_attempts SET claimed_at = now() WHERE attempt_key = $1`, [key])
    }
  })
}

// ---------------------------------------------------------------------------
// Ledger writes
// ---------------------------------------------------------------------------

async function recordAttempt(row: SupplierOrderRowLike, event: AttemptEvent): Promise<void> {
  const key = attemptKeyFor(row.id)
  const written = await withPg(async (c) => {
    await c.query(
      `INSERT INTO public.dropship_pipe_attempts
         (attempt_key, supplier_order_id, tenant_id, order_id, supplier_id, state,
          mapped_payload, supplier_order_ref, last_error, attempts, claimed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, 1, now())
       ON CONFLICT (attempt_key) DO UPDATE
         SET state = EXCLUDED.state,
             mapped_payload = COALESCE(EXCLUDED.mapped_payload, public.dropship_pipe_attempts.mapped_payload),
             supplier_order_ref = COALESCE(EXCLUDED.supplier_order_ref, public.dropship_pipe_attempts.supplier_order_ref),
             last_error = EXCLUDED.last_error,
             updated_at = now()`,
      [
        key,
        row.id,
        row.tenantId,
        row.orderId,
        row.supplierId,
        event.to,
        event.payload ? JSON.stringify(event.payload) : null,
        event.supplierOrderRef ?? null,
        event.error ?? null,
      ],
    )
    return true
  })
  if (!written) {
    // The ledger is the safety record — a lost write is shouted, not
    // swallowed (record() itself never touches the supplier row).
    console.error(`[dropship-pipe] LEDGER WRITE FAILED for ${key} → ${event.to}`)
  }
}

// ---------------------------------------------------------------------------
// Outcome classification for taught-operation pushes
// ---------------------------------------------------------------------------

function classifyTaughtPushError(e: unknown): PlaceOutcome {
  if (e instanceof ApiAnythingNotTaughtError) return { kind: "not_sent", error: e.message }
  if (e instanceof ApiAnythingError) {
    // 'input'/'auth' mean the request never executed on the site.
    if (e.resultClass === "input" || e.resultClass === "auth") return { kind: "not_sent", error: e.message }
    return { kind: "unknown", error: e.message }
  }
  const message = e instanceof Error ? e.message : String(e)
  // The push's own pre-send refusals (validation, wrong status, …).
  if (/refusing|failed validation|belongs to|not found/i.test(message)) return { kind: "not_sent", error: message }
  return { kind: "unknown", error: message }
}

// ---------------------------------------------------------------------------
// Handlers (one set per pass; record resolves its row by id)
// ---------------------------------------------------------------------------

function makeHandlers(itemsById: Map<string, WorkItem>): PipeHandlers {
  return {
    async map(item) {
      const def = pipeSupplierDef(item.row.supplierId)
      if (!def) throw new Error(`supplier '${item.row.supplierId}' is not pipe-managed`)
      if (!item.shipTo) throw new Error("no parseable ship-to (preflight should have blocked this row)")
      const { payload } = await mapOrderForSupplier(def, item.row, item.shipTo)
      return payload
    },

    async place(item, payload) {
      const def = pipeSupplierDef(item.row.supplierId)!
      if (def.transport === "cj-api") return placeCjForPipe(item.row)
      if (!payload) return { kind: "not_sent", error: "no mapped payload for taught-operation placement" }
      try {
        const result =
          def.key === "petdropshipper"
            ? await pushPetdropshipperSupplierOrder(item.row.id, item.row.tenantId, PIPE_PLACED_BY, payload)
            : await pushPetkitSupplierOrder(item.row.id, item.row.tenantId, PIPE_PLACED_BY, payload)
        return { kind: "placed", supplierOrderRef: result.supplierOrderRef }
      } catch (e) {
        return classifyTaughtPushError(e)
      }
    },

    async reconcile(item) {
      const def = pipeSupplierDef(item.row.supplierId)!
      if (def.transport === "cj-api") return reconcileCjForPipe(item.row)
      // Taught suppliers: order-status resolves by our orderRef (the
      // reference the create flow records on the supplier order —
      // TEACHING.md contract). A found order also repairs the desk
      // row, so ledger and desk agree.
      let status
      try {
        status = await lookupTaughtOrderByOrderRef(def.apiAnythingSite!, item.row.orderId)
      } catch (e) {
        return { kind: "inconclusive", error: e instanceof Error ? e.message : String(e) }
      }
      if (!status.found || !status.supplierOrderRef) return { kind: "not_found" }
      await withPg(async (c) => {
        await c.query(
          `UPDATE public.commerce_supplier_orders
              SET status = 'ordered', supplier_order_ref = $2, placed_by = $3,
                  placed_at = COALESCE(placed_at, now()),
                  notes = COALESCE(notes, '') || $4,
                  updated_at = now()
            WHERE id = $1 AND tenant_id = $5 AND status = 'to_order'`,
          [
            item.row.id,
            status.supplierOrderRef!.slice(0, 120),
            `${PIPE_PLACED_BY} (reconciled)`,
            ` [dropship-pipe reconcile ${new Date().toISOString()}: order found at ${def.displayName} by our order reference after an unknown-outcome push]`,
            item.row.tenantId,
          ],
        )
      }).catch(() => {})
      return { kind: "found", supplierOrderRef: status.supplierOrderRef }
    },

    async record(event) {
      const item = itemsById.get(event.supplierOrderId)
      if (!item) throw new Error(`record for unknown supplier order ${event.supplierOrderId}`)
      await recordAttempt(item.row, event)
    },
  }
}

// ---------------------------------------------------------------------------
// Tracking pass — pipe-placed rows, the desk's sync functions.
// ---------------------------------------------------------------------------

async function runTrackingPass(): Promise<{ checked: number; synced: number }> {
  const rows = await pgQuery<Record<string, unknown>>(
    `SELECT so.id::text AS id, so.tenant_id::text AS tenant_id, so.order_id,
            so.supplier_id, so.status
       FROM public.commerce_supplier_orders so
       JOIN public.dropship_pipe_attempts a ON a.supplier_order_id = so.id
      WHERE so.status = 'ordered'
        AND so.tracking_number IS NULL
        AND a.state IN ('placed','reconciled')
        AND so.supplier_id = ANY($1::text[])
      ORDER BY so.placed_at ASC NULLS LAST
      LIMIT $2`,
    [PIPE_SUPPLIERS.map((d) => d.supplierId), TRACKING_LIMIT],
  )
  let synced = 0
  for (const r of rows) {
    const def = pipeSupplierDef(String(r.supplier_id))
    if (!def) continue
    const row: SupplierOrderRowLike = {
      id: String(r.id),
      tenantId: String(r.tenant_id),
      orderId: String(r.order_id),
      supplierId: def.supplierId,
      status: String(r.status),
      items: [],
    }
    try {
      const result =
        def.transport === "cj-api"
          ? await syncCjTrackingForPipe(row)
          : def.key === "petdropshipper"
            ? await syncPetdropshipperSupplierOrderTracking(row.id, row.tenantId)
            : await syncPetkitSupplierOrderTracking(row.id, row.tenantId)
      if (result.synced) synced += 1
    } catch (e) {
      console.error(`[dropship-pipe] tracking sync failed for ${row.id}:`, e instanceof Error ? e.message : e)
    }
  }
  return { checked: rows.length, synced }
}

// ---------------------------------------------------------------------------
// The pass
// ---------------------------------------------------------------------------

export interface DropshipPipeSummary extends PassSummary {
  available: boolean
  reason?: string
  claimed: number
  trackingChecked: number
  trackingSynced: number
  liveSwitches: Record<string, boolean>
}

const EMPTY: DropshipPipeSummary = {
  available: false,
  claimed: 0,
  considered: 0,
  placed: 0,
  dryRun: 0,
  blocked: 0,
  failed: 0,
  unknownOutcome: 0,
  reconciled: 0,
  reconcilePending: 0,
  skipped: 0,
  trackingChecked: 0,
  trackingSynced: 0,
  liveSwitches: {},
}

export async function runDropshipPipe(opts: { limit?: number } = {}): Promise<DropshipPipeSummary> {
  if (!(await probeDropshipPipeStore())) {
    return { ...EMPTY, reason: "dropship_pipe_store_not_installed" }
  }
  const live = await readLiveSwitches()
  const claimed = await claimWorkItems(opts.limit ?? DEFAULT_LIMIT)
  if (!claimed) return { ...EMPTY, available: true, reason: "database_unavailable" }

  const decideOpts = { ...DECIDE_OPTS, nowMs: Date.now() }
  const items: WorkItem[] = []
  const itemsById = new Map<string, WorkItem>()
  for (const c of claimed) {
    const attempt = c.attemptState ? { state: c.attemptState, updatedAtMs: c.attemptUpdatedAtMs } : null
    const item: WorkItem = {
      row: c.row,
      shipTo: null,
      attempt,
      live: live.get(c.row.supplierId) === true,
    }
    const action = decidePassAction(c.row, attempt, decideOpts)
    if (action.kind === "place" || action.kind === "reconcile") {
      await stampClaim(item, action.kind)
      // Ship-to loads for place-bound items only: preflight needs it,
      // reconcile never does.
      if (action.kind === "place") {
        item.shipTo = await loadShipToForRow(c.row).catch(() => null)
      }
    }
    items.push(item)
    itemsById.set(item.row.id, item)
  }

  const summary = await runPipePass(items, makeHandlers(itemsById), decideOpts)
  const tracking = await runTrackingPass()
  return {
    available: true,
    claimed: claimed.length,
    ...summary,
    trackingChecked: tracking.checked,
    trackingSynced: tracking.synced,
    liveSwitches: Object.fromEntries(PIPE_SUPPLIERS.map((d) => [d.key, live.get(d.supplierId) === true])),
  }
}
