---
number: "1.1.5"
title: "Orders Endpoints"
slug: "orders-endpoints"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-5-orders-endpoints.md"
---

# Orders Endpoints

There is exactly one order table on the live schema: `commerce_orders`. Money columns are TEXT in `"$12.34"` format, ids are text or uuids, and statuses are free-text on the storefront surface — the tight enums sit one step down in the ERP fulfillment tables. The legacy `orders` table is gone and the old dual-write is retired.

Access through the developer API is issued by the Company and is limited to manufacturer and supplier accounts, for importing, under the Developer Agreement (§2.7.1). The routes below state their own session requirements as implemented; nothing in this document grants broader access.

## The checkout sequence — `POST /api/shop/checkout`

Route: `src/app/api/shop/checkout/route.ts`. This is the whole storefront checkout. It runs five steps in one request, and each step trusts only server-side state.

**Step 0 — auth gate.** `sessionForSiteFlow()` resolves the signed-in user from the session cookie. No session, no checkout: the route returns `401 {"error": "Sign in required"}`. This is deliberate: clicking Shop must identify the visitor. The request body's `customerId` is accepted for backward compatibility with older callers but is **never trusted** — attribution always comes from the session.

**Step 1 — server-side product and price verification.** Client prices are never trusted. The route resolves every bag item against the live enterprise schema in two batched `pgQuery` passes:

- Pass A resolves `erp_products.id = ANY(feedIds)` joined through `erp_product_skus` (active) → `commerce_catalog_items` (active, ecommerce_enabled, sellable) → `commerce_prices` on the active `RETAIL` price list (valid_to null or in the future), falling back to `erp_product_skus.unit_price`.
- Pass B resolves `commerce_catalog_items.id = ANY(feedIds)` directly for items whose ids are catalog-item primary keys rather than product ids.

Rows arrive cheapest-first per product; the first row wins (the price used). Anything neither pass resolves falls through to the legacy hand-curated path (`getCatalogProductById` → `CatalogProduct`), which returns a 404 `"One of the products in your bag is no longer available."` if the item is not visible.

For each line: quantity is clamped to 1–20; the active price is `CatalogProduct.priceCents` (sale price when on sale, otherwise the base from `commerce_prices`) — money the pricing pipeline wrote once at write time (see Pricing Endpoints (§1.1.9)), read here, never recomputed. If the item has a managed Stripe Price (`stripePriceId`), the line goes on the Checkout Session as a Stripe price with `tax_behavior: "inclusive"`. Otherwise the route builds an ad-hoc `price_data` line from the server-verified cents with `tax_behavior: "inclusive"` and `automatic_tax: { enabled: true }` on the session — Stripe Tax is active on this account (head office Bartlett TN 38134), prices are final to the buyer, and if the tax-enabled session create fails the route retries **once** without the tax params so a Tax-side outage can never break checkout itself.

Two pricing details: Free Shipping / Bath Club members (`hasFreeShipping`) get the shipping baked into the unit price credited back per unit on consumable items; and an item with no positive price returns `400 "…is not available for online purchase yet."`

**Step 2 — customer resolution.** The session email is matched against `customers` by email or `userId` (the same resolution the customer-pets route uses). No match is acceptable — the order still proceeds with `customer_id: null` and the email.

**Step 3 — write the order.** One write, to one table. The route creates the `commerce_orders` row with `id = crypto.randomUUID()`, `tenant_id` from `SUPABASE_TENANT_ID` (fallback `b2a3b20c-9816-5518-92db-f9395c063acd`), `status: 'pending'`, `payment_status: 'unpaid'`, `fulfillment_status: 'pending'`, `fulfillment_method: 'pickup' | 'ship'`, money as `"$x.xx"` text, and `metadata: { flow_type: 'shop', source: 'shop_checkout', cart_items: orderItems }`. It then inserts one `commerce_order_items` row per line (`order_id`, `product_id`, `name`, `quantity`, `unit_price` text). Item inserts are individually try/catch'd — a failed line logs and continues; it does not roll the order back.

