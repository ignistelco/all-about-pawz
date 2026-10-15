import { NextRequest, NextResponse } from "next/server"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { appendTicketMessage, createTicket, subjectFromText } from "@/lib/support/tickets"
import { notifyTicketReceived } from "@/lib/support/notify"
import { getTwilioConfig, phoneKey, verifyTwilioSignature } from "@/lib/support/twilio"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/support/sms/inbound — Twilio inbound SMS webhook.
// A text to the support number files into the SAME Support Desk queue:
// it appends to the sender's open SMS ticket, or opens a new one
// (source 'sms'), matched by phone number against CRM customers.
// Honest gates: Twilio not configured anywhere → 503; a configured
// account's signature is verified when Twilio sends one → 403 on
// mismatch. Success answers with empty TwiML, per Twilio convention.
// ============================================================================

const TWIML_OK = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>'

export async function POST(req: NextRequest) {
  const raw = await req.text()
  const params = Object.fromEntries(new URLSearchParams(raw)) as Record<string, string>
  const from = params.From || ""
  const to = params.To || ""
  const body = (params.Body || "").trim()
  if (!from || !body) {
    return NextResponse.json({ error: "Missing From/Body" }, { status: 400 })
  }

  const out = await withPg(async (c) => {
    // Which tenant owns the number that was texted? Per-tenant override
    // keys are twilio.<tenantId>.phone_number; otherwise the platform
    // number belongs to the master tenant.
    let tenant = TENANT_ID()
    const owner = await c.query(
      `SELECT key FROM app_settings WHERE key LIKE 'twilio.%.phone_number' AND value::text LIKE $1 LIMIT 1`,
      [`%${to}%`],
    ).catch(() => ({ rows: [] as any[] }))
    const ownerKey = owner.rows[0]?.key as string | undefined
    if (ownerKey) {
      const m = ownerKey.match(/^twilio\.([0-9a-f-]{36})\.phone_number$/)
      if (m) tenant = m[1]
    }

    const cfg = await getTwilioConfig(c, tenant)
    if (!cfg.configured) {
      return NextResponse.json({ error: "twilio_not_configured" }, { status: 503 })
    }
    const signature = req.headers.get("x-twilio-signature")
    if (signature && cfg.authToken) {
      const url = `${process.env.NEXT_PUBLIC_SITE_URL || "https://aapawz.com"}/api/support/sms/inbound`
      if (!verifyTwilioSignature(cfg.authToken, url, params, signature)) {
        return NextResponse.json({ error: "invalid_signature" }, { status: 403 })
      }
    }

    const key = phoneKey(from)
    // Match the sender to a CRM customer by phone (digits compared).
    let customer: any = null
    if (key) {
      const cust = await c.query(
        `SELECT id::text AS id, first_name, last_name, email FROM public.crm_customers
          WHERE tenant_id = $1
            AND regexp_replace(COALESCE(mobile_phone, phone, ''), '[^0-9]', '', 'g') LIKE $2
          LIMIT 1`,
        [tenant, `%${key}`],
      ).catch(() => ({ rows: [] as any[] }))
      customer = cust.rows[0] ?? null
    }

    // Append to the open SMS ticket for this number, else open one.
    let ticket: any = null
    if (key) {
      const open = await c.query(
        `SELECT id::text AS id FROM public.support_tickets
          WHERE tenant_id = $1 AND status IN ('open','pending')
            AND metadata->>'source' = 'sms' AND metadata->>'phone_key' = $2
          ORDER BY created_at ASC LIMIT 1`,
        [tenant, key],
      )
      if (open.rows[0]) {
        const { getTicketById } = await import("@/lib/support/tickets")
        ticket = await getTicketById(c, tenant, open.rows[0].id)
      }
    }
    let created = false
    if (!ticket) {
      ticket = await createTicket(c, tenant, {
        requesterType: customer ? "customer" : "external",
        requesterCustomerId: customer?.id ?? null,
        requesterName: customer ? [customer.first_name, customer.last_name].filter(Boolean).join(" ") || null : null,
        requesterEmail: customer?.email ?? null,
        requesterPhone: from,
        subject: subjectFromText(body, "Text message to support"),
        channel: "sms",
        metadata: { source: "sms", phone: from, phone_key: key },
      })
      created = true
    }

    await appendTicketMessage(c, tenant, ticket, {
      customerId: customer?.id ?? null,
      channel: "sms",
      direction: "inbound",
      status: "received",
      fromAddress: from,
      toAddress: to,
      body,
      metadata: { source: "sms", twilio_message_sid: params.MessageSid || null },
    })
    if (created) void notifyTicketReceived(ticket).catch(() => {})

    return new NextResponse(TWIML_OK, { status: 200, headers: { "Content-Type": "text/xml" } })
  })
  return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 })
}
