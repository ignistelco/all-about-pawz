---
number: "1.2.7"
title: "Fulfillment"
slug: "fulfillment"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-7-fulfillment.md"
---

# Fulfillment

Fulfillment is where the marketplace keeps its promise: the customer paid, and now the product has to arrive. On the Platform that means supplier fulfillment — the Platform routes each paid order to the supplier lane that owns each line, the supplier ships, and tracking flows back. The whole pipeline has one reliability rule: no order is ever in an unknown state. It is queued, submitted, acknowledged, shipped, or failed — and "failed" is a state with a recovery procedure, not a dead end.

## Where fulfillment starts: the paid-order pipeline

Fulfillment does not begin when someone clicks "fulfill." It begins inside `handleCheckoutCompleted` in the Stripe webhook, the moment `checkout.session.completed` fires for a shop order. The sequence is explicit:

1. The `commerce_orders` row flips to paid, with `stripe_payment_intent_id` stamped.
2. Inventory decrements via `decrementInventoryForCartItems` from `@/lib/enterprise/catalog`, using the `cart_items` the checkout stashed in session metadata.
3. The supplier split runs — `createSupplierOrders` from `@/lib/supplier-orders` fans the cart out to `commerce_supplier_orders` (see Routing, below).
4. A `payment_confirmed` event lands in `commerce_fulfillment_events` — with `order_id` NULL and the commerce order id in the payload, because that column references `erp_orders` (see Orders (§1.2.6)).
5. Perks points post, idempotently.
6. The customer is enrolled in the CRM.
7. The branded order receipt goes out.
8. The payment posts to the accounting general ledger via `postStripePaymentToGl` (revenue and cash for shop orders; deposit liability for bookings).

Every step is wrapped in its own try/catch that logs and continues — a failed receipt email never blocks the supplier split. If your integration hooks fulfillment, hook it here: this is the one place where "paid" becomes "owed."

## Routing: which supplier gets the order

`createSupplierOrders(orderId, cart, { shipTo, email })` does the split in one SQL round-trip: it pulls each line's `supplier_id` and `fulfillment_type` from product metadata plus the SKU and `standard_cost`, groups lines by supplier, skips in-store lines (they stay with the salon), and inserts one row per supplier into `commerce_supplier_orders` — `(tenant_id, order_id, supplier_id, items, ship_to, customer_email)`, with the items as JSONB.

The insert is `ON CONFLICT (order_id, supplier_id) DO NOTHING`, and the header comment says why: "Idempotent: UNIQUE(order_id, supplier_id) makes webhook retries harmless." Routing is deterministic — the product's lane is a merchandising decision made at import, not a runtime optimization. Do not re-route orders mid-flight to chase a cheaper supplier; the price the customer paid was computed against the routed supplier's cost and freight.

## Submitting the order to the supplier

The `commerce_supplier_orders` table is the work list: paid supplier lines wait there for submission. The submission step follows this contract:

1. Revalidate inventory against the supplier's live signal first (see Inventory (§1.2.5)). If revalidation fails, the order fails cleanly here, before money is committed to a supplier.
2. Submit with an idempotency key, so a retried submission does not create a duplicate supplier order.
3. Record the supplier's order reference on the fulfillment record.
4. Move the order to submitted.

The Platform never considers an order "with the supplier" until the supplier acknowledges it — submitted-but-unacknowledged is retried, not assumed. For CJ, the ordering API is the commit and the freight API already priced the shipment; for PetDropshipper, the lane's order protocol governs the submission. Until automated submission is connected for a lane, fulfillment of that lane's lines is a manual operation against the `commerce_supplier_orders` queue.

## Labels and tracking

When a label is bought — through the order-screen label endpoint or the commerce purchase flow — the tracking number and carrier are persisted on `commerce_orders` (`tracking_number`, `carrier`, `tracking_status`).

The codebase's rule, from `existingOrderLabel` in `src/lib/orders/lifecycle.ts`: a non-empty `tracking_number` is the "already labeled" state, and every buy path checks it before purchasing, because a second buy would silently overwrite the tracking of a label the business already paid for. A deliberate replacement requires the caller's explicit replace flag.

Tracking URLs are derived, not stored: `trackingUrlFor` maps the carrier string to the USPS, UPS, or FedEx tracking URL. `tracking_status` moves from `PRE_TRANSIT` as the carrier reports movement; sync is a poll, not real-time. If tracking goes stale past the lane's expected window, that is an exception — check with the supplier, update the customer honestly, and escalate if the supplier cannot account for the parcel.

## The exception paths

Most fulfillment work is exceptions, so design for them first.

- **Supplier rejects the order** (discontinued product, undeliverable address): cancel the line or the order, refund immediately, and tell the customer what happened and what you are doing about it.
- **Partial shipment:** fulfill what is shippable, keep the remainder open with its own tracking, and do not mark the order complete until every line resolves.
- **Lost parcel:** the carrier's investigation runs while the customer gets a replacement or refund — the customer does not wait for the carrier's paperwork.

Every exception writes to the order's history with a timestamp and an actor, because "what happened to my order" is the most common support question and the answer should be in the data, not in someone's memory.

## What to build

- **Integrating a supplier:** accept order submissions idempotently, acknowledge quickly, and report shipments with carrier and tracking promptly.
- **Building fulfillment operations:** the queue is `commerce_supplier_orders` for paid orders; the actions are submit, acknowledge, ship, and exception — every action timestamped and attributed.
- **Building the customer-facing side:** show fulfillment state per shipment, not per order — "two of three items shipped" is honest; "your order has shipped" when one item has not is a support ticket.
