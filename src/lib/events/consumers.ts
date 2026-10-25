// ---------------------------------------------------------------------------
// In-process consumers — the subscriber side of the rail. A consumer is
// a module's handler for the events the §1.2 registry assigns it. The
// drain invokes consumers AFTER the Realtime broadcast and records every
// outcome in commerce_event_consumptions: one row per (event, consumer),
// upserted — so an at-least-once redelivery, or a replay, updates the
// same row instead of duplicating it. Idempotency on the envelope id is
// the consumer contract; the UNIQUE(event_id, consumer) row is its proof.
//
// Consumers receive the drain's pg executor: a consumer that writes must
// write through it, and must be safe to run twice for the same event.
// ---------------------------------------------------------------------------

import type { EventEnvelope, PgExecutor } from "./envelope";
import { PRODUCED_EVENT_TYPES } from "./registry";
import { stripeWebhookEffectsConsumer } from "../stripe-webhook/effects";
import { trackingEffectsConsumer } from "../fulfillment/tracking-effects";

export interface EventConsumer {
  /** Stable subscriber name — part of the consumption row's identity. */
  name: string;
  /** Registry event types this consumer handles, or "*" for all. */
  subscribesTo: string[] | "*";
  handle(client: PgExecutor, envelope: EventEnvelope): Promise<void>;
}

/**
 * The audit/metrics subscriber (M7's seat on every produced event — the
 * registry names M7 as a subscriber of all five). Its work is the audit
 * gate: an envelope that arrives malformed (missing id, tenant, subject,
 * or its registry identity) FAILS consumption, which routes the event
 * into the §9.4 retry profile instead of letting a broken event pass as
 * delivered. The consumption row the drain writes from this handler's
 * outcome — with the envelope summary in `detail` — is the metrics
 * record: countable per type, per tenant, per day.
 */
export const auditMetricsConsumer: EventConsumer = {
  name: "m7.audit-metrics",
  subscribesTo: PRODUCED_EVENT_TYPES,
  async handle(_client, envelope) {
    const problems: string[] = [];
    if (!envelope.id) problems.push("missing envelope id");
    if (!envelope.type) problems.push("missing event type");
    if (!envelope.tenant_id) problems.push("missing tenant_id");
    if (!envelope.subject_type || !envelope.subject_id) problems.push("missing subject");
    if (!envelope.produced_by) problems.push("missing produced_by");
    if (problems.length > 0) {
      throw new Error(`malformed envelope for ${envelope.type || "<unknown>"}: ${problems.join(", ")}`);
    }
  },
};

/** The consumer set the drain runs in production. The stripe-webhook
 *  effects consumer (contract step 7) sends the webhook worker's
 *  receipt / membership-notification effects — its types are not §1.2
 *  registry events; they are worker-internal effect envelopes emitted
 *  onto this same outbox, deduped at emission and send-once guarded
 *  in the consumer. */
/** The tracking effects consumer (contract step 10) sends the
 *  shipped / out-for-delivery / delivered / exception customer
 *  emails the tracking ingest emits — same internal-effect pattern
 *  as the stripe-webhook consumer: deduped at emission, send-once
 *  guarded in the consumer. */
export const EVENT_CONSUMERS: EventConsumer[] = [
  auditMetricsConsumer,
  stripeWebhookEffectsConsumer,
  trackingEffectsConsumer,
];

export function consumersFor(type: string, consumers: EventConsumer[]): EventConsumer[] {
  return consumers.filter((c) => c.subscribesTo === "*" || c.subscribesTo.includes(type));
}

/** Record one delivery outcome. Upsert on (event_id, consumer): a
 *  redelivery increments attempts on the SAME row; a success after
 *  failures flips it to consumed with the history preserved in attempts. */
export async function recordConsumption(
  client: PgExecutor,
  envelope: EventEnvelope,
  consumer: string,
  outcome: "consumed" | "failed",
  error?: string,
): Promise<void> {
  await client.query(
    `INSERT INTO public.commerce_event_consumptions
       (tenant_id, event_id, consumer, status, attempts, last_error, detail, consumed_at)
     VALUES ($1, $2, $3, $4, 1, $5, $6::jsonb, CASE WHEN $4 = 'consumed' THEN now() ELSE NULL END)
     ON CONFLICT (event_id, consumer) DO UPDATE SET
       status = EXCLUDED.status,
       attempts = public.commerce_event_consumptions.attempts + 1,
       last_error = EXCLUDED.last_error,
       detail = EXCLUDED.detail,
       consumed_at = CASE WHEN EXCLUDED.status = 'consumed' THEN now()
                            ELSE public.commerce_event_consumptions.consumed_at END,
       updated_at = now()`,
    [
      envelope.tenant_id,
      envelope.id,
      consumer,
      outcome,
      error ?? null,
      JSON.stringify({
        type: envelope.type,
        produced_by: envelope.produced_by,
        subject_type: envelope.subject_type,
        subject_id: envelope.subject_id,
        correlation_id: envelope.correlation_id,
      }),
    ],
  );
}
