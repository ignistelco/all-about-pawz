import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { getEmailProviderSettings } from "@/lib/email/provider-settings"
import { notifyTicketReceived } from "@/lib/support/notify"
import {
  ingestInboundEmail, normalizeInboundPayload, recordIngestHold,
  resolveInboundTenant, verifyResendWebhookSignature,
  type ParsedInboundEmail,
} from "@/lib/support/channels"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/support/email/inbound — Resend inbound-mail webhook.
//
// The receiving half of the support email round trip: mail to a
// tenant's support addresses files into the Support Desk queue
// through channels.ts (§3): tenant by receiving domain → the address
// classifies the intake (§10 config) → threading by message ids,
// thread keys, then the [SUP-n] subject token → idempotent on the
// provider delivery id.
//
// Honest gates (the Twilio route's idiom): no webhook secret
// configured → 503, nothing is accepted unsigned; bad signature →
// 403. Every accepted payload ends filed, threaded, duplicated
// (200, landed once), or HELD in the §13 quarantine — inbound mail
// is never silently dropped, so holds answer 200 too.
// ============================================================================

const EMPTY_PARSED: ParsedInboundEmail = {
  fromAddress: null, fromName: null, toAddresses: [], ccAddresses: [],
  bccAddresses: [], subject: null, text: null, html: null,
  rfc822MessageId: null, inReplyTo: null, references: [],
  externalId: null, provider: "resend", rawRef: null,
  autoSubmitted: false, contentType: null,
}

/** The webhook event carries addressing only — the body lives on the
 *  received-email record. Fetch it with the tenant's own Resend key. */
async function fetchReceivedBody(tenantId: string, emailId: string): Promise<Record<string, unknown> | null> {
  try {
    const provider = await getEmailProviderSettings(tenantId)
    if (!provider.resendApiKey) return null
    const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, {
      headers: { Authorization: "Bearer " + provider.resendApiKey },
    })
    if (!res.ok) return null
    const json: any = await res.json().catch(() => null)
    return json && typeof json === "object" ? json : null
  } catch {
    return null
  }
}

export async function POST(req: NextRequest) {
  const secret = process.env.RESEND_INBOUND_WEBHOOK_SECRET || ""
  if (!secret) {
    return NextResponse.json({ error: "email_inbound_not_configured" }, { status: 503 })
  }
  const rawBody = await req.text()
  const svixId = req.headers.get("svix-id") || ""
  const svixTimestamp = req.headers.get("svix-timestamp") || ""
  const svixSignature = req.headers.get("svix-signature") || ""
  if (!verifyResendWebhookSignature(secret, svixId, svixTimestamp, svixSignature, rawBody)) {
    return NextResponse.json({ error: "invalid_signature" }, { status: 403 })
  }

  let payload: any = null
  try {
    payload = JSON.parse(rawBody)
  } catch {
    payload = null
  }

  const out = await withPg(async (c) => {
    if (!payload || typeof payload !== "object") {
      const jobId = await recordIngestHold(c, {
        tenantId: null, reason: "unparseable_payload", parsed: EMPTY_PARSED,
      })
      return NextResponse.json({ ok: true, outcome: "held", reason: "unparseable_payload", jobId })
    }

    // Resend sends many event types to one endpoint; only the
    // received-mail event is inbound support mail.
    if (typeof payload.type === "string" && payload.type !== "email.received") {
      return NextResponse.json({ ok: true, ignored: payload.type })
    }

    let parsed = normalizeInboundPayload(payload)
    const data = (payload.data && typeof payload.data === "object") ? payload.data : payload

    // Tenant first (the fetch below needs the tenant's key).
    const resolved = await resolveInboundTenant(c, parsed.toAddresses)
    if (!resolved.tenantId) {
      const jobId = await recordIngestHold(c, {
        tenantId: null, reason: "unknown_receiving_domain", parsed,
      })
      return NextResponse.json({ ok: true, outcome: "held", reason: "unknown_receiving_domain", jobId })
    }
    const tenantId = resolved.tenantId

    // Body fetch leg: the event alone has no text/html.
    if (!parsed.text && !parsed.html && typeof data.email_id === "string" && data.email_id) {
      const full = await fetchReceivedBody(tenantId, data.email_id)
      if (full) {
        parsed = normalizeInboundPayload({ data: { ...data, ...full } })
      } else {
        const jobId = await recordIngestHold(c, {
          tenantId, reason: "body_fetch_failed", parsed,
        })
        return NextResponse.json({ ok: true, outcome: "held", reason: "body_fetch_failed", jobId })
      }
    }

    const result = await ingestInboundEmail(c, tenantId, parsed)
    if (result.outcome === "filed_new") {
      // The round trip's first leg back: the received confirmation,
      // out through the same Resend config. Best-effort by design.
      void notifyTicketReceived(result.ticket).catch(() => {})
      return NextResponse.json({
        ok: true, outcome: "filed_new",
        ticketRef: result.ticket.ticketRef, messageId: result.messageId,
      })
    }
    if (result.outcome === "threaded") {
      return NextResponse.json({
        ok: true, outcome: "threaded", via: result.via, reopened: result.reopened,
        ticketRef: result.ticket.ticketRef, messageId: result.messageId,
      })
    }
    if (result.outcome === "duplicate") {
      return NextResponse.json({ ok: true, outcome: "duplicate", ticketRef: result.ticketRef })
    }
    return NextResponse.json({ ok: true, outcome: "held", reason: result.reason, jobId: result.jobId })
  })

  return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 })
}
