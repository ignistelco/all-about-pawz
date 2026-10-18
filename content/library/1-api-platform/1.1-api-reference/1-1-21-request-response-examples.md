---
number: "1.1.21"
title: "Request and Response Examples"
slug: "request-and-response-examples"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-21-request-response-examples.md"
---

# Request and Response Examples

This document provides worked request and response examples for the Platform's main read and write paths. UUIDs, emails, and tokens in the examples are illustrative; response shapes and field names are as returned by the API.

Base for PostgREST: `https://qdgfkxbkqcnuhckhvhzd.supabase.co/rest/v1`. Headers on every call:

```
apikey: <key>
Authorization: Bearer <key-or-jwt>
Content-Type: application/json
```

The marketplace tenant is `b2a3b20c-9816-5518-92db-f9395c063acd`.

## Search the enterprise catalog

The storefront's search RPC — `search_query` is the only required argument (see the signature in OpenAPI Spec (§1.1.22)):

```
POST /rest/v1/rpc/search_enterprise_products
{
  "search_query": "dog bed",
  "result_limit": 1,
  "p_tenant_id": "b2a3b20c-9816-5518-92db-f9395c063acd"
}
→ 200
[
  {
    "product_id": "214f4e8d-20ef-4f63-a7e5-9c8274a9038b",
    "catalog_item_id": "c86dad6d-656d-4ae9-bf15-1997c98c513a",
    "name": "Aspen Orthopedic Plush/Jacquard Dog Bed Assorted 1ea/27 In X 36 in",
    "brand": "Aspen",
    "description": " Like their pet parents, dogs love a comfy place to rest their heads. …",
    "rank": 0.9
  }
]
```

Notes: the result carries both the SPU id (`product_id`) and the storefront-facing row (`catalog_item_id`) — pass `catalog_item_id` to checkout flows, not `product_id`. `rank` is the match score. Descriptions come straight from supplier feeds; expect encoding artifacts and clean on render.

## Read a catalog item with its current price and primary image

One `GET` with two embedded joins, no N+1:

```
GET /rest/v1/commerce_catalog_items?limit=1&select=id,name,brand,commerce_prices(price),commerce_product_media(url,is_primary)
→ 200
[
  {
    "id": "6a7af36e-e679-456a-bcbb-57c39f0dec3a",
    "name": "Super Snouts Dog Broad Chew Joint 6 Count",
    "brand": "Super Snout Hemp",
    "commerce_prices": [{ "price": 19.660000 }],
    "commerce_product_media": [
      { "url": "https://cdn.shopify.com/…/733810234906.jpg?v=1731369018", "is_primary": true },
      { "url": "https://cdn.shopify.com/…/733810234906-4.jpg?v=1731369016", "is_primary": false },
      { "url": "https://cdn.shopify.com/…/733810234906-3.jpg?v=1731369013", "is_primary": false }
    ]
  }
]
```

`price` is `numeric` — `19.660000`, not `19.66`. Format for display; never float-parse money. To scope prices to the active retail list, add the price-list predicate from Pagination and Filtering (§1.1.19) (`commerce_prices.price_list_id=eq.<retail-uuid>`); the checkout route does this server-side against the `RETAIL` list (see Orders Endpoints (§1.1.5) for the checkout price-verification query).

## Check bulk availability for a PLP grid

`product_ids` is the only argument and it is required. One call carries the whole grid — never one availability call per card:

```
POST /rest/v1/rpc/get_bulk_availability
{ "product_ids": [] }
→ 200
[]
```

An empty or unmatched array returns `[]` — the RPC answers with rows only where availability rows exist, so absence of a row means no stock data, not necessarily zero stock. Chunk large grids at about 500 IDs per call.

## Create a shop checkout session

This is the application route, not PostgREST — `POST https://<storefront>/api/shop/checkout`. The request shape is from `src/app/api/shop/checkout/route.ts`. Authentication is the `pawz_session` cookie (see Authentication Endpoints (§1.1.2) and Glossary (§1.1.24)); there is no anonymous checkout.

