// ---------------------------------------------------------------------------
// stripe-webhook/store.ts — the durable inbox + effect outbox persistence
// for contract step 7. All statements run on a caller-supplied pg executor
// (the withPg client in the worker / cron, a dedicated client at intake),
// so the caller owns connection lifecycle; the pure decisions live in
// core.ts and the SQL here mirrors them.
//
// INBOX (public.stripe_webhook_events, migration record 20261194):
//   persist = INSERT … ON CONFLICT (provider_event_id) DO NOTHING —
//   atomic dedup: a duplicate delivery returns inserted=false and acks
//   without ever reaching the worker. Claim = one atomic UPDATE …
//   FOR UPDATE SKIP LOCKED (the drain's proven shape), with a lease:
//   a claim whose lease expires is reclaimed (crash recovery) or
//   dead-lettered when its attempts are spent.
//
// EFFECTS ride the EXISTING platform outbox (commerce_outbox_events +
// the every-minute event-drain) — no second outbox is invented. Emission
// dedupes on the envelope data.dedupe_key: an existence check first,
// and once migration 20261194's partial unique index is applied, a
// 23505 on insert is the race-proof form of the same answer.
// ---------------------------------------------------------------------------

import { buildEnvelope, aggregateIdFor, type PgExecutor } from "@/lib/events/envelope"
import {
  WEBHOOK_CLAIM_LEASE_MS,
  WEBHOOK_MAX_ATTEMPTS,
  failureSettleFor,
} from "./core"

export interface StoredWebhookEvent {
  id: string
  providerEventId: string
  eventType: string
  attempts: number
  progress: Record<string, unknown>
  payload: Record<string, unknown>
}

/** Is the inbox installed? (Pre-apply, intake degrades to the sync path.) */
export async function probeWebhookStore(client: PgExecutor): Promise<boolean> {
  const { rows } = await client.query(
    `SELECT to_regclass('public.stripe_webhook_events') AS reg`,
  )
  return !!rows?.[0]?.reg
}

/**
 * Persist one verified event at intake. Atomic on the provider event
 * id: concurrent duplicate deliveries resolve to exactly one row.
 * Throws on any DB failure — the caller must NOT ack success then
 * (Stripe's retry is the recovery path).
 */
export async function persistWebhookEvent(
  client: PgExecutor,
  event: { id?: unknown; type?: unknown; api_version?: unknown; livemode?: unknown },
  rawPayload: unknown,
): Promise<{ inserted: boolean }> {
  const providerEventId = typeof event?.id === "string" ? event.id : null
  if (!providerEventId) throw new Error("webhook event carries no id — cannot persist for dedup")
  const { rows } = await client.query(
    `INSERT INTO public.stripe_webhook_events
       (provider, provider_event_id, event_type, api_version, livemode, payload)
     VALUES ('stripe', $1, $2, $3, $4, $5::jsonb)
     ON CONFLICT (provider_event_id) DO NOTHING
     RETURNING id`,
    [
      providerEventId,
      typeof event?.type === "string" ? event.type : "unknown",
      typeof event?.api_version === "string" ? event.api_version : null,
      typeof event?.livemode === "boolean" ? event.livemode : null,
      JSON.stringify(rawPayload ?? event),
    ],
  )
  return { inserted: rows.length > 0 }
}

/**
 * Claim a batch for processing: reclaim expired leases first (a worker
 * that died mid-finalize leaves its events 'processing' — they re-enter
 * as failed attempts, or dead-letter when their attempts are spent),
 * then claim due rows SKIP LOCKED, incrementing attempts at claim.
 */