A note on history: the file's header comment still describes a "dual write" to a legacy `orders` table. The code directly below it states that the legacy write is skipped because the legacy table was removed in the enterprise migration. The comment is outdated; the write is not dual. `commerce_orders` is the single source of truth, and the admin OrdersView reads it.

**Step 4 — the Stripe Checkout Session.** `mode: 'payment'`, the verified line items, `allow_promotion_codes: true`, US-only `shipping_address_collection` for ship orders, a $0 fixed "Complimentary standard shipping (5–7 business days)" shipping option, and metadata:

```
{
  orderId, commerceOrderId, customerId,
  flow_type: 'shop',
  deliveryMethod: 'pickup' | 'ship',
  cart_items: JSON.stringify(orderItems),
  customer_name
}
```

`metadata.flow_type = 'shop'` is how the webhook recognizes the session; `commerceOrderId` lets the webhook update the row from step 3 instead of inserting a duplicate; `cart_items` lets the webhook decrement inventory without re-resolving the cart. After creating the session the route persists `stripe_checkout_id` back onto the order row, writes an `activity_log` row (`action: 'order_placed'`), and fires a fire-and-forget salon inbox email (`sendOrderPlacedAlert`) — a mail failure never breaks checkout.

The response is `{ url, sessionId, orderId, commerceOrderId }`. The buyer is redirected to `session.url`; success lands on `/shop?checkout=success&session_id={CHECKOUT_SESSION_ID}`.

Error shapes from this route: `401` no session; `400` empty bag, invalid email, unpurchasable item; `404` vanished catalog item (legacy path); `503` `STRIPE_SECRET_KEY` not configured; `500` anything else.

## What the webhook does with the order afterward

`checkout.session.completed` with `metadata.flow_type === 'shop'` runs `handleCheckoutCompleted` in `src/app/api/stripe/webhook/route.ts`. The order branch is gated on `sourceFlow === 'shop' && !!commerceOrderId`:

