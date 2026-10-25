import { NextRequest, NextResponse, after } from "next/server"
import { paypalAccessToken, resolvePaypalConfig } from "@/lib/paypal"
import { processPaypalWebhookEvent } from "@/lib/shop/checkout-paypal"
import {
  persistPaypalWebhookEvent,
  probePaypalWebhookStore,
  settlePaypalWebhookEvent,
} from "@/lib/paypal-webhook/store"

export const dynamic = "force-dynamic"

// POST /api/paypal/webhook — PayPal webhook receiver for the
// business's own PayPal app (Webhook URL in the creds file:
// https://www.aapawz.com/api/paypal/webhook).
// Events to subscribe: PAYMENT.CAPTURE.COMPLETED, PAYMENT.CAPTURE.DENIED,
// PAYMENT.CAPTURE.REFUNDED, CHECKOUT.ORDER.APPROVED.
//
// INTAKE DISCIPLINE (the step-7 pattern): verify the signature →
// persist the event atomically with dedup on the provider event id
// → ack. A duplicate delivery acks as a duplicate and never
// re-enters processing; a PERSISTENCE FAILURE answers 500 — no
// success ack — and PayPal's retry is the recovery path.
//
// Job: the return route's capture finalizes the normal flow. This
// webhook is the safety net — if the buyer's browser dies after the
// capture but before the finalize landed, the CAPTURE.COMPLETED
// event still arrives here, resolves the order through the
// PERSISTED metadata.paypal_order_id mapping written at create
// time, and finalizes it through the same verified reconcile the
// return route uses (which re-reads the PayPal order and checks
// amount + currency against the persisted expectation — the event
// payload's own claims are never trusted). Every other event type
// is recorded only. Signature verification runs whenever a webhook
// id is configured (settings/env — the resolved credential gate).

async function verifySignature(req: NextRequest, rawBody: string): Promise<boolean> {
  const cfg = await resolvePaypalConfig()
  if (!cfg.webhookId) return true // not configured yet — accept + log (see header note)
  try {
    const token = await paypalAccessToken(cfg)
    const res = await fetch(`${cfg.base}/v1/notifications/verify-webhook-signature`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        auth_algo: req.headers.get("paypal-auth-algo"),
        cert_url: req.headers.get("paypal-cert-url"),
        transmission_id: req.headers.get("paypal-transmission-id"),
        transmission_sig: req.headers.get("paypal-transmission-sig"),
        transmission_time: req.headers.get("paypal-transmission-time"),
        webhook_id: cfg.webhookId,
        webhook_event: JSON.parse(rawBody),
      }),
    })
    const data = await res.json().catch(() => ({}))
    return data?.verification_status === "SUCCESS"
  } catch (e: any) {
    console.error("[paypal/webhook] verification error:", e?.message)
    return false
  }
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text()

  const cfg = await resolvePaypalConfig()
  if (!cfg.enabled) {
    // Without credentials nothing can be verified or processed —
    // no ack; PayPal retries when the account is configured.
    return NextResponse.json({ error: "PayPal is not configured." }, { status: 503 })
  }

  if (!(await verifySignature(req, rawBody))) {
    return NextResponse.json({ error: "Signature verification failed." }, { status: 400 })
  }

  let event: any = null
  try {
    event = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 })
  }
  const eventId = typeof event?.id === "string" ? event.id : null
  if (!eventId) {
    return NextResponse.json({ error: "Event carries no id." }, { status: 400 })
  }

  // -- Persist-then-ack with dedup, when the inbox is installed.
  const inboxReady = await probePaypalWebhookStore()
  if (inboxReady) {
    let persisted: { inserted: boolean }
    try {
      persisted = await persistPaypalWebhookEvent(event, event)
    } catch (e: any) {
      // NO success ack on a persistence failure — PayPal retries.
      console.error("[paypal/webhook] persist failed:", e?.message)
      return NextResponse.json({ error: "Event could not be recorded." }, { status: 500 })
    }
    if (!persisted.inserted) {
      return NextResponse.json({ ok: true, duplicate: true })
    }
    after(async () => {
      try {
        const result = await processPaypalWebhookEvent(event)
        await settlePaypalWebhookEvent(eventId, { ok: true, note: result.note })
      } catch (e: any) {
        console.error("[paypal/webhook] process failed:", e?.message)
        await settlePaypalWebhookEvent(eventId, { ok: false, note: e?.message || "process failed" })
      }
    })
    return NextResponse.json({ ok: true })
  }

  // -- Pre-inbox fallback: process inline (every effect idempotent),
  //    the same auto-mode posture as the Stripe intake before
  //    20261194 was applied.
  try {
    await processPaypalWebhookEvent(event)
  } catch (e: any) {
    console.error("[paypal/webhook] handler error:", e?.message)
  }
  return NextResponse.json({ ok: true })
}

export async function GET() {
  return NextResponse.json({ ok: true, endpoint: "paypal-webhook" })
}
