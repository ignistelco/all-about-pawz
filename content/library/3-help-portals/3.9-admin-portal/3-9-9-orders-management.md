---
number: "3.9.9"
title: "Orders Management"
slug: "orders-management"
audience: "admin"
template: "B"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "3-help-portals/3.9-admin-portal/3-9-9-orders-management.md"
---

# Orders Management

This page covers the orders list at `/admin/orders` and the order detail view: how to find an order, how to read it, and which actions an administrator may take on it. A placed order is a financial record. This page summarizes the Order Formation and Acceptance Policy (§2.1.15) and the Payment Terms (§2.1.16), which govern.

## Before you begin

- Required permission: the orders module grant — read level to view, write level to cancel.
- Have the buyer's name or email ready where possible. Buyers rarely know their order identifier; you can find the order faster from their details than they can find the identifier.

## Finding and reading an order

1. Open `/admin/orders`.
2. Search or filter by buyer, status, or date range.
3. Open the order to reach the detail view: line items, payment records, fulfillment state, shipment and tracking, and any refund records.

Order statuses follow the order life cycle: placed, confirmed, in fulfillment, shipped, delivered, cancelled, refunded. Downstream processes rely on these statuses, so read them exactly. An order shown as shipped with no tracking number is a data problem, not proof that a carrier lost the parcel; check the shipment records first.

Each line item names the party fulfilling it — a supplier or a marketplace seller. When a buyer reports that part of an order arrived and part did not, the usual explanation is that different lines are fulfilled by different parties in different shipments. The detail view shows this; the buyer's order page may not show it as clearly.

## Cancelling an order

Cancellation is governed on the seller side by the Order Cancellation Policy (§2.3.58) and on the buyer side by the buyer terms, which govern. To cancel:

1. Open the order detail and confirm the order's current status and payment state.
2. Establish the reason, and record it accurately. A buyer-requested cancellation and a fraud cancellation have different consequences: a fraud cancellation should also flag the buyer account; a buyer-requested cancellation should not.
3. Record the cancellation. It releases any inventory held for the order, starts refund processing for captured payments, and notifies the buyer.
4. Confirm the buyer notification was sent. See Support and Notifications (§3.9.18).

> [!WARNING]
> Cancellation cannot be undone. Once cancelled, the order's inventory hold is released and refund processing for captured payments begins, and the buyer is notified. Confirm the order, the reason, and the payment state before you record the cancellation.

## What you may not do to an order

- **You may not edit a placed order.** Its lines, prices, and buyer cannot be changed. The price charged, the tax collected, and the payment captured are the record of what happened; editing them would falsify it. If an order is wrong, cancel it and create a new order at the buyer's request, or correct the outcome by refund and a new order where the error was the Company's.
- **You do not issue refunds from the order page.** The detail view displays refunds; refunds are issued from the refunds surface. See Refunds and Returns (§3.9.10). The separation exists so that money is never moved from the same screen that displays history.

## Fulfillment of supplier lines

Supplier lines are fulfilled by a manual operation. When the order detail shows a supplier line with no fulfillment record, the correct reading is that the order has not yet been submitted to the supplier — not that submission is in progress. Do not tell a buyer an order "is being processed" when it is waiting for a person to submit it. State the actual position and arrange the submission.

## Troubleshooting

- **The order shows as paid, but the payment is not visible with the payment processor.** Check the payment records on the order detail first, including their processor references, then check the processor directly. The order status and the processor's state can differ during notification delays. The processor's record governs what money moved; the order record governs what was intended.
- **Two charges appear for one order.** This is usually a retry: the buyer submitted payment twice, or a first attempt appeared to fail and was repeated. Check for two payment records against the order. If both were captured, refund one through the refunds surface; see Refunds and Returns (§3.9.10).
- **The totals do not add up.** Line totals plus shipping plus tax, less discounts, must equal the order total. If they do not, check whether a price changed between the cart and checkout — prices are stored when recorded, so an old cart may carry an old price — or whether a discount was applied twice. The cost and shipping figures stored on each price record show how each line's price was derived.

## Related pages

- Refunds and Returns (§3.9.10)
- Payouts Oversight (§3.9.11)

> [!CONTACT]
> Order and payment discrepancies: support@aapawz.com.
