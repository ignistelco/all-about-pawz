import "server-only"

// ---------------------------------------------------------------------------
// paypal-webhook/store.ts — the durable PayPal webhook inbox
// (migration record 20261198), mirroring the Stripe step-7 intake
// discipline for the business's own PayPal account:
//
//   persist = INSERT … ON CONFLICT (provider_event_id) DO NOTHING —
//   a duplicate PayPal delivery acks as a duplicate and never
//   re-enters processing; a persistence failure answers NO success
//   ack (the route 500s and PayPal's retry is the recovery path).
//
// Processing itself is idempotent end-to-end (the reconcile it
// drives re-reads the PayPal order and finalizes through the
// guarded paid flip), so the inbox's job is evidence + dedup, and
// an event whose processing failed stays on the row as 'failed'
// with its error — the buyer's status/return reads reconcile the
// order independently, so no paid order can strand on a webhook.
// ---------------------------------------------------------------------------

import { pgQuery, pgQueryStrict } from "@/lib/pg"

/** Is the inbox installed? (Pre-apply, intake degrades to the
 *  inline path — the same auto-mode posture as the Stripe intake.) */
export async function probePaypalWebhookStore(): Promise<boolean> {
  const rows = await pgQuery<{ reg: string | null }>(
    `SELECT to_regclass('public.paypal_webhook_events') AS reg`,
  ).catch(() => [])
  return !!rows[0]?.reg
}

/** Persist one verified event at intake. Throws on any DB failure —
 *  the caller must NOT ack success then. */
export async function persistPaypalWebhookEvent(
  event: { id?: unknown; event_type?: unknown },
  rawPayload: unknown,
): Promise<{ inserted: boolean }> {
  const providerEventId = typeof event?.id === "string" ? event.id : null
  if (!providerEventId) throw new Error("webhook event carries no id — cannot persist for dedup")
  const rows = await pgQuery<{ id: string }>(
    `INSERT INTO public.paypal_webhook_events
       (provider, provider_event_id, event_type, payload)
     VALUES ('paypal', $1, $2, $3::jsonb)
     ON CONFLICT (provider_event_id) DO NOTHING
     RETURNING id`,
    [
      providerEventId,
      typeof event?.event_type === "string" ? event.event_type : "unknown",
      JSON.stringify(rawPayload ?? event),
    ],
  )
  return { inserted: rows.length > 0 }
}

export async function settlePaypalWebhookEvent(
  providerEventId: string,
  outcome: { ok: boolean; note: string },
): Promise<void> {
  if (outcome.ok) {
    await pgQuery(
      `UPDATE public.paypal_webhook_events
          SET status = 'processed', processed_at = now(), last_error = NULL
        WHERE provider_event_id = $1`,
      [providerEventId],
    ).catch(() => [])
  } else {
    await pgQueryStrict(
      `UPDATE public.paypal_webhook_events
          SET status = 'failed', attempts = attempts + 1, last_error = $2
        WHERE provider_event_id = $1`,
      [providerEventId, outcome.note.slice(0, 500)],
    ).catch(() => [])
  }
}
