import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, sessionFromPayload, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import {
  appendTicketMessage, createTicket, getTicketById, listTicketMessages,
  SUPPORT_CATEGORIES, type SupportCategory, type SupportPriority,
} from "@/lib/support/tickets"
import { notifyTicketReceived } from "@/lib/support/notify"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// Franchise support intake — files into the SAME Support Desk queue as
// every other portal (requester_type 'franchise'). This route was the
// second missing leg of the owner's platform-wide desk ruling: franchise
// owners had no door into the desk at all.
//
// Identity: session → portal_users row with a franchise role
// ('franchise_owner' / 'franchise_employee'), the assignment store the
// sign-in resolution already reads. The ticket files at the MASTER
// tenant (the desk is master-run) and carries the franchise's own
// tenant as organization_id, so the desk sees which shop is asking.
// The chat lives ON the ticket — POST with a ticketId continues the
// caller's own thread.
// ============================================================================

async function sessionUser() {
  const cookieStore = await cookies()
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value)
  return payload ? sessionFromPayload(payload) : null
}

async function myFranchiseIdentity(client: any, authUserId: string) {
  const r = await client.query(
    `SELECT id::text AS id, role_type, display_name, tenant_id::text AS tenant_id
       FROM public.portal_users
      WHERE user_id = $1::uuid AND is_active = true
        AND role_type IN ('franchise_owner', 'franchise_employee')
      ORDER BY (role_type = 'franchise_owner') DESC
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
    const identity = await myFranchiseIdentity(client, user.authUserId)
    if (!identity) return NextResponse.json({ linked: false, tickets: [] })
    const rows = await client.query(
      `SELECT id::text AS id FROM public.support_tickets
        WHERE tenant_id = $1 AND requester_user_id = $2::uuid AND requester_type = 'franchise'
        ORDER BY COALESCE(last_message_at, created_at) DESC LIMIT 50`,
      [tenant, user.authUserId],
    )
    const tickets: { ticket: unknown; messages: unknown[] }[] = []
    for (const r of rows.rows as any[]) {
      const t = await getTicketById(client, tenant, r.id)
      if (!t) continue
      const messages = await listTicketMessages(client, t)
      tickets.push({ ticket: t, messages })
    }
    return NextResponse.json({ linked: true, franchiseTenantId: identity.tenant_id, tickets })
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
    const identity = await myFranchiseIdentity(client, user.authUserId)
    if (!identity) {
      return NextResponse.json({ ok: false, error: "No franchise profile is linked to this sign-in." }, { status: 403 })
    }
    const requesterName = identity.display_name || user.name || null

    if (payload?.ticketId) {
      const t = await getTicketById(client, tenant, String(payload.ticketId))
      if (t && t.requesterUserId === user.authUserId && t.requesterType === "franchise" && (t.status === "open" || t.status === "pending")) {
        const msg = await appendTicketMessage(client, tenant, t, {
          customerId: null, channel: "chat", direction: "inbound", status: "received",
          fromAddress: user.email, body, metadata: { source: "franchise_support" },
        })
        return NextResponse.json({ ok: true, ticketRef: t.ticketRef, messageId: msg.id, created: false })
      }
    }

    const category = SUPPORT_CATEGORIES.includes(payload?.category) ? (payload.category as SupportCategory) : "general"
    const priority = (["low", "normal", "high", "urgent"].includes(payload?.priority) ? payload.priority : "normal") as SupportPriority
    const ticket = await createTicket(client, tenant, {
      requesterType: "franchise",
      requesterUserId: user.authUserId,
      requesterName,
      requesterEmail: user.email || null,
      organizationId: identity.tenant_id,
      subject: String(payload?.subject || "").trim() || body.split("\n")[0].slice(0, 80),
      category,
      priority,
      metadata: { source: "franchise_support", portalUserId: identity.id, franchiseTenantId: identity.tenant_id },
    })
    const msg = await appendTicketMessage(client, tenant, ticket, {
      customerId: null, channel: "chat", direction: "inbound", status: "received",
      fromAddress: user.email, body, metadata: { source: "franchise_support" },
    })
    void notifyTicketReceived(ticket).catch(() => {})
    return NextResponse.json({ ok: true, ticketRef: ticket.ticketRef, messageId: msg.id, created: true }, { status: 201 })
  })
  return out ?? NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 500 })
}
