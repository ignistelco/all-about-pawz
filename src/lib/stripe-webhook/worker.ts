// ---------------------------------------------------------------------------
// stripe-webhook/worker.ts — the background finalization worker of
// contract step 7. Claims persisted Stripe events from the durable
// inbox (store.ts) and runs them through the SAME finalizers the
// legacy synchronous webhook ran (handlers.ts dispatchStripeEvent),
// then settles each event: processed, or failed with the §9.4 backoff
// (dead-lettered when attempts are spent).
//
// Triggers (existing platform patterns only — no new runtime):
//   • the intake route kicks a pass via deferWork after persisting
//     (near-immediate finalization in the common case);
//   • GET /api/cron/stripe-webhook-worker runs a pass every minute
//     (retries, crash recovery, and anything the kick missed).
// Overlapping passes are safe: claims are SKIP LOCKED with a lease,
// and every business effect is idempotency-guarded (core.ts).
//
// OUT-OF-ORDER: Stripe guarantees no ordering. Finalization does not
// assume any: order state is read fresh at claim time (the guarded
// paid-flip and the persisted-mapping resolution read the CURRENT
// order row), so a payment_intent.succeeded processed before its
// checkout.session.completed — or vice versa — converges to the same
// finalized order with each effect applied once.
//
// After the batch, the worker also runs one outbox drain pass so the
// effects this batch emitted (receipts, notifications) deliver in the
// same invocation in the common case; the every-minute event-drain
// cron remains the delivery backstop.
// ---------------------------------------------------------------------------

import { randomUUID } from "crypto"
import { withPg } from "@/lib/crm/enterprise"
import { drainOutbox } from "@/lib/events/drain"
import type { PgExecutor } from "@/lib/events/envelope"
import {
  claimWebhookEvents,
  probeWebhookStore,
  settleWebhookFailed,
  settleWebhookProcessed,
  stampWebhookProgress,
} from "./store"
import { dispatchStripeEvent, getSupabase, type StripeDispatchContext } from "./handlers"

export interface WebhookWorkerSummary {
  /** False when the inbox table is not installed (pre-cutover). */
  available: boolean
  reclaimed: number
  deadLettered: number
  claimed: number
  processed: number
  failed: number
}

const EMPTY: WebhookWorkerSummary = {
  available: false,
  reclaimed: 0,
  deadLettered: 0,
  claimed: 0,
  processed: 0,
  failed: 0,
}

export async function processStripeWebhookQueue(
  opts: { limit?: number; workerId?: string } = {},
): Promise<WebhookWorkerSummary> {
  const workerId = opts.workerId || `worker-${randomUUID().slice(0, 8)}`
  // Checked BEFORE claiming: a worker that cannot finalize must never
  // take claims it would strand under a lease.
  const supabase = getSupabase()
  if (!supabase) throw new Error("Supabase not configured — webhook worker cannot finalize")
  const summary = await withPg(async (client) => {
    const pg = client as unknown as PgExecutor
    if (!(await probeWebhookStore(pg))) return { ...EMPTY }

    const claim = await claimWebhookEvents(pg, { workerId, limit: opts.limit ?? 10 })
    const out: WebhookWorkerSummary = {
      available: true,
      reclaimed: claim.reclaimed,
      deadLettered: claim.deadLettered,
      claimed: claim.claimed.length,
      processed: 0,
      failed: 0,
    }

    for (const row of claim.claimed) {
      const event = row.payload as any
      const ctx: StripeDispatchContext = {
        mode: "worker",
        eventRowId: row.id,
        // A prior attempt of THIS event claimed the paid-flip (its
        // progress marker survived) but died before finishing: this
        // re-drive may re-emit the paid effects (deduped downstream).
        repairEffects: !!(row.progress as any)?.paid_flip,
        markStage: async (stage, data) => {
          await stampWebhookProgress(pg, row.id, {
            [stage]: { ...data, at: new Date().toISOString() },
          })
        },
        onValidation: async (orderId, validation) => {
          if (validation.block || validation.warnings.length > 0) {
            await stampWebhookProgress(pg, row.id, {
              validation: {
                order_id: orderId,
                block: validation.block,
                warnings: validation.warnings,
                at: new Date().toISOString(),
              },
            })
          }
        },
      }
      try {
        await dispatchStripeEvent(supabase, event, ctx)
        await settleWebhookProcessed(pg, row.id)
        out.processed += 1
      } catch (e: any) {
        console.error(
          `[stripe-webhook/worker] finalize failed event=${row.providerEventId} type=${row.eventType} attempt=${row.attempts}:`,
          e?.message,
        )
        const settled = await settleWebhookFailed(pg, row.id, row.attempts, e?.message || String(e))
        if (settled === "dead") out.deadLettered += 1
        else out.failed += 1
      }
    }

    // Deliver the effects this batch emitted (receipts, membership
    // notifications) in the same pass when possible. Failure-isolated:
    // the event-drain cron is the backstop either way.
    if (out.processed > 0) {
      try {
        await drainOutbox(pg)
      } catch (e: any) {
        console.error("[stripe-webhook/worker] opportunistic outbox drain failed:", e?.message)
      }
    }

    return out
  })
  // withPg returns null when the database is unreachable — report the
  // queue as unavailable rather than fabricating an empty pass.
  return summary ?? { ...EMPTY }
}