export async function claimWebhookEvents(
  client: PgExecutor,
  opts: { workerId: string; limit?: number; leaseMs?: number; maxAttempts?: number },
): Promise<{ reclaimed: number; deadLettered: number; claimed: StoredWebhookEvent[] }> {
  const leaseMs = opts.leaseMs ?? WEBHOOK_CLAIM_LEASE_MS
  const maxAttempts = opts.maxAttempts ?? WEBHOOK_MAX_ATTEMPTS
  const limit = opts.limit ?? 10
  const leaseCutoff = new Date(Date.now() - leaseMs).toISOString()

  const dead = await client.query(
    `UPDATE public.stripe_webhook_events
       SET status = 'dead', claimed_at = NULL,
           last_error = COALESCE(last_error, 'claim lease expired with attempts exhausted')
     WHERE status = 'processing' AND claimed_at < $1 AND attempts >= $2
     RETURNING id`,
    [leaseCutoff, maxAttempts],
  )
  const reclaimed = await client.query(
    `UPDATE public.stripe_webhook_events
       SET status = 'failed', available_at = now(), claimed_at = NULL,
           last_error = COALESCE(last_error, 'claim lease expired — reclaimed')
     WHERE status = 'processing' AND claimed_at < $1 AND attempts < $2
     RETURNING id`,
    [leaseCutoff, maxAttempts],
  )
  const claimed = await client.query(
    `UPDATE public.stripe_webhook_events
       SET status = 'processing', claimed_at = now(), claimed_by = $2,
           attempts = attempts + 1
     WHERE id IN (
       SELECT id FROM public.stripe_webhook_events
        WHERE status IN ('pending', 'failed') AND available_at <= now()
        ORDER BY received_at
        LIMIT $1
        FOR UPDATE SKIP LOCKED
     )
     RETURNING id, provider_event_id, event_type, payload, attempts, progress`,
    [limit, opts.workerId],
  )
  return {
    reclaimed: reclaimed.rows.length,
    deadLettered: dead.rows.length,
    claimed: (claimed.rows as any[]).map((r) => ({
      id: String(r.id),
      providerEventId: String(r.provider_event_id),
      eventType: String(r.event_type),
      attempts: Number(r.attempts || 0),
      progress: (r.progress as Record<string, unknown>) || {},
      payload: r.payload as Record<string, unknown>,
    })),
  }
}

/** Record finalization progress on the event row (e.g. the paid-flip
 *  marker) so a crash between the flip and the effect emits re-drives
 *  with repairEffects and re-emits the (deduped) effects instead of
 *  losing them. Shallow-merges into the progress jsonb. */
export async function stampWebhookProgress(
  client: PgExecutor,
  id: string,
  patch: Record<string, unknown>,
): Promise<void> {
  await client.query(
    `UPDATE public.stripe_webhook_events
       SET progress = COALESCE(progress, '{}'::jsonb) || $2::jsonb
     WHERE id = $1`,
    [id, JSON.stringify(patch)],
  )
}

export async function settleWebhookProcessed(client: PgExecutor, id: string): Promise<void> {
  await client.query(
    `UPDATE public.stripe_webhook_events
       SET status = 'processed', processed_at = now(), claimed_at = NULL, last_error = NULL
     WHERE id = $1`,
    [id],
  )
}

export async function settleWebhookFailed(
  client: PgExecutor,
  id: string,
  attempts: number,
  error: string,
): Promise<"failed" | "dead"> {
  const settle = failureSettleFor(attempts, Date.now())
  await client.query(
    `UPDATE public.stripe_webhook_events
       SET status = $2, claimed_at = NULL, last_error = $3,
           available_at = COALESCE($4, available_at)
     WHERE id = $1`,
    [id, settle.status, String(error).slice(0, 2000), settle.availableAtMs ? new Date(settle.availableAtMs).toISOString() : null],
  )
  return settle.status
}

// ---------------------------------------------------------------------------
// Effects — emit onto the platform outbox, deduped by key.
// ---------------------------------------------------------------------------
export async function emitWebhookEffect(
  client: PgExecutor,
  input: {
    type: string
    tenantId: string
    aggregateType: string
    subjectId: string
    dedupeKey: string
    data: Record<string, unknown>
  },
): Promise<{ emitted: boolean }> {
  const existing = await client.query(
    `SELECT id FROM public.commerce_outbox_events
      WHERE event_type = $1 AND payload->'data'->>'dedupe_key' = $2
      LIMIT 1`,
    [input.type, input.dedupeKey],
  )
  if (existing.rows.length > 0) return { emitted: false }

  const envelope = buildEnvelope({
    type: input.type,
    producedBy: "stripe-webhook-worker",
    tenantId: input.tenantId,
    subjectType: input.aggregateType,
    subjectId: input.subjectId,
    actorRole: "system",
    data: { ...input.data, dedupe_key: input.dedupeKey },
  })
  try {
    await client.query(
      `INSERT INTO public.commerce_outbox_events
         (id, tenant_id, aggregate_type, aggregate_id, event_type, payload)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        envelope.id,
        envelope.tenant_id,
        envelope.subject_type,
        aggregateIdFor(envelope.subject_type, envelope.subject_id),
        envelope.type,
        JSON.stringify(envelope),
      ],
    )
    return { emitted: true }
  } catch (e: any) {
    // The migration's partial unique index on dedupe_key turns a lost
    // race into 23505 — that IS "already emitted", not a failure.
    if (e?.code === "23505") return { emitted: false }
    throw e
  }
}
