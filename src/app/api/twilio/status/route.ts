import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { getTwilioConfig, verifyTwilioSignature } from "@/lib/support/twilio"
import { smsStatusCallbackUrl } from "@/lib/messaging/sms"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/twilio/status — Twilio delivery-status webhook (BL-10).
//
// Every platform SMS send (lib/messaging/sms) arms Twilio's
// StatusCallback with this URL. Twilio posts each transition
// (queued → sending → sent → delivered, or failed / undelivered with an
// error code); we stamp it onto the crm_messages row the send recorded,
// keyed by provider_message_id = the Twilio MessageSid:
//   delivery_status ← the raw Twilio status
//   status          ← queued | sent | delivered | failed (crm_messages
//                     vocabulary), with delivered_at / failed_at +
//                     failure_reason on the terminal states.
// The signature is verified against the tenant's own Twilio auth token
// (the row tells us which tenant sent it). Unknown SIDs — e.g. the
// support desk's reply leg, which predates provider ids on its rows —
// answer 200 and are ignored, so Twilio never retries them.
// ============================================================================

function mapStatus(twilioStatus: string): "queued" | "sent" | "delivered" | "failed" {
  switch (twilioStatus) {
    case "delivered":
      return "delivered"
    case "failed":
    case "undelivered":
      return "failed"
    case "sent":
    case "sending":
      return "sent"
    default:
      return "queued"
  }
}

export async function POST(req: NextRequest) {
  const raw = await req.text()
  const params = Object.fromEntries(new URLSearchParams(raw)) as Record<string, string>
  const sid = params.MessageSid || params.SmsSid || ""
  const twilioStatus = (params.MessageStatus || params.SmsStatus || "").toLowerCase()
  if (!sid || !twilioStatus) {
    return NextResponse.json({ error: "Missing MessageSid/MessageStatus" }, { status: 400 })
  }

  const out = await withPg(async (c) => {
    const found = await c.query(
      `SELECT id::text AS id, tenant_id::text AS tenant_id
         FROM public.crm_messages
        WHERE provider = 'twilio' AND provider_message_id = $1
        LIMIT 1`,
      [sid],
    )
    const row = found.rows[0] as any
    if (!row) return { ignored: true as const }

    const cfg = await getTwilioConfig(c, row.tenant_id)
    const signature = req.headers.get("x-twilio-signature")
    if (signature && cfg.authToken) {
      if (!verifyTwilioSignature(cfg.authToken, smsStatusCallbackUrl(), params, signature)) {
        return { rejected: true as const }
      }
    }

    const status = mapStatus(twilioStatus)
    const failure =
      status === "failed"
        ? [params.ErrorCode ? `Twilio ${params.ErrorCode}` : null, params.ErrorMessage || null]
            .filter(Boolean)
            .join(": ") || "delivery failed"
        : null
    await c.query(
      `UPDATE public.crm_messages
          SET delivery_status = $2,
              status = $3,
              delivered_at = CASE WHEN $3 = 'delivered' THEN now() ELSE delivered_at END,
              failed_at = CASE WHEN $3 = 'failed' THEN now() ELSE failed_at END,
              failure_reason = COALESCE($4, failure_reason)
        WHERE id = $1::uuid`,
      [row.id, twilioStatus, status, failure],
    )
    return { updated: true as const, status }
  })

  if (!out) return NextResponse.json({ error: "database unavailable" }, { status: 503 })
  if ("rejected" in out && out.rejected) {
    return NextResponse.json({ error: "invalid_signature" }, { status: 403 })
  }
  return NextResponse.json({ ok: true, ...out })
}
