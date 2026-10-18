---
number: "1.2.23"
title: "Email Architecture"
slug: "email-architecture"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-23-email-architecture.md"
---

# Email Architecture

Email is the platform's paper trail and its relationship channel: order confirmations, shipping notifications, refund receipts, booking reminders, rebooking prompts, marketing campaigns, and salon alerts. The system treats email as infrastructure with deliverability, consent, and audit requirements — not as a function call that sends a string. Transactional email is sent through the Company's configured email service, using the Company's templates. Authentication email — sign-in and account recovery — is separate: it is sent by the account system, not through this service or these templates, and integrations never send it. Read `sendEmail` in `src/lib/email.ts` and the system is concrete.

## The sending path

`sendEmail(opts)` takes `to`, `template`, `subject`, `html`, the optional `customerId`, related-entity links (`relatedBookingId`, `relatedInvoiceId`, `relatedOrderId`), an optional `tenantId`, and `attachments`. A send proceeds in this order:

1. **Write the audit row.** The send first writes to `email_messages` with status `QUEUED`. The tenant is resolved first, always, because the audit tables carry `tenant_id` as NOT NULL; without it, the audit row silently never lands.
2. **Write the in-app copy.** For customer-facing templates, the send also writes to `customer_notifications` — the notification bell in the customer portal. This write is fire-and-forget and happens even when the email itself later fails; that is when the in-app copy matters most.
3. **Resolve the sending configuration.** The platform resolves the tenant's configured sending settings — the franchise tenant's own sending domain and configuration, or the platform's — through `getEmailProviderSettings`. Templates are shared and brand-controlled either way.
4. **Send.** The message goes out through the Company's configured email service, from the platform's verified domains. Your integration never sends from a personal mail server or an unverified domain.
5. **Close the audit row.** The row is updated to sent, or to `FAILED` with the error message. If no sending configuration exists for the tenant, the failure message tells you where to fix it: Admin → Settings → Email.

## Templates

Every email the platform sends is a template in `src/lib/email/templates/`, organized by domain — accounts, appointments, auth, commerce, gift-cards, internal, invoices, learning, marketing, reminders, support — never a hand-built string.

- The template functions own the branding, through the design system in `src/lib/email/design.ts` (`frame`, `h1`, `p`, `detailsCard`, `pawDivider`), the layout, and the legal footer. The caller supplies the variables.
- The send functions in `email.ts` are the catalog: `sendOrderReceipt` (item lines, totals, ship-to — never a plain-text box), `sendPaymentReceipt`, `sendBookingConfirmation`, `sendAppointmentReminder`, `sendAppointmentCanceled`, `sendAppointmentRescheduled`, `sendMembershipActive`, `sendSubscriptionAlert`, `sendAbandonedBooking`, `sendPortalInvite`, `sendEnrollmentWelcome`, `sendClassReminder`, `sendCompletionCongratulations`, and more.
- The booking-confirmed email carries a `.ics` attachment so calendar applications recognize the appointment as a calendar event. That is the standard the template library operates at.
- If your integration needs a new email, propose the template — subject, variables, trigger — and the platform owns the design. Do not compose your own branded mail.

## Triggers

Transactional emails fire on platform events. The trigger is the event, not your integration's guess.

1. The Stripe webhook is the trigger source for money emails: `handleCheckoutCompleted` sends the order receipt, `fulfillOrderFromSession` sends the payment receipt, and the bath-club branch sends the member welcome plus the salon signup alert — every subscription event lands in the inbox.
2. Booking payments trigger the confirmation through `applyBookingPayment`.
3. Never trigger a transactional email from a poll loop or a scheduled job that re-checks state. You will send duplicates, and a customer who gets three "your order shipped" emails stops trusting the first one.

## Multi-tenant sending

The `tenantId` option is the franchise story: a franchise tenant's emails go out under its own configured sending domain, with the shared brand-controlled templates. `getEmailProviderSettings` handles the resolution; your integration just passes the tenant. Internal salon alerts carry no `customerId`, so they never appear in the customer's notification bell — the code is deliberate about which direction each message faces.

## Consent and deliverability

- Marketing email requires opt-in — explicit, recorded, revocable — and every marketing email carries a one-click unsubscribe that actually works.
- Transactional email does not require opt-in; the customer needs their receipt. It still honors the channel: no marketing content is added to the order confirmation.
- If your integration's emails start bouncing — bad addresses from a careless import — the sending reputation suffers for everyone. Validate addresses before you send, and suppress hard bounces permanently.

## The audit trail

Every send lands in `email_messages`: recipient, template, subject, body, the status progression (`QUEUED` → `SENDING` → sent or `FAILED`, with `errorMessage`), the related entity links, and the tenant. "Did the customer get the shipping notification?" is a one-query answer — support asks it daily, and disputes turn on it. Retention follows the data policy: logs age out on schedule, and deletion requests cover the email log like every other customer-data store.

## What to build

- **Notifications:** subscribe to the event — see Webhooks (§1.2.16) — supply the variables, let the template own the words, and pass the `customerId` so the in-app copy lands in the portal bell.
- **Campaigns:** segments from consented data, templates from the library, attribution back to orders.
- **Support tooling:** `email_messages` is your first stop for "did they get the email."

Email is infrastructure: unglamorous, reliable, and exactly as trustworthy as its audit trail.

Questions about email integration: support@aapawz.com.
