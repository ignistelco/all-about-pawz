---
number: "3.9.18"
title: "Support and Notifications"
slug: "support-and-notifications"
audience: "admin"
template: "B"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "3-help-portals/3.9-admin-portal/3-9-18-support-notifications.md"
---

# Support and Notifications

This page covers the support desk at `/admin/messages` and the notifications system. The support desk is a ticket queue you work; notifications are automated messages the Platform sends when events occur. The two fail in ways that look like each other, so this page also states how to tell a queue failure from a notification failure.

## Before you begin

- Required permission: the support module grant — read level to view the queue, write level to reply and change ticket status.
- Before your first reply, establish which reply type is public and which is internal in the ticket view, and confirm it each time you reply. See the warning under Working a ticket.

## The support desk

The messages surface is a ticket queue, not a chat window and not an inbox. Its functions are:

- **List** — the queue itself, with filters. Work it oldest first within each priority. Working newest first is how a queue accumulates a permanent residue of difficult tickets everyone avoids.
- **Detail** — the full ticket: who raised it, the subject, the history, and prior replies. Read the history before replying. The most common support failure is answering the question the ticket appears to ask, when the history shows that question was already answered.
- **Reply** — a response recorded as either a public reply or an internal note.
- **Update** — status, assignment, and priority changes.
- **Remind** — a prompt on a stalled ticket. Use it for tickets waiting on someone else — a seller who has not responded, a buyer who has not supplied a photograph. A ticket waiting on you does not need a reminder; it needs you.

## Working a ticket

1. On arrival, assign every ticket a priority, an owner, and a category — for example billing, order status, enforcement, technical, or account access. Adopt a fixed set of categories and use it consistently; uncategorized tickets cannot be reported on, and unreported work is invisible work.
2. Read the full history in the detail view.
3. Select the reply type deliberately — public reply or internal note — and confirm the selection before sending.

> [!WARNING]
> Posting an internal note as a public reply is a confidentiality breach: internal notes may contain enforcement reasoning, fraud suspicions, or another customer's details. Confirm the reply type on every reply, not only your first.

4. Reply, then set the status and owner to reflect what happens next.
5. When the matter is resolved, close the ticket with a resolution note stating what was done. "Resolved" alone is not a note. Resolution notes are what the next person handling the same problem will learn from, and an open but resolved ticket distorts every measure the queue produces.

## Tickets that are not ordinary support

- **Enforcement matters.** A seller writing about a suspension is raising the beginning of, or a matter parallel to, the appeals process; see Appeals Queue (§3.9.7). Do not close an enforcement complaint with a support reply alone. Link the ticket to the violation or appeal record and make sure the formal process runs. Telling a suspended seller "we are looking into it" while no appeal is on record is a failure of process.
- **Fraud signals.** Read the queue for patterns, not only for tickets. A sudden cluster of "charged twice" reports indicates a payments defect. A wave of "my order never arrived" from one supplier indicates a fulfillment failure. A report that bank details were changed without the seller's knowledge is a security incident; see Payouts Oversight (§3.9.11). The pattern is often more important than any single ticket in it.

## Notifications

Notifications are the Platform's automated outbound messages: order confirmations, shipping updates, appointment reminders, enforcement notices, and password resets. Unlike a support reply, a notification is triggered, not written. It fires when its event occurs and uses template content; see the email section of System Settings (§3.9.14).

Your responsibilities for notifications are configuration and verification:

1. **Know what triggers each notification.** Every automated message the Platform sends should map to a triggering event. A notification you cannot name a trigger for is an uncontrolled notification; establish its trigger or escalate it.
2. **Verify the templates exist and are active.** A status change whose notice template is inactive or broken produces no message, and the action becomes a silent one. After any enforcement action, confirm the affected party was actually notified — check the notification record, not only the workflow. See Policy Enforcement (§3.9.6).
3. **Do not substitute notifications for the support desk.** A buyer with a problem that does not fit a template needs a human reply. Templates answer the common cases; the queue handles the rest.

## Telling the two failures apart

When a user says they never received a message, establish which system was supposed to send it:

1. Check the notification record for the message. If it was sent, the failure is in delivery — a spam folder or a wrong address on file.
2. If no notification was sent, the failure is in the trigger or the template.
3. If the user is waiting for a reply rather than an automated message, check the ticket. The reply may be sitting in the queue unposted, or posted as an internal note the user cannot see.

For a growing queue, establish the cause before asking for more staff. Either volume rose — a campaign, an outage, a policy change driving contacts — or throughput fell: too few staff, tickets stalled on one owner, or a broken triage step. Arrival rate, resolution rate, and the age distribution of open tickets distinguish the two.

## Related pages

- Policy Enforcement (§3.9.6)
- Appeals Queue (§3.9.7)
- System Settings (§3.9.14)
- Orders Management (§3.9.9)

> [!CONTACT]
> Support queue and notification problems: support@aapawz.com.
