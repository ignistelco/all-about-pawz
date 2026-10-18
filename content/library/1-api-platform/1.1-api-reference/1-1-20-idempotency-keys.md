---
number: "1.1.20"
title: "Idempotency Keys"
slug: "idempotency-keys"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-20-idempotency-keys.md"
---

# Idempotency Keys

This document covers how idempotency works on the Platform. Every mutating operation that can be retried (order create, payment post, refund issue, stock movement, supplier submission, POS sale, label purchase) must be idempotent: sending the same request twice has the effect of sending it once. The Platform implements that in five places, by five different mechanisms. There is no single global idempotency mechanism and no enforcing middleware for an `Idempotency-Key` request header — know which mechanism guards the operation you are calling.

## 1. POS sales: `commerce_idempotency`

`src/lib/enterprise/pos.ts` → `completePosSale(input)` implements the client-key pattern end to end:

- The caller supplies `input.idempotencyKey` (a UUID generated at the start of the cashier's action).
- Before executing, the sale transaction reads `public.commerce_idempotency` for `(tenant_id, idempotency_key)` with `expires_at > now()`. On a hit, it parses `response_body` (jsonb) and returns the cached result directly — the sale is never re-executed.
- Inside the transaction, after the journal balances, it inserts the cache row:

```sql
INSERT INTO public.commerce_idempotency
  (tenant_id, idempotency_key, operation, request_hash,
   response_status, response_body, resource_type, resource_id, expires_at)
VALUES ($1, $2, 'pos_sale', $3, 200, $4, 'sale', $5, now() + interval '24 hours')
```

- `request_hash` here is a 500-char summary of `{ lines: count, payments: count }` — a coarse fingerprint, not a full-body hash. The replay returns the cached receipt result minus `receiptRaw`.
- The cached response lives 24 hours; expired keys are eligible for reuse.

Table shape: `id`, `tenant_id`, `idempotency_key` (client-supplied, unique per tenant), `operation` text, `request_hash` text, `response_status` integer, `response_body` jsonb, `resource_type` text, `resource_id` uuid, `created_at`, `expires_at`.

## 2. Stripe webhook: idempotent on `processor_transaction_id`

`src/app/api/stripe/webhook/route.ts` → `mirrorToCommercePayments` keeps the admin Payments UI in sync with the Stripe ledger. The mirror is idempotent on the Stripe payment-intent id:

1. If a `commerce_payments` row already exists with `processor_transaction_id = <pi_...>`, the mirror is a no-op. Redelivered `checkout.session.completed` events cannot double-count the payment.
2. If the booking or shop flow pre-created a `PENDING` row keyed by Stripe session id (`external_reference`), the mirror promotes it to `succeeded` with the payment-intent id instead of inserting a duplicate.
3. Otherwise it inserts a fresh `succeeded` row with a generated `payment_number` (`PAY-<last-10-digits-of-epoch>-<3 random chars>`, for example `PAY-1760412345-x7k`).

A mirror failure never blocks the webhook — the payment is already recorded in `payment_transactions` (the unified ledger); the mirror is a read convenience for `/admin/payments`.

## 3. Accounting RPC: `p_idempotency_key` on `acct_post_journal`

The GL posting function takes an optional `p_idempotency_key text`. When supplied, it checks `acct_journal_batches` for `(tenant_id, idempotency_key)` and returns the existing batch id instead of posting again. Batch numbers themselves are timestamped (`B-YYYYMMDDHH24MISSMS`), so the idempotency check is what prevents a retried journal from double-posting, not the batch number.

## 4. USPS labels: `X-Idempotency-Key` to the carrier

`src/lib/shipping/usps-client.ts` generates `crypto.randomUUID()` per label purchase and sends it as the `X-Idempotency-Key` header on `POST /labels/v3/labels`. This protects against paying the carrier twice for the same parcel. The key is per-attempt, not per-parcel — a deliberate retry generates a new key, which is correct because a retry after a network failure genuinely does not know whether the label was created. Carrier-side idempotency covers the cases where USPS saw the request.

## 5. Event tables: dedupe columns

- `support_ticket_events.idempotency_key` (added by `supabase/migrations/20261031_support_events_access.sql`, with a partial unique index where the key is not null): event producers can stamp a key and the insert dedupes.
- `commerce_webhook_events.external_event_id`: the dedupe column for provider webhooks (see Webhook Event Schemas (§1.1.15)).
- `erp_idempotency_keys` and `crm_idempotency_keys` exist in the schema (`id`, `tenant_id`, `idempotency_key`, `operation`, `response_status`, `response_body`, `created_at`, `expires_at` — note: no `request_hash`, no `resource_*` columns; store the resource reference inside `response_body`). The live `apply_stock_movement` signature carries no idempotency argument today.

## Failure modes

**The POS check-then-insert race.** `completePosSale` does the idempotency `SELECT` before `BEGIN`. Two identical submissions arriving simultaneously can both miss the cache, both execute the full sale, and then one of the cache `INSERT`s hits the `UNIQUE (tenant_id, idempotency_key)` constraint — the sale already happened twice before the key had a chance to protect it. The table guarantees at most one cache row, not at most one sale. For a cashier double-click the race window is milliseconds and the unique constraint turns the second insert into a loud error rather than silent duplication; for an automated retry storm with tight timing, the protection is weaker than it looks.

**Expired keys replay.** `expires_at` is a soft boundary: after expiry, the same key executes again and overwrites the row. A POS key reused after 24 hours is a new sale by design — make sure your client is not recycling keys across business days.

**The coarse `request_hash` can replay wrong.** The POS hash is `{ lines: count, payments: count }` — two different baskets with the same line count and payment count share a hash. The code replays on key hit without comparing hashes, so the fingerprint does not affect the outcome today. In practice the key is generated per cashier action and collisions require key reuse across different baskets, which is a client bug — but the code does not catch it.

**Webhook mirror races.** `mirrorToCommercePayments` checks for an existing `processor_transaction_id` row before inserting. Two deliveries of the same event processed concurrently can both pass the check and insert duplicates. The platform treats the mirror as a read convenience (the ledger in `payment_transactions` is the source of truth), so a duplicate mirror row is cosmetic — but do not build reconciliation logic that assumes the mirror is unique.

## What does not exist: the header convention

No middleware, route, or edge function in this repository reads an `Idempotency-Key` header. Specifically:

- `POST /api/shop/checkout` implements no client-key idempotency. Its duplicate protection is different: the Stripe Checkout Session is created once per POST, and the commerce order row is written before the Stripe call with `status='pending'`, `payment_status='unpaid'`. A double-POST creates a second `commerce_orders` row (the webhook then only pays the one whose Stripe session completes — see Orders Endpoints (§1.1.5) and Payments Endpoints (§1.1.8)). If your client retries checkout, it must resolve the existing pending order itself rather than relying on a key the route ignores.
- Retrying with the same header on any route today is a no-op — the header is unread.

## Rules

1. Generate the key at the start of the user action (form render), not at submit time — regenerating on retry defeats the mechanism.
2. The key scopes to (`tenant_id`, `operation`) — the same UUID in two tenants or two operations is not a collision.
3. Never reuse a key across different request bodies. A new body means a new key. (POS uses a coarse request fingerprint; it does not return `409` on mismatch — it replays on key hit regardless.)
4. For operations without a real mechanism (shop checkout today), design the retry path around the resource: re-read the pending order, promote it, do not resend blindly.
