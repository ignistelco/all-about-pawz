import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, sessionFromPayload, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import {
  appendTicketMessage, createTicket, getTicketById, listTicketMessages,
  SUPPORT_CATEGORIES, type SupportCategory, type SupportPriority, type SupportRequesterType,
} from "@/lib/support/tickets"
import { notifyTicketReceived } from "@/lib/support/notify"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// Vet / pharmacy support intake — files into the SAME Support Desk queue
// as every other portal (requester_type 'vet' or 'pharmacy', from the
// caller's portal_users role). This route was the missing leg of the
// owner's platform-wide desk ruling: customer, employee, seller, and
// telemed intakes existed; vet/pharmacy partners had no door at all.
//
// Identity is the telemedicine portal's own: session → portal_users row
// (role vet | pharmacy), exactly like /api/vet/modules. The chat lives ON
// the ticket — POST with a ticketId continues the caller's own thread.
// ============================================================================

async function sessionUser() {
  const cookieStore = await cookies()
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value)
  return payload ? sessionFromPayload(payload) : null
}

async function myPortalIdentity(client: any, authUserId: string) {
  const r = await client.query(
    `SELECT id::text AS id, role_type, display_name, tenant_id::text AS tenant_id
       FROM public.portal_users
      WHERE user_id = $1::uuid AND is_active = true
        AND role_type IN ('vet', 'pharmacy')
      LIMIT 1`,
    [authUserId],
  )
  return r.rows[0] ?? null
}

export async function GET() {
  const user = await sessionUser()
  if (!user?.authUserId) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
  const out = await withPg(async (client) => {
    const tenant = TENANT_ID()
    const identity = await myPortalIdentity(client, user.authUserId)
    if (!identity) return NextResponse.json({ linked: false, tickets: [] })
    const rows = await client.query(
      `SELECT id::text AS id FROM public.support_tickets
        WHERE tenant_id = $1 AND requester_user_id = $2::uuid AND requester_type = $3
        ORDER BY COALESCE(last_message_at, created_at) DESC LIMIT 50`,
      [tenant, user.authUserId, identity.role_type],
    )
    const tickets: { ticket: unknown; messages: unknown[] }[] = []
    for (const r of rows.rows as any[]) {
      const t = await getTicketById(client, tenant, r.id)
      if (!t) continue
      const messages = await listTicketMessages(client, t)
      tickets.push({ ticket: t, messages })
    }
    return NextResponse.json({ linked: true, requesterType: identity.role_type, tickets })
  })
  return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 })
}

export async function POST(req: NextRequest) {
  const user = await sessionUser()
  if (!user?.authUserId) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
  const payload = await req.json().catch(() => null)
  const body = String(payload?.body || "").trim()
  if (!body) return NextResponse.json({ ok: false, error: "Message is required" }, { status: 400 })

  const out = await withPg(async (client) => {
    const tenant = TENANT_ID()
    const identity = await myPortalIdentity(client, user.authUserId)
    if (!identity) {
      return NextResponse.json({ ok: false, error: "No vet/pharmacy portal profile is linked to this sign-in." }, { status: 403 })
    }
    const requesterType = identity.role_type as SupportRequesterType
    const requesterName = identity.display_name || user.name || null

    if (payload?.ticketId) {
      const t = await getTicketById(client, tenant, String(payload.ticketId))
      if (t && t.requesterUserId === user.authUserId && t.requesterType === requesterType && (t.status === "open" || t.status === "pending")) {
        const msg = await appendTicketMessage(client, tenant, t, {
          customerId: null, channel: "chat", direction: "inbound", status: "received",
          fromAddress: user.email, body, metadata: { source: "vet_support" },
        })
        return NextResponse.json({ ok: true, ticketRef: t.ticketRef, messageId: msg.id, created: false })
      }
    }

    const category = SUPPORT_CATEGORIES.includes(payload?.category) ? (payload.category as SupportCategory) : "general"
    const priority = (["low", "normal", "high", "urgent"].includes(payload?.priority) ? payload.priority : "normal") as SupportPriority
    const ticket = await createTicket(client, tenant, {
      requesterType,
      requesterUserId: user.authUserId,
      requesterName,
      requesterEmail: user.email || null,
      subject: String(payload?.subject || "").trim() || body.split("\n")[0].slice(0, 80),
      category,
      priority,
      metadata: { source: "vet_support", portalUserId: identity.id },
    })
    const msg = await appendTicketMessage(client, tenant, ticket, {
      customerId: null, channel: "chat", direction: "inbound", status: "received",
      fromAddress: user.email, body, metadata: { source: "vet_support" },
    })
    void notifyTicketReceived(ticket).catch(() => {})
    return NextResponse.json({ ok: true, ticketRef: ticket.ticketRef, messageId: msg.id, created: true }, { status: 201 })
  })
  return out ?? NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 500 })
}
