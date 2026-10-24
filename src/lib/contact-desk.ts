import "server-only"
import { ADMIN_TENANT_ID } from "@/lib/admin-api"
import { withPg } from "@/lib/crm/enterprise"
import { appendTicketMessage, createTicket, subjectFromText } from "@/lib/support/tickets"

// ---------------------------------------------------------------------------
// THE CONTACT DESK LEG (owner directive 2026-10-24): every contact
// form submission opens the chat in the admin support module.
//
// Modeled on the feedback pattern (src/lib/feedback.ts): the store of
// record stays contact_messages (written by the route); this leg
// files the SAME submission into the Support Desk as a ticket under
// its own category ('contact'), with the visitor's message as the
// thread's first message — so the conversation the visitor started
// on the site is the conversation support answers in the admin, in
// the queue they already run. The route back-links the ticket onto
// the store row (contact_messages.support_ticket_id, migration
// 20261173) and puts the ticket reference in the visitor's
// "received and in queue" email.
//
// Fail-soft BY CONTRACT (the desk's intake rule): if filing fails,
// the store row and the CRM records still stand — a lost filing,
// never a lost message.
// ---------------------------------------------------------------------------

export interface ContactDeskInput {
  name: string
  email: string
  subject?: string | null
  message: string
}

export interface ContactDeskResult {
  ticketId: string
  ticketRef: string
}

/** A pg-client-shaped runner for the desk leg (withPg pool by
 *  default; injectable, same contract as the feedback pattern). */
export type DeskRunner = <T>(fn: (client: any) => Promise<T>) => Promise<T | null>

export async function fileContactToDesk(
  input: ContactDeskInput,
  runDesk: DeskRunner = withPg as DeskRunner,
): Promise<ContactDeskResult | null> {
  const tenantId = ADMIN_TENANT_ID()
  try {
    const filed = await runDesk(async (client) => {
      const ticket = await createTicket(client, tenantId, {
        requesterType: "external",
        requesterName: input.name,
        requesterEmail: input.email,
        subject: input.subject?.trim() || subjectFromText(input.message),
        category: "contact",
        priority: "normal",
        // crm_conversations.channel vocabulary has no 'web' — the
        // desk's web intakes ride 'chat' (its default), as feedback's do.
        channel: "chat",
        metadata: { intake: "contact_form" },
      })
      await appendTicketMessage(client, tenantId, ticket, {
        // crm_messages.channel carries the precise 'web_form' value.
        channel: "web_form",
        direction: "inbound",
        status: "received",
        body: input.message,
        fromAddress: input.email,
      })
      return ticket
    })
    return filed ? { ticketId: filed.id, ticketRef: filed.ticketRef } : null
  } catch (e) {
    console.error("[contact-desk] desk filing failed (store row stands):", (e as Error).message)
    return null
  }
}
