import { NextRequest, NextResponse } from "next/server"
import { ADMIN_TENANT_ID } from "@/lib/admin-api"
import { withPg } from "@/lib/crm/enterprise"
import { appendTicketMessage, createTicket, type SupportCategory } from "@/lib/support/tickets"
import { notifyTicketReceived } from "@/lib/support/notify"
import { captureCrmContact } from "@/lib/crm/capture-contact"

// POST /api/support/tickets — the public Open a Ticket intake
// (Jaizon's support templates, 2026-10-21). Files a REAL Support Desk
// ticket through the desk's own intake (createTicket + first message),
// then sends the desk's received-confirmation (threaded Reply-To via
// notifyTicketReceived). The ticket lands in the same queue the admin
// support console works — no separate silo. The submitter also becomes
// a CRM contact (crm_customers, deduped by email) so everyone who
// writes in exists in the admin CRM, ticket or not.

export const dynamic = "force-dynamic"

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

// The form's topics → Support Desk categories. The desk vocabulary is
// the support_categories master table (verified live 2026-10-21:
// billing, chargeback, dmca, feedback, general, law_enforcement, legal,
// payments, privacy_request, seller_support, technical, trust_safety) —
// codes outside it do not exist in the global admin's queue. The form's
// own topic rides in the ticket metadata and the subject line.
const TOPIC_CATEGORY: Record<string, SupportCategory> = {
  orders: "general",
  returns: "general",
  account: "billing",
  services: "general",
  partners: "seller_support",
  privacy: "privacy_request",
  other: "general",
}

const TOPIC_LABEL: Record<string, string> = {
  orders: "Orders & delivery",
  returns: "Returns & refunds",
  account: "Account & payments",
  services: "Veterinary & grooming services",
  partners: "Partners & sellers",
  privacy: "Privacy, legal & accessibility",
  other: "Something else",
}

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null)

  const name = typeof b?.name === "string" ? b.name.trim().slice(0, 120) : ""
  const email = typeof b?.email === "string" ? b.email.trim().slice(0, 200) : ""
  const topicRaw = typeof b?.topic === "string" ? b.topic.trim() : ""
  const category = TOPIC_CATEGORY[topicRaw]
  const orderNumber = typeof b?.orderNumber === "string" ? b.orderNumber.trim().slice(0, 80) : ""
  const subject = typeof b?.subject === "string" ? b.subject.trim().slice(0, 200) : ""
  const message = typeof b?.message === "string" ? b.message.trim().slice(0, 4000) : ""

  if (!name) return NextResponse.json({ error: "Tell us your name." }, { status: 400 })
  if (!EMAIL_RE.test(email)) return NextResponse.json({ error: "Enter a valid email so we can reply." }, { status: 400 })
  if (!category) return NextResponse.json({ error: "Choose what you need help with." }, { status: 400 })
  if (!subject) return NextResponse.json({ error: "Add a short subject." }, { status: 400 })
  if (!message) return NextResponse.json({ error: "Tell us what happened." }, { status: 400 })

  const tenantId = ADMIN_TENANT_ID()
  try {
    const ticket = await withPg(async (client) => {
      const t = await createTicket(client, tenantId, {
        requesterType: "external",
        requesterName: name,
        requesterEmail: email.toLowerCase(),
        subject: `[${TOPIC_LABEL[topicRaw] || "Support"}] ${subject}`,
        category,
        priority: "normal",
        channel: "chat",
        metadata: { source: "open-a-ticket-page", topic: topicRaw, orderNumber: orderNumber || null },
      })
      await appendTicketMessage(client, tenantId, t, {
        channel: "web_form",
        direction: "inbound",
        status: "received",
        body: orderNumber ? `Order number: ${orderNumber}\n\n${message}` : message,
        fromAddress: email.toLowerCase(),
      })
      return t
    })
    if (!ticket) throw new Error("ticket filing unavailable")

    const sent = await notifyTicketReceived(ticket).catch(() => false)
    // CRM contact beside the ticket (never blocks the filing).
    const contact = await captureCrmContact({ tenantId, name, email })
    return NextResponse.json(
      { ok: true, ticketId: ticket.id, ticketRef: ticket.ticketRef, confirmation: sent ? "sent" : "failed", contactId: contact?.id ?? null },
      { status: 201 },
    )
  } catch (e) {
    console.error("[support/tickets]", e)
    return NextResponse.json(
      { error: "Could not file your ticket right now. Please try again in a moment." },
      { status: 500 },
    )
  }
}
