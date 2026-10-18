---
number: "1.1.15"
title: "Webhook Event Schemas"
slug: "webhook-event-schemas"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-15-webhook-event-schemas.md"
---

# Webhook Event Schemas

## The inbound contract: `POST /api/stripe/webhook`

The route (`src/app/api/stripe/webhook/route.ts`, `runtime: "nodejs"`, `force-dynamic`) is the platform's real-time hub. Every Stripe event flows through it, and it fans out to the unified ledger, orders, inventory, CRM, fulfillment events, accounting, and email — then revalidates the customer portal, the admin panel, and the storefront paths so the new state renders immediately.

Access through the developer API is issued by the Company and is limited to manufacturer and supplier accounts, for importing, under the Developer Agreement (§2.7.1). Inbound webhooks are authenticated by signature verification, as stated below; no API key grants access to this route.

**Signature verification** is the first thing that happens, before the event is routed:

```ts
const sig = request.headers.get("stripe-signature")
const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET
if (sig && webhookSecret && stripe) {
  event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret)
} else if (process.env.NODE_ENV === "production") {
  return 400 { error: "Signature required" }
} else {
  event = JSON.parse(rawBody) // dev only, with a warning log
}
```

A failed `constructEvent` returns **400** `{ error: "Invalid signature" }`. In production, a missing signature or missing `STRIPE_WEBHOOK_SECRET` is a hard 400 — no unverified events are processed. In development only, the route parses the raw body directly and logs the skip. A handler that receives provider webhooks must copy this pattern: verify with the provider's SDK against the raw body (not the parsed JSON — re-serialization breaks signatures), reject loudly on failure, and keep the development bypass out of production.

**The response contract** is `{ processed: true, type: <event.type> }` on success, `{ error }` with 500 when a handler throws. An unhandled event type logs `unhandled event type: <type>` and still returns 200 — Stripe must not retry something the platform has no handler for.

**Deduplication and idempotency** — there is no receipt-log table write. `commerce_webhook_events` exists in the schema (`provider`, `external_event_id`, `event_type`, `payload`, `signature_valid`, `status`, `processed_at`, `error_message`) but the route never inserts into it, and it had zero rows at verification. An older description presenting `commerce_webhook_events` as the inbound receipt log is wrong. Instead:

- `payment_transactions` rows are **upserted** with `onConflict: "provider_transaction_id"` — the Stripe payment-intent (or charge, or invoice payment-intent) id is the deduplication key. Stripe retries the same event; the upsert collapses it.
- `mirrorToCommercePayments` is a no-op when a `commerce_payments` row with the same `processor_transaction_id` exists, and promotes pre-created PENDING rows (keyed by `external_reference` = the Stripe session id) instead of inserting duplicates. See Payments Endpoints (§1.1.8).
- Dispute ticket filing deduplicates on `support_tickets.metadata->>'stripe_dispute_id'`.
- Perks point posting is idempotent on (event, source_id).
- Gift-card issuance is idempotent per session id; `applyBookingPayment` and `finalizePendingCharge` carry their own claim logic for the booking and counter races.

The operational consequence: a crashed handler throws, the route returns 500, and Stripe retries — the second delivery replays through the same idempotent writes. A row "stuck in processing" is not a state this system has; the failure mode to watch is a handler that **succeeds partially** (for example, ledger written, general ledger failed) — the general ledger and email calls are individually try/catch'd and log, precisely so a downstream failure never returns a 500 from the webhook and triggers a redelivery storm.

## The actual event catalog

Eleven cases in the `switch`, enumerated from the code — this is the complete list of what the platform handles as of 2026-10-14:

**`checkout.session.completed`** — the money event. Branches on `metadata.type` first: `gift_card` → issue (idempotent per session); `shipping_club` → activate the `shipping_memberships` row keyed by session id; `bath_club_signup` → activate membership, post `subscription_purchased` perks, send member welcome + salon signup alert; `booking_payment`/`booking_deposit` → `applyBookingPayment` (idempotent booking flip); `card_payment` + `pending_charge_id` → `finalizePendingCharge`, ledger-only write, return early so revenue is not double-posted. Then the generic path: upsert the `payment_transactions` row (`transaction_type: 'payment'`, `status: 'completed'`, metadata with `stripe_session_id`, `flow_type`, `cart_items`), run the commerce-payments mirror, and for `metadata.flow_type === 'shop'` flip the order to `confirmed`/`paid`, decrement inventory from `metadata.cart_items`, fan out supplier orders, log the `payment_confirmed` fulfillment event, post perks, enroll the CRM contact, send the receipt, and post the general ledger entry. Non-shop sessions (bookings) get the ledger + general ledger treatment (deposit liability) without the shop branches. Payload fields the code reads: `metadata.{flow_type, type, commerceOrderId, orderId, customerId, bookingId, cart_items, deliveryMethod, customer_name, pending_charge_id, promoCode}`, `customer_details.email`, `amount_total`, `currency`, `payment_intent`, `total_details.amount_tax`.

**`payment_intent.succeeded`** — point-of-sale counter sales and manual/keyed payments. Upserts the ledger row, runs the mirror, enrolls the CRM contact. Two special shapes: `metadata.type === 'card_payment'` + `pending_charge_id` → finalize the pending charge first (the backstop for browser-closed finalizations; returns before the mirror because `completePosSale` already wrote the payment row); `metadata.flow_type === 'shop'` + `commerceOrderId` → the express-checkout shape, adapted into a session and routed through the full shop path. Fields read: `amount_received`, `currency`, `metadata.{customer_email, customer_id, bookingId, flow_type, commerceOrderId, type, pending_charge_id}`, `receipt_email`.

