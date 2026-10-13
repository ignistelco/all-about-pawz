// Support Desk notification legs — the email suite wired to the ticket
// lifecycle (received / reply / reminder / resolved). Every send is
// best-effort: delivery failure is reported in the return value and
// NEVER fails the ticket action that triggered it (the pickup-email
// pattern). Email subjects carry the human ticket reference [SUP-n] —
// the conventional threading key.

import { sendEmail } from "@/lib/email"
import { BRAND } from "@/lib/email/design"
import {
  supportTicketReceivedHtml,
  supportAgentReplyHtml,
  supportReminderHtml,
  supportResolvedHtml,
} from "@/lib/email/templates/support"
import type { SupportTicket } from "./tickets"

export function supportViewUrl(ticket: SupportTicket): string {
  switch (ticket.requesterType) {
    case "employee":
    case "franchise":
      return `${BRAND.url}/employee/messages`
    case "seller":
      return `${BRAND.url}/seller/communication/support`
    default:
      return `${BRAND.url}/customer/support`
  }
}

function base(ticket: SupportTicket) {
  return {
    firstName: ticket.requesterName?.split(/\s+/)[0] || undefined,
    ticketRef: ticket.ticketRef,
    subject: ticket.subject,
    viewUrl: supportViewUrl(ticket),
  }
}

async function send(ticket: SupportTicket, template: string, subject: string, html: string): Promise<boolean> {
  if (!ticket.requesterEmail) return false
  const r = await sendEmail({
    to: ticket.requesterEmail,
    template,
    subject,
    html,
    tenantId: ticket.tenantId,
  }).catch(() => null)
  return !!r?.ok
}

/** (i) Ticket received confirmation — fired on ticket creation. */
export async function notifyTicketReceived(ticket: SupportTicket): Promise<boolean> {
  return send(
    ticket, "support_ticket_received",
    `We got your message [${ticket.ticketRef}]`,
    supportTicketReceivedHtml(base(ticket)),
  )
}

/** (ii) Agent reply notification — fired from the desk reply action. */
export async function notifyTicketReply(ticket: SupportTicket, replyText: string): Promise<boolean> {
  return send(
    ticket, "support_agent_reply",
    `Re: ${ticket.subject} [${ticket.ticketRef}]`,
    supportAgentReplyHtml({ ...base(ticket), replyText }),
  )
}

/** (iii) Reminder — fired from the desk 'Send reminder' action. */
export async function notifyTicketReminder(ticket: SupportTicket): Promise<boolean> {
  return send(
    ticket, "support_reminder",
    `Reminder: we're waiting to hear from you [${ticket.ticketRef}]`,
    supportReminderHtml(base(ticket)),
  )
}

/** (iv) Resolved/closed with the thank-you — fired on the transition. */
export async function notifyTicketResolved(
  ticket: SupportTicket, outcome: "resolved" | "closed",
): Promise<boolean> {
  return send(
    ticket, "support_resolved",
    `Your ticket is ${outcome} [${ticket.ticketRef}] — thank you`,
    supportResolvedHtml({ ...base(ticket), outcome }),
  )
}
