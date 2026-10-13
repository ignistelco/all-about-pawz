import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTenantId } from "@/lib/admin-api"
import { employeeUserId } from "@/lib/employee/staff"
import {
  appendTicketMessage, createTicket, getTicketById, listTicketMessages,
  SUPPORT_CATEGORIES, type SupportCategory, type SupportPriority,
} from "@/lib/support/tickets"
import { notifyTicketReceived } from "@/lib/support/notify"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// Employee support intake — files into the SAME Support Desk queue as
// every other user type (requester_type 'employee'). Identity is the
// signed-in staffer's crm_staff row (via user_id). The employee reads
// their own thread back here; internal staff notes never appear
// (listTicketMessages without includeInternal).
// ============================================================================

async function myStaff(client: any, tenant: string, userId: string | null) {
  if (!userId) return null
  const s = await client.query(
    `SELECT id::text AS id, display_name, email FROM public.crm_staff
      WHERE tenant_id = $1 AND user_id = $2::uuid AND is_active LIMIT 1`,
    [tenant, userId],
  )
  return s.rows[0] ?? null
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const userId = await employeeUserId(searchParams.get("user_id"))
  const out = await withPg(async (client) => {
    const tenant = resolveTenantId(req)
    const staff = await myStaff(client, tenant, userId)
    if (!staff) {
      return NextResponse.json({ linked: false, tickets: [] })
    }
    const rows = await client.query(
      `SELECT id::text AS id FROM public.support_tickets
        WHERE tenant_id = $1 AND requester_staff_id = $2::uuid
        ORDER BY COALESCE(last_message_at, created_at) DESC LIMIT 50`,
      [tenant, staff.id],
    )
    const tickets: { ticket: unknown; messages: unknown[] }[] = []
    for (const r of rows.rows as any[]) {
      const t = await getTicketById(client, tenant, r.id)
      if (!t) continue
      const messages = await listTicketMessages(client, t)
      tickets.push({ ticket: t, messages })
    }
    return NextResponse.json({ linked: true, staffName: staff.display_name, tickets })
  })
  return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 })
}

export async function POST(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const userId = await employeeUserId(searchParams.get("user_id"))
  const payload = await req.json().catch(() => null)
  const body = String(payload?.body || "").trim()
  if (!body) return NextResponse.json({ ok: false, error: "Message is required" }, { status: 400 })

  const out = await withPg(async (client) => {
    const tenant = resolveTenantId(req)
    const staff = await myStaff(client, tenant, userId)
    if (!staff) {
      return NextResponse.json(
        { ok: false, error: "Your sign-in isn't linked to a staff profile yet — ask a manager to link it, then support will open here." },
        { status: 403 },
      )
    }

    // Continue one of my open tickets when asked; otherwise a new ticket.
    if (payload?.ticketId) {
      const t = await getTicketById(client, tenant, String(payload.ticketId))
      if (t && t.requesterStaffId === staff.id && (t.status === "open" || t.status === "pending")) {
        const msg = await appendTicketMessage(client, tenant, t, {
          customerId: null, channel: "chat", direction: "inbound", status: "received",
          fromAddress: staff.email, body, metadata: { source: "employee_support" },
        })
        return NextResponse.json({ ok: true, ticketRef: t.ticketRef, messageId: msg.id, created: false })
      }
    }

    const category = SUPPORT_CATEGORIES.includes(payload?.category) ? (payload.category as SupportCategory) : "general"
    const priority = (["low", "normal", "high", "urgent"].includes(payload?.priority) ? payload.priority : "normal") as SupportPriority
    const ticket = await createTicket(client, tenant, {
      requesterType: "employee",
      requesterStaffId: staff.id,
      requesterUserId: userId,
      requesterName: staff.display_name,
      requesterEmail: staff.email,
      subject: String(payload?.subject || "").trim() || body.split("\n")[0].slice(0, 80),
      category,
      priority,
      metadata: { source: "employee_support" },
    })
    const msg = await appendTicketMessage(client, tenant, ticket, {
      customerId: null, channel: "chat", direction: "inbound", status: "received",
      fromAddress: staff.email, body, metadata: { source: "employee_support" },
    })
    void notifyTicketReceived(ticket).catch(() => {})
    return NextResponse.json({ ok: true, ticketRef: ticket.ticketRef, messageId: msg.id, created: true }, { status: 201 })
  })
  return out ?? NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 500 })
}