1. Updates `commerce_orders` → `status: 'confirmed'`, `payment_status: 'paid'`, `stripe_payment_intent_id`, `updated_at`. (The route writes `status`, not a `paid` enum — observed live rows carry `pending`, `PAYMENT_PENDING`, `shipped`, and the initial pre-confirmation value.)
2. Decrements inventory: `decrementInventoryForCartItems(cartItems, orderId)` writes `erp_inventory_movements` rows with `movement_type: 'sale'` (positive quantity — the table's CHECK encodes direction in the type, see Inventory Endpoints (§1.1.4)).
3. Queues dropship lines: `createSupplierOrders(orderId, cartItems, { shipTo, email })` — see Fulfillment Endpoints (§1.1.6).
4. Appends a `commerce_fulfillment_events` row (`event_type: 'payment_confirmed'`, `old_status: 'pending'`, `new_status: 'confirmed'`, `order_id: null` — the foreign key targets `erp_orders`, which is not present on the live REST surface, so the commerce order id travels in `payload`).
5. Posts perks points (`order_completed`, idempotent on source + source_id), enrolls the buyer in `crm_customers`, and sends the branded order receipt email rebuilt from `metadata.cart_items`.
6. Posts the accounting general ledger entry: debit checking 1010, credit revenue 4000 net of tax, credit sales-tax payable 2200 when Stripe reports included tax.

Express checkout (wallet buttons on the product detail page) skips Checkout Sessions entirely — it creates a PaymentIntent with `metadata.flow_type: 'shop'` and `metadata.commerceOrderId`. The webhook adapts the PaymentIntent into the session shape and runs the identical path above, so the ledger, inventory, receipt, and general ledger behave the same.

## Reading orders

`GET /api/seller/orders` — the signed-in seller's orders. Auth is the pawz-auth session cookie; the seller is resolved from `sellers` by tenant + email. Rows come from `commerce_orders` filtered on `metadata->>'seller_id' = <seller id>`, optional `?status=` matching `status` or `fulfillment_status`, newest first, limit 100. There is **no** `seller_orders` table on the live REST surface — the per-seller view is this query. Responses: 401 unauthenticated; 503 when the database is down.

`GET /api/seller/orders/[id]` — order detail plus line items from `commerce_order_items`, plus a timeline built only from fields the row actually has (placed, payment status, shipped when a tracking number exists, tracking update, cancelled). Cross-seller access returns 404.

`POST /api/seller/orders/bulk` — body `{ ids: string[], action: 'acknowledge' | 'ship' }`. Sets `fulfillment_status` on the seller's own orders only (scoped by `metadata->>'seller_id'`).

## Admin order actions — `POST /api/admin/orders/actions`

A single action dispatcher (`src/app/api/admin/orders/actions/route.ts`) over `commerce_orders` / `commerce_order_items` / `erp_fulfillment_orders`:

- `create_order` — manual order. Writes `commerce_orders` with real columns (money as `"$x.xx"` text, `payment_status: 'unpaid'`, `fulfillment_status: 'pending'`, `fulfillment_method: 'in_store'`) and `commerce_order_items`; 201 with the id, 500 if no lines landed. An older version of this body wrote `subtotal_cents` columns that do not exist — the code comments document the fix, and integrators should learn from it: always verify against the live schema description before writing.
- `resend_alert` — re-emails the customer via `deliverOrderAlert`.
- `export_csv` — up to 1000 orders with the real column set (`id,status,payment_status,fulfillment_status,total_amount,customer_email,created_at`).
- `create_return` / `review_return` / `track_return` / `view_return` — operate on the return-request table (see Returns Endpoints (§1.1.7)).
- `advance_fulfillment_stage` — steps `erp_fulfillment_orders` through `pending → picking → packing → packed → shipped → delivered` (writes `stage` + `<stage>_at`), falling back to `commerce_orders.fulfillment_status` when no fulfillment row exists.
- `packing_slip` / `batch_packing_slips` — order + items, for print.
- `shipping_label` / `print_postage_label` — purchases a real Shippo label (see Fulfillment Endpoints (§1.1.6)).

## Cart verification — `POST /api/shop/cart`

`src/app/api/shop/cart/route.ts`. Body `{ items: [{ id, qty }], couponCode? }`. Resolves each id against the normalized catalog (`listCatalogProducts()`), marks unknown or invisible items `{ missing: true }` with `$0.00` rather than dropping them, and prices the rest from `priceCents` (sale when on sale, else base). Coupons: looks up `commerce_coupons` by upper-cased code within the tenant, validates `status === 'active'`, `valid_from`/`valid_to`, `usage_limit` vs `usage_count`, then joins `commerce_promotions` for the math — `percent_off`/`percentage` multiplies the subtotal, `amount_off`/`fixed` takes the minimum of value and subtotal, with `minimum_subtotal` and `maximum_discount` honored. Returns `{ subtotal, discount, total, couponApplied, couponMessage?, items: [...] }`. This route verifies the bag; `POST /api/shop/checkout` re-verifies independently at order time — the cart response never flows into the order write.

## Retired surfaces — do not integrate against these

- `POST /api/checkout` (`src/app/api/checkout/route.ts`) reads the legacy `products` table and writes legacy `orders`/`order_items` — both removed in the enterprise migration. Superseded by `POST /api/shop/checkout`.
- An older description presented `erp_orders`, `seller_orders`, `commerce_carts`, `commerce_cart_lines`, and `commerce_checkout_sessions` as live tables. None of them appears on the live PostgREST surface as of 2026-10-14. The ERP-side document model that remains live is `erp_fulfillment_orders` (see Fulfillment Endpoints (§1.1.6)); order data lives in `commerce_orders`.
- `commerce_order_items.supplier` was described as a fulfillment routing key. The live routing is `erp_products.metadata->>'supplier_id'` (see Fulfillment Endpoints (§1.1.6)); `commerce_order_items` carries `product_id` and the supplier lookup happens downstream.

Related: Inventory Endpoints (§1.1.4), Fulfillment Endpoints (§1.1.6), Returns Endpoints (§1.1.7), Payments Endpoints (§1.1.8), Pricing Endpoints (§1.1.9), Webhook Event Schemas (§1.1.15), Idempotency Keys (§1.1.20).
