---
number: "1.2.24"
title: "API Troubleshooting"
slug: "api-troubleshooting"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-24-troubleshooting.md"
---

# API Troubleshooting

Integrations fail, and the difference between a good integration and a painful one is how fast you go from symptom to cause. This guide is the field manual: the failures integrators actually hit on this platform, what each one means, and what to do, in the order to check them. Read it once now so you recognize the failures later, at 2 a.m.

## 401: invalid API key

The response says the key is invalid. Work through these checks in order:

1. **Check the key for corruption before anything else.** A single altered character produces exactly the same `401` as a revoked key. The classic cause on this platform: the credential file was saved with markdown-escaped underscores (`\_` instead of `_`), silently corrupting every key. If your key came from a document, a chat message, or a copy-paste, inspect it character by character.
2. **Then check revocation and environment mismatch** — a sandbox key presented against production fails the same way.
3. **Never "fix" a `401` by retrying.** It will not start working on the tenth attempt.

## Empty results that should have rows

The `repo` helper in `src/lib/repo.ts` and `src/lib/supabase.ts` both degrade to empty results when the Supabase keys are not set: the client is built against placeholder values and reads return nothing, so the site still renders. "The API returned nothing" sometimes means "the key is missing," not "the table is empty." Check the environment before you check the database. The same applies to `TENANT_ID()`: it falls back to the marketplace tenant when `SUPABASE_TENANT_ID` is unset, so if your franchise queries return the wrong tenant's data — or nothing — the environment variable is the first suspect.

## 404 with PGRST205: table not in schema cache

You asked for a table or column that does not exist. The real example: `Could not find the table 'public.commerce_inventory' in the schema cache` — that table does not exist; inventory lives in variant attributes, see Inventory (§1.2.5). This is a schema problem, not a transient error: do not retry; fix the request. The usual causes are querying a table from the wrong era — the flat `products` table versus the enterprise `erp_products`; know which one your path reads, see Catalog (§1.2.4) — or querying a table that does not exist yet.

## The TEXT money trap

`commerce_orders.subtotal`, `total_amount`, and `commerce_order_items.unit_price` are TEXT, with values like `"$25.27"`. `Number("$25.27")` is `NaN`, and `SUM()` on the raw column is meaningless. The codebase's `parseMoney` in `src/lib/orders/lifecycle.ts` strips non-numerics first — copy it. If your revenue report shows zero or NaN, you did not parse; the data is fine.

## Never cast order IDs to UUID

`commerce_orders.id` is TEXT — a mix of UUIDs and slugs. `WHERE id::uuid = ...` fails on the slug rows. The lifecycle module always compares `o.id::text`. Copy the pattern.

## The plain-string address

`shipping_address` is usually a plain string such as `"1486 Charles St · Memphis, TN 38141"`, not JSON. `JSON.parse` on it throws. `parseShipTo` in `lifecycle.ts` handles both shapes and returns null instead of guessing, and the codebase's rule stands: a label must never be bought on a guessed address. If your label integration throws on addresses, you are parsing by hand instead of using the helper.

## The fulfillment-events quirk

Querying `commerce_fulfillment_events` for a commerce order by `order_id` returns nothing: the column references `erp_orders`, and commerce events store `order_id` as NULL with the real ID in `payload.commerce_order_id`. Use `logOrderEvent`'s convention, or you will conclude — wrongly — that no events exist.

## Checkout failures, in order

- `400 productId required` — you sent an empty body.
- `400 "This product is not available for online purchase yet"` — the product has no `stripePriceId`. The catalog row exists but was never linked to a Stripe Price; the October re-sync covered enterprise products, and legacy rows may still be missing theirs.
- `503 "Payments are not configured yet"` — `STRIPE_SECRET_KEY` is not set in the environment.
- `500` — read the server log; the route logs `[checkout]` with the error.

## Card payments failing at the register

- `503 stripe_not_configured` — Stripe is not set up for this register. The message tells you what still works: cash, check, gift card, and manual card record.
- A card declines: do not keep retrying the same card on the same reader. Three rapid declines can trigger the customer's bank to lock the card.
- "Reader not found" with a healthy-looking reader light is almost always the Bluetooth or USB connection dropping. Re-pair before you suspect hardware.

## Webhook deliveries failing (Stripe to platform)

Check in this order:

1. Is the webhook secret correct? `constructEvent` fails closed on a bad secret — it throws; it does not process.
2. Is the route reading the raw body? Parsing to JSON first breaks the signature.
3. Are the handlers throwing on an unhandled `metadata.type`? The router switches on `session.metadata.type`; a new flow with an unrecognized type falls through silently, so verify that your session actually carried the metadata you think it did.

## Sync and feed issues

The feed is not being read, or products are not updating. Check:

1. Is the endpoint returning `200` with the full feed in reasonable time? Timeouts read as failures.
2. Did your product IDs change? Changed IDs mean every product looks new — duplicates and orphaned history.
3. Are you answering `429` with `Retry-After` when throttled? Explicit beats ambiguous.
4. Are your rows actually changing, or just churning cosmetically? Whitespace changes defeat the comparison hash and waste the sync budget.

The sync compares before it writes: if nothing changed, nothing happens — and that is correct behavior, not a defect.

## Orders stuck

- **Stuck in `PAYMENT_PENDING`:** the payment signal never arrived. Check the Stripe dashboard for the Checkout Session state before assuming the platform dropped it. The usual causes: the customer abandoned the Stripe page, or the webhook endpoint failed and Stripe is retrying.
- **Stuck paid-and-unfulfilled:** the supplier split failed. Check for the `commerce_supplier_orders` row; if it is missing, `createSupplierOrders` threw — its caller catches and logs `[stripe/webhook] supplier order queue failed`. Re-run the split; the `ON CONFLICT DO NOTHING` makes it safe.

## Stale or wrong prices

Price is stored, never computed — see Pricing (§1.2.10). Debug from the price row: read `commerce_prices` for the catalog item and establish what was written, when, and by which writer. The common causes:

- A cost change not yet recomputed — the pipeline runs on cadence, not instantly.
- A `manual_override` holding an old price — the pipeline correctly skips flagged rows.
- Duplicate current price rows from overlapping writers — take the latest; the duplicates are a cleanup task.

Never "fix" a wrong price by computing one at read time. Write the correction through the idempotent writer.

## The general method

1. Reproduce with the narrowest request.
2. Read the exact error — codes and messages, not summaries.
3. Check your side first: credentials, request shape, schema names, and the era of the table you are reading.
4. Then check the platform's status.
5. Then contact support with the key's last four characters, the exact request, the exact response, and a timestamp.

Most integration failures are credential corruption, schema-era mismatches, or the TEXT money columns — in that order. The exotic causes are rare; check the common ones first, every time.

Support: support@aapawz.com.
