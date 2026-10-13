import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import {
  appendTicketMessage, createTicket, getTicketById, listTicketMessages,
  SUPPORT_CATEGORIES, type SupportCategory, type SupportPriority,
} from "@/lib/support/tickets"
import { notifyTicketReceived } from "@/lib/support/notify"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// Seller support intake — files into the SAME Support Desk queue
// (requester_type 'seller', category seller_support by default).
// Identity is the session email → sellers row, exactly like /api/seller/me.
// ============================================================================

async function sessionEmail(): Promise<string | null> {
  const cookieStore = await cookies()
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value)
  return ((payload as any)?.email as string) || null
}

async function mySeller(client: any, tenant: string, email: string) {
  const r = await client.query(
    `SELECT id::text AS id, display_name, legal_name, email FROM public.sellers
      WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1`,
    [tenant, email],
  )
  return r.rows[0] ?? null
}

export async function GET() {
  const email = await sessionEmail()
  if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
  const out = await withPg(async (client) => {
    const tenant = TENANT_ID()
    const seller = await mySeller(client, tenant, email)
    if (!seller) return NextResponse.json({ linked: false, tickets: [] })
    const rows = await client.query(
      `SELECT id::text AS id FROM public.support_tickets
        WHERE tenant_id = $1 AND requester_seller_id = $2::uuid
        ORDER BY COALESCE(last_message_at, created_at) DESC LIMIT 50`,
      [tenant, seller.id],
    )
    const tickets: { ticket: unknown; messages: unknown[] }[] = []
    for (const r of rows.rows as any[]) {
      const t = await getTicketById(client, tenant, r.id)
      if (!t) continue
      const messages = await listTicketMessages(client, t)
      tickets.push({ ticket: t, messages })
    }
    return NextResponse.json({ linked: true, sellerName: seller.display_name || seller.legal_name, tickets })
  })
  return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 })
}

export async function POST(req: NextRequest) {
  const email = await sessionEmail()
  if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
  const payload = await req.json().catch(() => null)
  const body = String(payload?.body || "").trim()
  if (!body) return NextResponse.json({ ok: false, error: "Message is required" }, { status: 400 })

  const out = await withPg(async (client) => {
    const tenant = TENANT_ID()
    const seller = await mySeller(client, tenant, email)
    if (!seller) {
      return NextResponse.json({ ok: false, error: "No seller profile is linked to this sign-in." }, { status: 403 })
    }

    if (payload?.ticketId) {
      const t = await getTicketById(client, tenant, String(payload.ticketId))
      if (t && t.requesterSellerId === seller.id && (t.status === "open" || t.status === "pending")) {
        const msg = await appendTicketMessage(client, tenant, t, {
          customerId: null, channel: "chat", direction: "inbound", status: "received",
          fromAddress: seller.email, body, metadata: { source: "seller_support" },
        })
        return NextResponse.json({ ok: true, ticketRef: t.ticketRef, messageId: msg.id, created: false })
      }
    }

    const category = SUPPORT_CATEGORIES.includes(payload?.category) ? (payload.category as SupportCategory) : "seller_support"
    const priority = (["low", "normal", "high", "urgent"].includes(payload?.priority) ? payload.priority : "normal") as SupportPriority
    const ticket = await createTicket(client, tenant, {
      requesterType: "seller",
      requesterSellerId: seller.id,
      requesterName: seller.display_name || seller.legal_name,
      requesterEmail: seller.email,
      subject: String(payload?.subject || "").trim() || body.split("\n")[0].slice(0, 80),
      category,
      priority,
      metadata: { source: "seller_support" },
    })
    const msg = await appendTicketMessage(client, tenant, ticket, {
      customerId: null, channel: "chat", direction: "inbound", status: "received",
      fromAddress: seller.email, body, metadata: { source: "seller_support" },
    })
    void notifyTicketReceived(ticket).catch(() => {})
    return NextResponse.json({ ok: true, ticketRef: ticket.ticketRef, messageId: msg.id, created: true }, { status: 201 })
  })
  return out ?? NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 500 })
}
