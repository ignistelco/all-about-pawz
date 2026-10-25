// ---------------------------------------------------------------------------
// stripe-webhook/effects.ts — the send side of contract step 7's
// outbox effects. The worker's finalizers EMIT effect envelopes onto
// commerce_outbox_events (deduped at emission, store.ts); the platform
// event-drain delivers them here, and this consumer performs the
// actual sends:
//
//   stripe.order.receipt              → sendOrderReceipt (branded receipt)
//   stripe.membership.notifications   → sendMembershipActive (member
//                                       welcome) + sendSubscriptionAlert
//                                       (salon inbox), Bath Club signup
//
// SEND-ONCE: the drain is at-least-once, so before sending we check
// the consumption ledger (commerce_event_consumptions) for an existing
// 'consumed' row for (this envelope, this consumer) and skip if one
// exists — the drain records our outcome after handle() returns, so a
// redelivery that follows a successful send sees the row and no-ops.
// (Residual: a crash between the send and the consumption write can
// still re-send once — the standard at-least-once email bound, and
// strictly better than the previous inline send-per-delivery.)
// ---------------------------------------------------------------------------

import type { EventConsumer } from "@/lib/events/consumers"
import type { EventEnvelope, PgExecutor } from "@/lib/events/envelope"
import { EFFECT_EVENT_TYPES } from "./core"

export const STRIPE_EFFECTS_CONSUMER_NAME = "stripe-webhook.effects"

async function alreadyConsumed(client: PgExecutor, envelope: EventEnvelope): Promise<boolean> {
  const { rows } = await client.query(
    `SELECT id FROM public.commerce_event_consumptions
      WHERE event_id = $1 AND consumer = $2 AND status = 'consumed'
      LIMIT 1`,
    [envelope.id, STRIPE_EFFECTS_CONSUMER_NAME],
  )
  return rows.length > 0
}

export const stripeWebhookEffectsConsumer: EventConsumer = {
  name: STRIPE_EFFECTS_CONSUMER_NAME,
  subscribesTo: [EFFECT_EVENT_TYPES.orderReceipt, EFFECT_EVENT_TYPES.membershipNotifications],
  async handle(client, envelope) {
    if (await alreadyConsumed(client, envelope)) {
      console.log(`[stripe-webhook/effects] already sent — skipping redelivery: ${envelope.type} ${envelope.id}`)
      return
    }
    const data = (envelope.data || {}) as Record<string, any>

    if (envelope.type === EFFECT_EVENT_TYPES.orderReceipt) {
      const receipt = data.receipt
      if (!receipt?.email) throw new Error("order receipt effect carries no recipient")
      const { sendOrderReceipt } = await import("@/lib/email")
      await sendOrderReceipt(receipt)
      return
    }

    if (envelope.type === EFFECT_EVENT_TYPES.membershipNotifications) {
      const { sendMembershipActive, sendSubscriptionAlert } = await import("@/lib/email")
      if (data.welcome) await sendMembershipActive(data.welcome)
      if (data.alert) await sendSubscriptionAlert(data.alert)
      return
    }

    throw new Error(`stripe-webhook.effects: unhandled effect type ${envelope.type}`)
  },
}
