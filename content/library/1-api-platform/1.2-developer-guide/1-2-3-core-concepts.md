---
number: "1.2.3"
title: "Core Concepts"
slug: "core-concepts"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-3-core-concepts.md"
---

# Core Concepts

This guide is the shared vocabulary the other developer guides assume: the commerce path, identifiers, pagination, idempotency, errors, rate limits, and versioning. Learn it before you touch a table.

## The commerce path

Supplier feed → staging and normalization → `erp_products` → `erp_product_variants` → `erp_product_skus` → `commerce_catalog_items` (with media and prices) → storefront → cart and order → supplier fulfillment → Stripe → accounting.

One family is one `erp_products` row; variants are separate SKUs; the same product from two suppliers is one product with two supply sources, not two products. The enterprise tables are the standard. The old flat tables (`products`, `product_variants`, `product_media`, `product_nodes`) are legacy — never document or build against them as current.

One complication to know: the deployed shop checkout at `src/app/api/checkout/route.ts` still reads the legacy `commerce_products` table (via `repo.get("products", ...)`) and keys off `product.stripePriceId`. That is the deployed behavior; the enterprise path is the standard direction. Do not silently pick one — an integration you build new reads the enterprise tables.

## Data shapes that will surprise you

The codebase's own comments in `src/lib/orders/lifecycle.ts` warn about these, and they contradict what you would assume:

- `commerce_orders.id` is TEXT — mixed UUIDs and slugs — so never cast it to `::uuid`.
- Money columns (`subtotal`, `total_amount`, `commerce_order_items.unit_price`) are TEXT like `"$25.27"` — parse them with the `parseMoney` helper (strip non-numerics, then `Number()`); do not call `Number()` directly.
- `shipping_address` is usually a plain string (`"1486 Charles St · Memphis, TN 38141"`, the shop checkout format) and only sometimes a JSON object. `parseShipTo` in `lifecycle.ts` handles both, and returns null rather than guessing when no ZIP is recoverable. A label must never be bought on a guessed address — that is the codebase's rule, and it should be yours.
- `commerce_orders.customer_id` is the shop customer id (`customers.id`); the CRM twin is `crm_customers`, linked by `source_customer_id`.
- `commerce_fulfillment_events.order_id` references `erp_orders` — commerce order events store `order_id` as NULL and put the real id in the payload (`logOrderEvent` does this; it is the pattern the shipping routes already use).

The schema grew across eras. The guides tell you which era each table belongs to.

## Objects and identifiers

Every record carries `tenant_id`, and row-level security enforces that a credential sees only its own tenant's rows. Server code gets the tenant from `TENANT_ID()` in `src/lib/crm/enterprise.ts` — the `SUPABASE_TENANT_ID` environment variable first, the marketplace tenant `b2a3b20c-9816-5518-92db-f9395c063acd` as fallback.

External identifiers ride alongside the UUID: `stripe_product_id` and `stripe_price_id` in product metadata, `stripe_checkout_id` and `stripe_payment_intent_id` on orders, supplier product IDs on ERP products, carrier tracking numbers on orders. Treat the Platform UUID as the primary identifier inside your integration and keep external IDs as attributes — when a supplier changes their product ID scheme (and they will), your joins do not break. Identifiers are opaque: never parse meaning out of a UUID.

## Pagination and filtering

PostgREST collections paginate with `limit` and `offset`; the edge functions use their own paging (`api-plp` runs 24 per page). Always page with a stable `order` — rows inserted mid-page otherwise cause skips or duplicates.

Filter server-side with the query parameters (`eq`, `neq`, `gt`, `lt`, `like`, `in`): `is_sellable=eq.true&is_active=eq.true` is "everything a customer can buy right now." Pulling ten thousand rows to filter in your application is the most common performance failure in new integrations, and it is the one the rate limiter notices first. For bulk replication, use the feed path (see Feeds and Bulk Data (§1.2.17)), not pagination.

## Idempotency

Idempotency is a table, not a convention. The POS writer in `src/lib/enterprise/pos.ts` implements it in full: `completePosSale` takes a client-generated `idempotencyKey` (a UUID), and before doing any work it checks `commerce_idempotency` for that key — `SELECT response_body ... WHERE idempotency_key = $1 AND tenant_id = $2 AND expires_at > now()`. Key found: return the cached response, do nothing else. Not found: run the whole sale inside one database transaction, then `INSERT INTO commerce_idempotency (tenant_id, idempotency_key, operation, request_hash, response_status, response_body, resource_type, resource_id, expires_at)`.

The supplier-order splitter does the same thing at the SQL level: `ON CONFLICT (order_id, supplier_id) DO NOTHING` — unique on (`order_id`, `supplier_id`), which makes webhook retries harmless (`src/lib/supplier-orders.ts`). And the Stripe webhook is built for redelivery: `handleCheckoutCompleted` is idempotent on `processor_transaction_id` (the Stripe payment intent id), so the same `checkout.session.completed` event arriving twice does not double-post the ledger.

Three different mechanisms, one rule: any request that changes state must be safe to retry. Generate idempotency keys as UUIDs, keep them at least 24 hours, and never reuse a key across different operations.

## Error shapes

PostgREST errors are JSON with a machine-readable code. The two you will meet first: `401` (bad credential — check for corruption before assuming revocation) and `404` with code `PGRST205` ("Could not find the table 'public.commerce_inventory' in the schema cache" is the real example — that table does not exist; do not retry, fix the request).

The application's own routes return plain `{ error: "..." }` JSON with HTTP status codes: `400` for bad input (`productId required`; "This product is not available for online purchase yet" when there is no `stripePriceId`), `503` when Stripe is not configured ("Payments are not configured yet. Set STRIPE_SECRET_KEY in .env"), and `500` for the rest. A `4xx` means your request is wrong — fix it. A `5xx` means retry with backoff and an idempotency key.

## Rate limits and quotas

Per-credential, per-domain limits apply, answered with `429` and a `Retry-After` header. Honor the header with exponential backoff and jitter. Your use of the API, including rate-limit compliance, is governed by the Developer API Terms (§2.7.2).

The codebase already models the right behavior in the feed sync: a supplier that answers `429` is marked rate-limited for thirty minutes while the other lanes keep moving. Design your integration the same way — back off the hot domain, keep the others moving. If you are hitting `429` in steady state, you are polling where you should be subscribed (see Webhooks (§1.2.16)) or exporting where you should be fed (see Feeds and Bulk Data (§1.2.17)).

## Versioning and deprecation

Versions are explicit and pinned — never "latest." Breaking changes ship as new versions with migration guides. Deprecations come with timelines measured in months and keep working through the window. Handle deprecation warnings as alerts, not noise.
