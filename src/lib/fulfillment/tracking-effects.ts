// ---------------------------------------------------------------------------
// fulfillment/tracking-effects.ts — the send side of contract step
// 10's tracking notifications. The ingest writer (tracking.ts) EMITS
// one deduped effect per (package, transition kind) onto
// commerce_outbox_events; the platform event-drain delivers them
// here, and this consumer sends the customer email:
//
//   kind shipped          → "Your package has shipped"
//   kind out_for_delivery → "Out for delivery today"
//   kind delivered        → "Delivered"
//   kind exception        → "There's a delivery issue"
//
// SEND-ONCE: the drain is at-least-once, so before sending we check
// the consumption ledger for an existing 'consumed' row for (this
// envelope, this consumer) and skip if one exists — the same guard
// step 7's effects consumer uses. Emission-side dedupe (one effect
// per package + kind, ever) is the first control; this is the
// second. An effect with no recipient email is consumed WITHOUT a
// send (the order carries no address to write to — failing it would
// retry a permanently undeliverable event into the dead-letter).
// ---------------------------------------------------------------------------

import type { EventConsumer } from "@/lib/events/consumers"
import type { EventEnvelope, PgExecutor } from "@/lib/events/envelope"
import { TRACKING_EFFECT_EVENT_TYPE, type TrackingNotifyKind } from "./tracking-core"

export const TRACKING_EFFECTS_CONSUMER_NAME = "tracking.effects"

async function alreadyConsumed(client: PgExecutor, envelope: EventEnvelope): Promise<boolean> {
  const { rows } = await client.query(
    `SELECT id FROM public.commerce_event_consumptions
      WHERE event_id = $1 AND consumer = $2 AND status = 'consumed'
      LIMIT 1`,
    [envelope.id, TRACKING_EFFECTS_CONSUMER_NAME],
  )
  return rows.length > 0
}

const COPY: Record<TrackingNotifyKind, { subject: (orderNumber: string) => string; headline: string; body: string }> = {
  shipped: {
    subject: (n) => `Your package has shipped — order ${n}`,
    headline: "Your package is on its way",
    body: "The carrier has your package and it's moving. You can follow it with the tracking link below.",
  },
  out_for_delivery: {
    subject: (n) => `Out for delivery today — order ${n}`,
    headline: "Your package is out for delivery",
    body: "Your package is on the vehicle for delivery today.",
  },
  delivered: {
    subject: (n) => `Delivered — order ${n}`,
    headline: "Your package has been delivered",
    body: "Your package has been delivered. We hope your pet loves it.",
  },
  exception: {
    subject: (n) => `There's a delivery issue — order ${n}`,
    headline: "There's an issue with your delivery",
    body: "The carrier reported a problem delivering your package. The latest carrier status is below — if it doesn't resolve shortly, reply to this email and we'll help.",
  },
}

function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

export const trackingEffectsConsumer: EventConsumer = {
  name: TRACKING_EFFECTS_CONSUMER_NAME,
  subscribesTo: [TRACKING_EFFECT_EVENT_TYPE],
  async handle(client, envelope) {
    if (await alreadyConsumed(client, envelope)) {
      console.log(`[tracking/effects] already sent — skipping redelivery: ${envelope.id}`)
      return
    }
    const data = (envelope.data || {}) as Record<string, any>
    const kind = data.kind as TrackingNotifyKind
    const copy = COPY[kind]
    if (!copy) throw new Error(`tracking.effects: unknown transition kind ${String(kind)}`)
    const email = typeof data.email === "string" && data.email ? data.email : null
    if (!email) {
      console.log(`[tracking/effects] no recipient on order ${String(data.order_id)} — consuming without send`)
      return
    }
    const orderNumber = String(data.order_number || "")
    const multi = Number(data.package_total) > 1
    const packageLine = multi
      ? `Package ${Number(data.package_index) || 1} of ${Number(data.package_total)}`
      : "Your package"
    const trackingLine = data.tracking_number
      ? `${esc(data.carrier || "Carrier")} tracking ${esc(data.tracking_number)}`
      : ""
    const trackingLink = data.tracking_url
      ? `<p style="margin:16px 0"><a href="${esc(data.tracking_url)}" style="color:#126e68;font-weight:600">Track your package</a></p>`
      : ""
    const detail = data.detail ? `<p style="color:#555">Carrier update: ${esc(data.detail)}</p>` : ""
    const html = `<div style="font-family:Arial,sans-serif;color:#17191c;max-width:560px">
  <h2 style="margin:0 0 8px">${esc(copy.headline)}</h2>
  <p>${esc(packageLine)} from order ${esc(orderNumber)}.</p>
  <p>${esc(copy.body)}</p>
  ${trackingLine ? `<p>${trackingLine}</p>` : ""}
  ${detail}
  ${trackingLink}
  <p style="color:#777;font-size:12px">All About Pawz</p>
</div>`
    const { sendEmail } = await import("@/lib/email")
    const out = await sendEmail({
      to: email,
      template: "tracking_update",
      subject: copy.subject(orderNumber),
      html,
      relatedOrderId: typeof data.order_id === "string" ? data.order_id : undefined,
      tenantId: envelope.tenant_id,
    })
    if (!out.ok) throw new Error(`tracking email send failed: ${out.error || "unknown"}`)
  },
}
