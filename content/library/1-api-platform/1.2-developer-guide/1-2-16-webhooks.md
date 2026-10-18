---
number: "1.2.16"
title: "Webhooks"
slug: "webhooks"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-16-webhooks.md"
---

# Webhooks

This guide covers both directions of webhook traffic: how the platform receives webhooks from Stripe, which is the reference pattern your own receiver should copy, and the delivery contract for events the platform sends to your integration — endpoint registration, signature verification, retries, and idempotent handling.

## How the platform receives Stripe webhooks

Read `src/app/api/stripe/webhook/route.ts` for the reference implementation.

1. The route reads the raw body — not parsed JSON. Signature verification needs the exact bytes received.
2. It pulls the signature header and calls `stripe.webhooks.constructEvent(rawBody, sig, webhookSecret)`. No signature, no processing. A failed verification returns `400`; it is not retried into success.
3. It routes on `event.type`:
   - `checkout.session.completed` → `handleCheckoutCompleted`
   - `payment_intent.succeeded` → `handlePaymentIntentSucceeded`
   - `charge.refunded` → `handleChargeRefunded`
   - `invoice.paid` → `handleInvoicePaid`
   - `account.updated` → `syncTenantStripeAccountByStripeId`
   - plus the subscription handlers.
4. Every handler is idempotent. The checkout handler keys on `processor_transaction_id`; the gift-card issuer is idempotent per session id; perks post idempotently on source plus `source_id`.
5. Every pipeline step is independently guarded, so a failed receipt email never blocks the supplier split or the general ledger posting.

Build your receiver the same way: verify, route, handle idempotently, and never let one failed step stop the rest.

## The outbound delivery contract

When the platform delivers events to your integration, the contract is:

1. Register one HTTPS endpoint URL per event group. HTTPS only.
2. Deliveries are HTTPS POST requests with a JSON body to your registered endpoint.
3. Event types follow the domain vocabulary: `order.paid`, `fulfillment.shipped`, `refund.issued`, `seller.standing_changed`, `dispute.escalated`.
4. The body carries the object's current state plus the change — the object's ID, its new status, its previous status, and a timestamp — so the receiver can act without a follow-up read in the common case.
5. Events are facts about the past, not instructions. `order.paid` means the payment succeeded; it does not mean "fulfill this."
6. Events are ordered per object, not globally across objects. Do not build logic that assumes cross-object ordering.

## Verify every delivery

Build signature verification into your receiver from the first version, before registration opens to you.

1. Every delivery carries an HMAC-SHA256 signature of the raw request body in the headers, computed with your endpoint's unique signing secret, plus a timestamp.
2. Recompute the signature over the exact bytes received and compare in constant time — not string equality. Reject mismatches with `401`.
3. Check the timestamp as well: reject deliveries older than a few minutes to close the replay window.
4. An unverified webhook endpoint is a remote-control interface for anyone who discovers the URL.
5. When verification starts failing across the board, check for secret rotation before assuming the platform is broken. Rotation is the common cause; attack is the rare one.

## Delivery, retries, and acknowledgement

- Delivery is at-least-once: the platform retries until your endpoint acknowledges. Your receiver must be idempotent — the event ID is your idempotency key. Store processed IDs, skip duplicates, and never process the same event twice because it was delivered twice.
- Acknowledge fast: return `200` within seconds, and do the heavy work asynchronously.
- The retry schedule backs off — minutes, then hours, spanning roughly a day — then parks the event in a dead-letter record you can inspect and replay.
- A persistently failing endpoint is disabled automatically after the retry budget is exhausted. A dead endpoint silently dropping `refund.issued` events is worse than no endpoint at all.

## What to do while you wait for registration

If you are polling for order payment, fulfillment, or refund state, you are on the compatibility path. The events you need are the same state transitions visible in the platform's own webhook handler. Design your receiver to the contract above now — HTTPS endpoint, signature verification, fast `200`, asynchronous processing, idempotent by event ID — so that registration is a URL you supply, not a receiver you still have to build. Alert on delivery failures the way you alert on your own downtime.

Questions about webhooks: support@aapawz.com.
