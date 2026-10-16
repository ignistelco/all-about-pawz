// ---------------------------------------------------------------------------
// The outbox drain — the publisher half of the §1.3 transport. Run by
// /api/cron/event-drain (every minute) and callable directly (the proof
// harness drives it). Each pass:
//   1. RECLAIMS events stuck in 'publishing' past their lease (a drain
//      that died mid-delivery) — they re-enter the retry profile as a
//      failed attempt, never as a silent loss.
//   2. CLAIMS a batch of due events (pending / failed with
//      available_at reached) in one atomic UPDATE … FOR UPDATE SKIP
//      LOCKED, stamping a 5-minute lease into available_at.
//   3. DELIVERS each event: Realtime broadcast on every channel the
//      channel map assigns it, then each registered in-process consumer.
//      Every consumer outcome is recorded (consumers.ts).
//   4. SETTLES: full success → 'published' + processed_at. Any failure
//      → the §9.4 profile: attempts + 1, status 'failed', available_at
//      pushed by the backoff step (1s, 10s, 1min, 10min, 1hr). The first
//      attempt plus 5 retries = 6 tries; the 6th failure dead-letters
//      the event (status 'dead_letter', the terminal state the outbox
//      CHECK already names) and fires the alert hook.
//
// One event's failure never blocks the batch, and no statement here runs
// inside a caller transaction — the claim is a single atomic UPDATE, so
// concurrent drains divide work by SKIP LOCKED instead of colliding.
// ---------------------------------------------------------------------------

import { envelopeFromRow, type EventEnvelope, type PgExecutor } from "./envelope";
import { channelsForEvent } from "./channels";
import { realtimeBroadcast, type BroadcastFn } from "./broadcast";
import { consumersFor, recordConsumption, EVENT_CONSUMERS, type EventConsumer } from "./consumers";

/** §9.4 event-delivery backoff steps, in milliseconds. */
export const BACKOFF_MS = [1_000, 10_000, 60_000, 600_000, 3_600_000] as const;
/** Initial attempt + 5 retries (§1.3: dead-letter after 5 retries). */
export const MAX_DELIVERY_ATTEMPTS = 6;
const LEASE_MS = 5 * 60_000;

export type AlertFn = (envelope: EventEnvelope, error: string) => Promise<void> | void;

/** Default alert hook: the dead-letter is loud in the platform log.
 *  Deployments wire a real sink by passing `alert` to drainOutbox; the
 *  DLQ operator surface itself is framework §10 G7 — not yet designed
 *  by the owner, so no surface is invented here. */
export const logAlert: AlertFn = (envelope, error) => {
  console.error(
    `[events][dead-letter] ${envelope.type} id=${envelope.id} tenant=${envelope.tenant_id} subject=${envelope.subject_type}:${envelope.subject_id} — ${error}`,
  );
};

export interface DrainDeps {
  broadcast?: BroadcastFn;
  consumers?: EventConsumer[];
  alert?: AlertFn;
  limit?: number;
}

export interface DrainSummary {
  reclaimed: number;
  claimed: number;
  published: number;
  retried: number;
  deadLettered: number;
}

interface OutboxRow {
  id: string;
  tenant_id: string;
  event_type: string;
  payload: Record<string, unknown>;
  attempts: number;
}

async function settleFailure(
  client: PgExecutor,
  row: OutboxRow,
  envelope: EventEnvelope,
  error: string,
  alert: AlertFn,
): Promise<"retried" | "deadLettered"> {
  const attempts = row.attempts + 1;
  if (attempts >= MAX_DELIVERY_ATTEMPTS) {
    await client.query(
      `UPDATE public.commerce_outbox_events
         SET status = 'dead_letter', attempts = $2, last_error = $3
       WHERE id = $1`,
      [row.id, attempts, error],
    );
    await alert(envelope, error);
    return "deadLettered";
  }
  const backoff = BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)];
  await client.query(
    `UPDATE public.commerce_outbox_events
       SET status = 'failed', attempts = $2, last_error = $3, available_at = $4
     WHERE id = $1`,
    [row.id, attempts, error, new Date(Date.now() + backoff).toISOString()],
  );
  return "retried";
}

export async function drainOutbox(client: PgExecutor, deps: DrainDeps = {}): Promise<DrainSummary> {
  const broadcast = deps.broadcast ?? realtimeBroadcast;
  const consumers = deps.consumers ?? EVENT_CONSUMERS;
  const alert = deps.alert ?? logAlert;
  const limit = deps.limit ?? 25;
  const summary: DrainSummary = { reclaimed: 0, claimed: 0, published: 0, retried: 0, deadLettered: 0 };

  // 1. Reclaim expired publishing leases.
  const reclaimed = await client.query(
    `UPDATE public.commerce_outbox_events
       SET status = 'failed', available_at = now(),
           last_error = COALESCE(last_error, 'publishing lease expired — reclaimed')
     WHERE status = 'publishing' AND available_at < now()
     RETURNING id`,
  );
  summary.reclaimed = reclaimed.rows.length;

  // 2. Claim a due batch atomically.
  const claimed = await client.query(
    `UPDATE public.commerce_outbox_events
       SET status = 'publishing', available_at = $2
     WHERE id IN (
       SELECT id FROM public.commerce_outbox_events
        WHERE status IN ('pending', 'failed') AND available_at <= now()
        ORDER BY created_at
        LIMIT $1
        FOR UPDATE SKIP LOCKED
     )
     RETURNING id, tenant_id, event_type, payload, attempts`,
    [limit, new Date(Date.now() + LEASE_MS).toISOString()],
  );
  const rows = claimed.rows as OutboxRow[];
  summary.claimed = rows.length;

  // 3 + 4. Deliver and settle, one event at a time.
  for (const row of rows) {
    const envelope = envelopeFromRow(row);
    let failure: string | null = null;

    try {
      for (const channel of channelsForEvent(envelope.type, envelope.tenant_id)) {
        await broadcast(channel, envelope);
      }
    } catch (e) {
      failure = e instanceof Error ? e.message : String(e);
    }

    if (!failure) {
      for (const consumer of consumersFor(envelope.type, consumers)) {
        try {
          await consumer.handle(client, envelope);
          await recordConsumption(client, envelope, consumer.name, "consumed");
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          await recordConsumption(client, envelope, consumer.name, "failed", message).catch(() => {});
          failure = `consumer ${consumer.name}: ${message}`;
          break;
        }
      }
    }

    if (failure) {
      const outcome = await settleFailure(client, row, envelope, failure, alert);
      summary[outcome] += 1;
    } else {
      await client.query(
        `UPDATE public.commerce_outbox_events
           SET status = 'published', processed_at = now(), last_error = NULL
         WHERE id = $1`,
        [row.id],
      );
      summary.published += 1;
    }
  }

  return summary;
}
