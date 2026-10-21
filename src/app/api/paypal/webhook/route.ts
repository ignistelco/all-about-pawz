import { NextRequest, NextResponse } from "next/server"
import { paypalAccessToken, paypalConfig } from "@/lib/paypal"
import { finalizeQuickOrderPaid } from "@/lib/shop/quick-order"
import { pgQuery } from "@/lib/pg"

export const dynamic = "force-dynamic"

// POST /api/paypal/webhook — PayPal webhook receiver.
// Register this URL in the PayPal app dashboard:
//   https://www.aapawz.com/api/paypal/webhook
// Events to subscribe: PAYMENT.CAPTURE.COMPLETED, PAYMENT.CAPTURE.DENIED,
// PAYMENT.CAPTURE.REFUNDED, CHECKOUT.ORDER.APPROVED.
//
// Job: the synchronous /capture call finalizes the normal flow. This
// webhook is the safety net — if the buyer's browser dies after PayPal
// captured the money but before /capture ran, the CAPTURE.COMPLETED
// event still lands here, finds the commerce order via the
// metadata.paypal_order_id link written at create-order time, and
// finalizes it through the same idempotent finalize the capture route
// uses. Signature verification runs whenever PAYPAL_WEBHOOK_ID is set
// (the id PayPal assigns when the webhook is created in the dashboard).

async function verifySignature(req: NextRequest, rawBody: string): Promise<boolean> {
  const webhookId = process.env.PAYPAL_WEBHOOK_ID
  if (!webhookId) return true // not configured yet — accept + log (see header note)
  try {
    const cfg = paypalConfig()
    const token = await paypalAccessToken()
    const res = await fetch(`${cfg.base}/v1/notifications/verify-webhook-signature`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        auth_algo: req.headers.get("paypal-auth-algo"),
        cert_url: req.headers.get("paypal-cert-url"),
        transmission_id: req.headers.get("paypal-transmission-id"),
        transmission_sig: req.headers.get("paypal-transmission-sig"),
        transmission_time: req.headers.get("paypal-transmission-time"),
        webhook_id: webhookId,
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

  if (!(await verifySignature(req, rawBody))) {
    return NextResponse.json({ error: "Signature verification failed." }, { status: 400 })
  }

  let event: any = null
  try {
    event = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 })
  }

  const type = String(event?.event_type || "")
  const resource = event?.resource || {}

  try {
    if (type === "PAYMENT.CAPTURE.COMPLETED") {
      const captureId = String(resource?.id || "")
      const paypalOrderId = String(resource?.supplementary_data?.related_ids?.order_id || "")
      const amountValue = Number(resource?.amount?.value)
      const amountCents = Number.isFinite(amountValue) ? Math.round(amountValue * 100) : null

      if (paypalOrderId) {
        const rows = await pgQuery<{ id: string }>(
          `SELECT id FROM public.commerce_orders
            WHERE metadata->>'paypal_order_id' = $1
            LIMIT 1`,
          [paypalOrderId],
        )
        const orderId = rows[0]?.id
        if (orderId) {
          await finalizeQuickOrderPaid({
            orderId,
            provider: "paypal",
            providerRef: captureId || paypalOrderId,
            amountCents,
          }).catch((e: any) => {
            // Already-paid (the synchronous capture beat the webhook)
            // and amount mismatches land here — log, never fail the
            // delivery: PayPal retries non-200s for days.
            console.error("[paypal/webhook] finalize note:", e?.message)
          })
        } else {
          console.warn("[paypal/webhook] capture for unknown order:", paypalOrderId)
        }
      }
    } else if (type) {
      // DENIED / REFUNDED / APPROVED and anything else: log for
      // visibility in the function logs; no state change is made here.
      console.log("[paypal/webhook] event:", type, String(resource?.id || ""))
    }
  } catch (e: any) {
    console.error("[paypal/webhook] handler error:", e?.message)
  }

  return NextResponse.json({ ok: true })
}

export async function GET() {
  return NextResponse.json({ ok: true, endpoint: "paypal-webhook" })
}
