import { NextRequest, NextResponse } from "next/server"
import { sessionForPortal } from "@/lib/portal-session-scope"
import { getCustomerByEmail } from "@/lib/enterprise/customer"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTenantId } from "@/lib/admin-api"
import { appendTicketMessage, getOrCreateCustomerTicket } from "@/lib/support/tickets"
import { notifyTicketReceived } from "@/lib/support/notify"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/customer/messages — SA-154 View Messages: the customer's two-way
// thread with the salon, backed by crm_messages — the same store the
// admin customer profile's Communications tab reads, so a message sent
// here is the message staff see.
//
//   GET  → the thread for the session's CRM customer (both directions,
//          oldest first), mapped to { id, from: 'salon'|'customer', text,
//          at, channel }.
//   POST → { message } inserts an inbound row (direction 'inbound',
//          channel 'chat', status 'received').
//
// Ownership: the customer is resolved from the SESSION email — never from
// a client-sent id.
//
// §16 requester-exposure contract (desk rewire): the requester sees
// public conversation rows and NOTHING else — internal staff notes are
// crm_messages rows with customer_id NULL + metadata.internal_note =
// true, and ticket EVENTS are never exposed on this surface at all.
// The read below enforces it twice over: rows must belong to this
// customer (which already excludes every internal note), and the
// internal_note metadata flag excludes a row even if a customer id
// were ever stamped on one by mistake.
// ============================================================================

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status })
  res.headers.set("Cache-Control", "no-store, max-age=0")
  return res
}

export async function GET(req: NextRequest) {
  try {
    const { user } = await sessionForPortal("customer")
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401)
    const crm = await getCustomerByEmail(String(user.email || ""))
    if (!crm) return noStore({ messages: [] })

    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req)
      const r = await client.query(
        `SELECT id::text AS id, direction, channel, body, subject,
                COALESCE(sent_at, created_at)::text AS at
           FROM public.crm_messages
          WHERE tenant_id = $1 AND customer_id = $2::uuid
            AND NOT (metadata @> '{"internal_note":true}'::jsonb)
            AND NOT (metadata @> '{"presend_held":true}'::jsonb)
          ORDER BY COALESCE(sent_at, created_at) ASC
          LIMIT 200`,
        [tenant, crm.id],
      )
      return noStore({
        messages: r.rows.map((m: any) => ({
          id: m.id,
          from: m.direction === "inbound" ? "customer" : "salon",
          text: m.body || m.subject || "",
          at: m.at,
          channel: m.channel,
        })),
      })
    })
    return out ?? noStore({ error: "Database unavailable" }, 500)
  } catch (e: any) {
    console.error("[GET /api/customer/messages]", e)
    return noStore({ error: e.message || "Failed to load messages" }, 500)
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await sessionForPortal("customer")
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401)
    const crm = await getCustomerByEmail(String(user.email || ""))
    if (!crm) return noStore({ error: "no customer record" }, 404)

    const body = await req.json().catch(() => ({}))

    // F5 · Flag a message in this thread for Trust & Safety review. The
    // message must belong to the signed-in customer's own thread (the
    // same customer_id scope as the GET) — a customer can only flag
    // messages in their own conversation. One open flag per message:
    // re-flagging returns the flag already in the queue.
    if (String(body.action || "") === "flag") {
      const messageId = String(body.message_id || "")
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(messageId)) {
        return noStore({ error: "message_id must be a uuid" }, 400)
      }
      const reason = String(body.reason || "").trim().slice(0, 500) || null
      const out = await withPg(async (client) => {
        const tenant = resolveTenantId(req)
        const msg = await client.query(
          `SELECT id::text AS id FROM public.crm_messages
            WHERE tenant_id = $1 AND id = $2::uuid AND customer_id = $3::uuid
              AND NOT (metadata @> '{"internal_note":true}'::jsonb)`,
          [tenant, messageId, crm.id],
        )
        if (!msg.rows[0]) return noStore({ error: "Message not found in your thread" }, 404)
        const existing = await client.query(
          `SELECT id::text AS id FROM public.message_flags
            WHERE tenant_id = $1 AND message_id = $2::uuid AND status = 'open' LIMIT 1`,
          [tenant, messageId],
        ).catch(() => ({ rows: [] as any[] }))
        if (existing.rows[0]) return noStore({ flagged: true, alreadyOpen: true, flagId: existing.rows[0].id })
        const ins = await client.query(
          `INSERT INTO public.message_flags (tenant_id, message_id, reporter_type, reporter_id, reason)
           VALUES ($1, $2::uuid, 'customer', $3::uuid, $4) RETURNING id::text AS id`,
          [tenant, messageId, crm.id, reason],
        )
        return noStore({ flagged: true, flagId: ins.rows[0].id }, 201)
      })
      return out ?? noStore({ error: "Database unavailable" }, 500)
    }

    const text = String(body.message || "").trim()
    if (!text) return noStore({ error: "Message is empty" }, 400)
    if (text.length > 4000) return noStore({ error: "Message is too long (4000 characters max)" }, 400)

    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req)
      // Support chain: the thread lives ON a ticket. Reuse the customer's
      // open ticket or open one (subject = this message's first line); the
      // row carries the ticket's conversation_id so the Support Desk works
      // the same conversation staff see here. Read shape is unchanged.
      const name = [crm.firstName, crm.lastName].filter(Boolean).join(" ") || null
      const { ticket, created } = await getOrCreateCustomerTicket(
        client, tenant,
        { id: crm.id, name, email: crm.email || String(user.email || "") || null },
        text,
      )
      const msg = await appendTicketMessage(client, tenant, ticket, {
        customerId: crm.id,
        channel: "chat",
        direction: "inbound",
        status: "received",
        fromAddress: String(user.email || ""),
        body: text,
        metadata: { source: "customer_support" },
      })
      // A brand-new ticket fires the received-confirmation email (best
      // effort — the message itself has already landed).
      if (created) void notifyTicketReceived(ticket).catch(() => {})
      return noStore({ ok: true, ticketRef: ticket.ticketRef, message: { id: msg.id, from: "customer", text, at: msg.at, channel: "chat" } }, 201)
    })
    return out ?? noStore({ error: "Database unavailable" }, 500)
  } catch (e: any) {
    console.error("[POST /api/customer/messages]", e)
    return noStore({ error: e.message || "Failed to send message" }, 500)
  }
}