```json
POST /api/shop/checkout
{
  "items": [
    { "productId": "6a7af36e-e679-456a-bcbb-57c39f0dec3a", "quantity": 2 }
  ],
  "deliveryMethod": "ship",
  "email": "buyer@example.com",
  "phone": "901-555-0100",
  "address": "699 Waring Rd",
  "addressLine2": "Apt 4",
  "city": "Memphis",
  "state": "TN",
  "postalCode": "38122",
  "notes": "Leave at the door."
}
→ 200
{
  "url": "https://checkout.stripe.com/c/pay/cs_test_…",
  "sessionId": "cs_test_…",
  "orderId": "…",
  "commerceOrderId": "…"
}
```

What the route does with this body:

1. **Re-verifies every price server-side.** The client's prices are never trusted. Bag ids are resolved against the enterprise catalog: `erp_products` → `erp_product_skus` → `commerce_catalog_items` → `commerce_prices` on the active `RETAIL` list, falling back to `erp_product_skus.unit_price`. Quantity is clamped to 1–20. Free-shipping-club members get the baked-in shipping credited back per unit on consumables (`hasFreeShipping`, see Pricing Endpoints (§1.1.9)).
2. **Writes the order first.** `commerce_orders` (`status: 'pending'`, `payment_status: 'unpaid'`, `fulfillment_status: 'pending'`, `metadata: { flow_type: 'shop', cart_items: [...] }`) plus `commerce_order_items` rows. The order exists before Stripe is touched — if the webhook ever fails, the admin orders page can already see it. `commerce_orders` is the single source of truth for orders.
3. **Creates the Stripe Checkout Session** with `metadata.flow_type='shop'`, `metadata.commerce_order_id`, and `metadata.cart_items` (JSON-stringified for the webhook's inventory decrement). Stripe Tax `automatic_tax` is enabled with tax-inclusive prices; if the taxed creation fails, the route retries once without tax params so checkout itself cannot break on a tax error.

Failure shapes (verbatim — see Error Codes (§1.1.17)): `401 {"error": "Sign in required"}` when signed out; `400 {"error": "Your bag is empty."}`; `400 {"error": "A valid email is required."}`; `404 {"error": "One of the products in your bag is no longer available."}`; `503 {"error": "Payments are not configured yet. Set STRIPE_SECRET_KEY in .env to enable shop checkout."}`.

Redirect the buyer to `url`. The webhook (`/api/stripe/webhook`) flips the order to confirmed and paid on `checkout.session.completed` and mirrors the payment into `commerce_payments` — see Webhook Event Schemas (§1.1.15) for the event flow and Idempotency Keys (§1.1.20) for the mirror idempotency.

## Open the Pawzly chat drawer

From `src/app/api/pawzly/chat/route.ts` — the drawer-open path runs before any message is typed:

```json
POST /api/pawzly/chat
{ "open": true, "mode": "pet", "activePet": { "name": "Biscuit", "species": "dog" } }
→ 200
{
  "message": "Here are some picks for Biscuit to get you started:",
  "urgency": "INFO",
  "red_flags": [],
  "escalate_to_vet": false,
  "products": [
    { "id": "…", "name": "…", "slug": "…", "brand": "…",
      "short_description": "", "price": 1999, "image": "…", "reason": "Dog food" }
  ],
  "triage_id": null,
  "session_id": null,
  "signed_in": false
}
```

Product `price` here is cents (`priceCents` from the Algolia hit — see Glossary (§1.1.24)), unlike the `numeric` dollars on `commerce_prices`. The two lanes have different money shapes; convert at the boundary.

## Send a chat message

```json
POST /api/pawzly/chat
{
  "message": "My dog has been scratching his ears a lot",
  "history": [{ "role": "user", "content": "…" }, { "role": "assistant", "content": "…" }],
  "sessionId": "…"
}
→ 200
{
  "message": "…",
  "urgency": "INFO",
  "red_flags": [],
  "escalate_to_vet": false,
  "products": [ … ],
  "triage_id": "…",
  "session_id": "…",
  "signed_in": true
}
```

Message is truncated to 1,500 chars, history to the last 8 turns. Guests get `session_id: null` and nothing is persisted. Throttled at 20 per minute per IP (`429` with a conversational message — see Rate Limit Headers (§1.1.18)). Product picks are skipped when urgency is `EMERGENCY`.

## Submit a vet lead

From `src/app/api/vet-leads/route.ts` — consent is the gate:

```json
POST /api/vet-leads
{
  "ownerName": "Jordan Ellis",
  "ownerEmail": "jordan@example.com",
  "ownerPhone": "901-555-0142",
  "ownerZip": "38122",
  "petName": "Biscuit",
  "petSpecies": "dog",
  "petBreed": "Beagle",
  "urgency": "ROUTINE",
  "symptoms": "Scratching ears, shaking head for two days.",
  "consent": true,
  "triageSessionId": "…"
}
→ 200
{ "ok": true, "id": "…" }
```

`consent: true` is required (else `400`). Throttled at 5 per 10 minutes per IP. On database failure: `500 {"error": "Could not submit right now. Please call (901) 722-1114."}`.

## Record a payment (admin and webhook-lane shape)

The webhook's mirror writes `commerce_payments` rows shaped like this (see Webhook Event Schemas (§1.1.15) and Idempotency Keys (§1.1.20)):

```json
POST /rest/v1/commerce_payments
{
  "tenant_id": "b2a3b20c-9816-5518-92db-f9395c063acd",
  "payment_number": "PAY-1760412345-x7k",
  "customer_id": "3d77…",
  "payment_method_id": "<stripe_card-method-uuid>",
  "amount": 39.98,
  "currency": "USD",
  "status": "succeeded",
  "processor_transaction_id": "pi_3P9…",
  "external_reference": "cs_test_…"
}
→ 201
```

`processor_transaction_id` is the dedupe key — the mirror no-ops when it already exists.

## Apply a stock movement

The RPC signature (required arguments as in the spec):

```
POST /rest/v1/rpc/apply_stock_movement
{
  "p_tenant_id": "b2a3b20c-9816-5518-92db-f9395c063acd",
  "p_inventory_item_id": "sku-uuid-…",
  "p_date": "2026-10-14",
  "p_type": "sale",
  "p_quantity": -1,
  "p_reference": "ORD-A1B2C3D4",
  "p_source": "commerce_order",
  "p_source_id": "ORD-A1B2C3D4",
  "p_unit_cost": 12.40,
  "p_notes": "webhook decrement"
}
→ 200
```

Optional arguments: `p_notes`, `p_reference`, `p_source`, `p_source_id`, `p_unit_cost`. No idempotency argument exists on this signature — a retried movement double-counts unless the caller dedupes (see Idempotency Keys (§1.1.20)).

## Read the P&L

```
GET /rest/v1/rpc/rpc_get_profit_and_loss?p_tenant_id=b2a3b20c-9816-5518-92db-f9395c063acd&p_start_date=2026-10-01&p_end_date=2026-10-14
→ 200
[{"account": "Sales – Retail", "debit": 0, "credit": 48210.55}, …, {"account": "TOTAL", …}]
```

All three arguments are required per the spec. Date arguments are ISO dates.

## A filtered, paged admin list

```
GET /rest/v1/seller_violations?tenant_id=eq.b2a3b20c-9816-5518-92db-f9395c063acd&status=eq.open&order=created_at.desc&limit=25&select=id,seller_id,violation_type,severity,policy_id,created_at
Prefer: count=exact
→ 200  (Content-Range: 0-24/87)
[…]
```

`status=eq.open` is the documented intended vocabulary for that table (currently empty — see Data Types and Enums (§1.1.16)); the query shape holds regardless.

## An error

The real envelope (see Error Codes (§1.1.17)):

```
GET /rest/v1/erp_products?id=eq.not-a-uuid
→ 400
{"code": "22P02", "details": null, "hint": null, "message": "invalid input syntax for type uuid: \"not-a-uuid\""}
```

Switch on `code`, surface `message`, log `details` and `hint`.
