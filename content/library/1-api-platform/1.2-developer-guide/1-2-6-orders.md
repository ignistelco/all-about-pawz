---
number: "1.2.6"
title: "Orders"
slug: "orders"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-6-orders.md"
---

# Orders

An order is the Platform's record of a customer's intent to buy, and it moves through a strict lifecycle. Learn the lifecycle before you touch the tables, because every orders bug comes from acting in the wrong state — refunding an unfulfilled order as if it shipped, or fulfilling an unpaid one.

## Creating an order: the checkout path

`POST /api/checkout` takes `{ productId, quantity }` and nothing else — the price is never trusted from the client. Read the route (`src/app/api/checkout/route.ts`) and the flow is plain:

1. Look up the product server-side: `repo.get("products", productId)`. Note that this reads the legacy `commerce_products` table via the `repo` map, flagged in Catalog (§1.2.4).
2. Reject with `400` if there is no `stripePriceId` ("This product is not available for online purchase yet").
3. Clamp quantity to 1–99.
4. Fail with `503` if `STRIPE_SECRET_KEY` is not set.
5. Create the order in `PAYMENT_PENDING` / `UNPAID`, and write the `order_items` row with the frozen name and unit price.
6. Create a Stripe Checkout Session: `mode: "payment"`, `line_items: [{ price: product.stripePriceId, quantity }]`, `success_url` and `cancel_url` back to `/shop?checkout=...`, and `metadata: { orderId, productId, type: "product" }`.
7. Persist `session.id` back onto the order, and return `{ url, sessionId, orderId }` — the browser redirects to `url`.

The order exists before the money moves, and it exists in a state that means "waiting": nothing downstream treats `PAYMENT_PENDING` as revenue.

## The payment signal: webhooks, not redirects

The customer pays on Stripe's page and comes back to `success_url` — but that return proves nothing about the money. The transition to paid happens in `fulfillOrderFromSession` (exported from the checkout route for the webhook to call), triggered by `checkout.session.completed` in `src/app/api/stripe/webhook/route.ts`. It reads `session.metadata.orderId`, flips the order to `PAID` / `PAID`, stamps `stripe_payment_intent_id`, then sends the receipt via `sendPaymentReceipt` from `@/lib/email`.

The webhook handler around it (`handleCheckoutCompleted`) does the rest of the paid-order pipeline: ledger posting, inventory, CRM updates, and the receipt — and then the supplier split: it imports `createSupplierOrders` from `@/lib/supplier-orders` and fans the paid cart out to `commerce_supplier_orders`. The whole handler is idempotent on `processor_transaction_id` (the Stripe payment intent id), so a redelivered event does not double-post.

If your integration creates orders — a custom storefront, a phone-order tool, an agent placing a buy — follow the same contract: freeze line-item names and prices at creation, attach the payment reference before marking paid, and never mark paid on anything less than the webhook's confirmed signal.

## The order record

`commerce_orders` carries the commercial truth: `customer_id` (the shop customer id — see the twin note below), `customer_email`, `total_amount`, `payment_status` (`UNPAID` → `PAID`), `status` (the lifecycle), `fulfillment_status` (`UNFULFILLED` until a supplier ships), `tracking_number`, `carrier`, and `tracking_status` once shipped, `stripe_checkout_id` and `stripe_payment_intent_id` for the Stripe linkage, `shipping_address`, `coupon_id`, and `metadata`.

Read the warnings in `src/lib/orders/lifecycle.ts` before you query:

- `id` is TEXT — mixed UUIDs and slugs; never cast it to `::uuid`.
- Money columns are TEXT like `"$25.27"` — use `parseMoney`; do not call `Number()` directly.
- `shipping_address` is usually a plain string in the shop format (`"1486 Charles St · Memphis, TN 38141"`) and only sometimes JSON. `parseShipTo` handles both and returns null instead of guessing — a label must never be bought on a guessed address.

The lifecycle module gives you the query patterns: `loadOrder` joins the order to both customer stores (shop `customers` and `crm_customers` via `source_customer_id`) and resolves the email across four candidate columns; `loadOrderItems` joins items to `commerce_catalog_items` for the SKU and parses the text price in SQL. Copy these patterns — they encode a year of production experience.

## Line items are frozen history

`commerce_order_items` holds one row per line: `order_id`, `product_id`, `name` (the product name as quoted at purchase), `quantity`, and `unit_price` (the price as charged). They are frozen deliberately: the order is a legal record and must read the same in a year as at checkout. When you display an order, display the line items' frozen values, not the catalog's current ones.

## The lifecycle and its guards

Created → payment pending → paid → unfulfilled → fulfilled → complete. Cancellation comes before fulfillment; returns come after.

Each transition is a guarded write: do not set fulfilled on an unpaid order; do not refund a line that was never paid. The database will accept a nonsense transition if you write one — encode the guards in your integration. The fulfillment queue is "paid and unfulfilled," always scoped by `tenant_id`, preferably via indexed lookups (`id`, `customer_id`, `stripe_checkout_id`) rather than scans.

## The supplier split

When the order is paid, `createSupplierOrders(orderId, cart, { shipTo, email })` splits it: one query pulls each line's `supplier_id` and `fulfillment_type` from product metadata plus the SKU and `standard_cost`; lines group by supplier (in-store lines stay with the salon); and each group becomes a row in `commerce_supplier_orders` — `ON CONFLICT (order_id, supplier_id) DO NOTHING`, so webhook retries are harmless.

Routing is deterministic: the product's lane is a merchandising decision made at import, not a runtime optimization. Do not re-route mid-flight — the price the customer paid was computed against the routed supplier's cost and freight.

## Order events

State changes are logged to `commerce_fulfillment_events` via `logOrderEvent` — with the quirk that `order_id` is stored NULL and the commerce order id goes in the payload (`{ commerce_order_id, ... }`), because the column references `erp_orders`. If you query the events table for a commerce order and filter on `order_id`, you will find nothing. Filter the payload.

## Multi-seller orders

When a checkout spans third-party sellers, one customer checkout becomes several seller fulfillments — the order stays the parent, each seller's portion gets its own status and tracking, and the order is not complete until every unit resolves. Write your integrations to iterate fulfillments rather than assuming one.