**`charge.refunded`** — writes a `payment_transactions` row with `transaction_type: 'refund'`, `status: 'completed'`, **negative** `amount` (-`amount_refunded` ÷ 100), `provider_transaction_id` = the charge's payment intent, metadata `{ charge_id, refund: true, original_amount }`. Note what it does *not* do: it does not write `commerce_refunds` — dashboard-initiated refunds land in the ledger only. Fields read: `amount_refunded`, `currency`, `payment_intent`, `id`.

**`invoice.paid`** — subscription renewals. Ledger upsert with `transaction_type: 'subscription_payment'` (keyed on the invoice's payment intent), mirror, CRM enrollment, Bath Club renewal perks (`subscription_renewed`) and the `subscriptions` period rollover (`current_period_start/end`, `visits_used` reset). Fields read: `amount_paid`, `customer_email`, `payment_intent`, `subscription`, `period_start/end`.

**`invoice.upcoming`** — log-only (`handleInvoiceUpcoming` writes a log line). The renewal-reminder backstop; no state changes.

**`customer.subscription.updated` / `customer.subscription.deleted`** — keeps the Free Shipping Club cache in step: `handleShippingClubSubscription` updates `shipping_memberships` (`status`, `current_period_end`) keyed by `stripe_subscription_id`, but only when `subscription.metadata.type === 'shipping_club'`. Deleted → `canceled`.

**`customer.updated`** — Stripe → CRM profile sync: `handleCustomerUpdated` updates `crm_customers` (`first_name`, `last_name`, `phone`) matched on `lower(email)`.

**`account.updated`** — Connect account lifecycle: `handleAccountUpdated` calls `syncTenantStripeAccountByStripeId` (`src/lib/stripe-connect.ts`), which updates `tenant_stripe_accounts` (`charges_enabled`, `payouts_enabled`, `onboarding_complete` = `details_submitted`) for the row matching `stripe_account_id`. This is how the admin Stripe page stays truthful about onboarding between visits. Table live, zero rows at verification.

**`charge.dispute.created`** — `fileDisputeTicket(event.data.object, stripe)` in `src/lib/support/webhook-intake.ts`. Files a Support Desk ticket: `category: 'payments'`, `priority: 'urgent'`, channel `other`, deduplicated on `metadata->>'stripe_dispute_id'`. The resolver chain (best-effort, failures do not block filing): dispute → `stripe.charges.retrieve(charge)` → `charge.customer` → `customers."stripeCustomerId"` → `crm_customers.source_customer_id`. Resolved disputes file with the customer attached; unresolved ones file as `external` with the Stripe ids in metadata. The ticket body carries amount, reason, status, and the evidence due-by date (`evidence_details.due_by`).

**`charge.dispute.closed`** — `noteDisputeClosed` finds the existing ticket by `stripe_dispute_id` and appends the outcome (`status`) as a message — never a new ticket.

## Outbound webhooks — the contract to build

No outbound delivery infrastructure exists in the repository or the schema: no subscription table, no signing-secret management, no delivery worker, no retry queue. If the platform needs to push events to partners (seller systems, 3PLs), the contract to build is the standard one stated here; it is not an available service, and until it is built partners poll the REST API:

- **Subscription.** A `webhook_subscriptions` table (`tenant_id`, `url`, `events[]`, secret returned once, never readable again).
- **Delivery.** `POST {url}` with `X-Pawz-Event`, `X-Pawz-Delivery` (uuid), `X-Pawz-Signature` (HMAC-SHA256 of the raw body), JSON body `{ id, type, created_at, tenant_id, data }`.
- **Retries.** Exponential backoff on non-2xx/timeout; dead-letter after the retry budget, failure recorded per delivery.
- **Intended event catalog.** `order.created`, `order.paid`, `order.shipped`, `order.delivered`, `order.cancelled`, `payment.succeeded`, `payment.failed`, `refund.issued`, `payout.sent`, `shipment.tracking_updated`.

The domain event tables that *do* exist — `commerce_order_events`, `commerce_fulfillment_events`, `commerce_return_events`, `commerce_inventory_events`, `commerce_subscription_events`, `erp_tracking_events`, `seller_order_events` — are internal append-only streams, not a delivery mechanism.

## Building on this

1. Verify signatures with the provider SDK against the **raw body**. Parse after verifying.
2. Make every handler idempotent on a provider-supplied key before anything else — upsert conflicts and deduplication lookups, not in-memory sets.
3. Keep notifying steps (email, perks, general ledger) inside individual try/catch blocks so a downstream failure degrades to a log line instead of a 500 that triggers redelivery.
4. Never process an event into a domain table and then fail the response — Stripe will redeliver and the writes must collapse.
5. If a new event type is added, add the case to the switch in `src/app/api/stripe/webhook/route.ts`, give it a ledger or event-table write with a conflict key, and update the catalog above.

Related: Orders Endpoints (§1.1.5), Fulfillment Endpoints (§1.1.6), Returns Endpoints (§1.1.7), Payments Endpoints (§1.1.8), Idempotency Keys (§1.1.20).
