---
number: "3.9.10"
title: "Refunds and Returns"
slug: "refunds-and-returns"
audience: "admin"
template: "B"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "3-help-portals/3.9-admin-portal/3-9-10-refunds-returns.md"
---

# Refunds and Returns

This page covers the refunds surface at `/admin/refunds` and the returns surface at `/admin/returns`: how to issue a refund, how returns are recorded and decided, and the reconciliation routine that keeps refund records complete. This page summarizes the Returns and Refunds Policy (§2.1.19) and the Return and Refund Policy for Sellers (§2.3.6), which govern. A refund is not the same act as a chargeback; chargebacks are governed by the Chargeback Policy (§2.1.35).

## Before you begin

- Required permission: the refunds and disputes module grant, at write level to issue a refund.
- You need the order open in the order detail view, so you can verify the payment before you refund it. See Orders Management (§3.9.9).

## The refund record

Each refund record is tied to its order and its payment, and states the amount, who issued it, when, and why. The reason is not optional. A refund recorded without a reason is a movement of money nobody can later explain, and it will be found at reconciliation.

## Issuing a refund

1. Open the order detail and confirm the payment was actually captured. Refunding an authorization that was never captured is a different operation — a void — with different effects. If the surface permits a refund against a payment that does not exist, stop and report it as a defect; do not use it as a workflow.
2. Check the existing refund records for the order, and check for any refund still settling with the payment processor. Do this before every refund, without exception.
3. Decide full or partial. For a partial refund, record the reason at line level: which items, and why those items. "Partial refund" alone is not a record.
4. Apply the correct fee treatment. The treatment depends on who ordered the refund and whose fault it was, under the Seller Fee Schedule (§2.3.14) and the Fee Reversals and Adjustments Policy (§2.3.19), which govern. Where the Company ordered the refund, the Company's fee is refunded with it; where the refund results from the seller's fault, the fee treatment follows those documents. Record which treatment was applied on the refund record.
5. On a marketplace order, confirm the corresponding reversal of the seller's share. The buyer refund and the reversal out of the seller's balance are two sides of one event. If they are performed as separate steps, perform them in the same session and verify that both completed. See Payouts Oversight (§3.9.11).
6. Confirm the buyer was notified.

> [!WARNING]
> Issuing a refund moves money out of the Platform and cannot be undone from this surface. Verify the payment, the amount, the fee treatment, and that no refund for the same order is already recorded or settling before you issue it. A second refund issued "to be safe" while the first is still settling does not combine with the first — the buyer receives both.

## Returns

A return is not a refund. A return is the physical event that may justify a refund. The returns surface records the return request, the reason, the return shipment and tracking, the condition on receipt, and the disposition decision: restock, discard, or return to seller.

- Return windows and who bears return shipping are set by the Returns and Refunds Policy (§2.1.19) for buyers and the Return and Refund Policy for Sellers (§2.3.6) for sellers, which govern. Do not set a different window at the desk. Where an exception is granted, record it as an exception with its reason; do not process it as if the window did not exist.
- Record the condition on receipt with specifics — for example, that the packaging is opened and an item is chewed at one corner and its tags removed. The disposition decision affects who bears the cost, and "damaged" alone is not specific enough to settle a later disagreement about condition.

## Reconciliation

Reconcile refund records against the payment processor's refund records regularly — daily in a busy operation, weekly at minimum. Every refund record must have a matching processor refund, and every processor refund must have a record explaining it.

- **A record with no processor refund** means the refund was recorded but never carried out, and the buyer was promised money they did not receive. Correct it immediately; this is the most serious discrepancy.
- **A processor refund with no record** means money moved without an explanation. Establish who issued it and why, create the record with the true reason and date, and establish how it was issued outside the surface.

## Related pages

- Orders Management (§3.9.9)
- Payouts Oversight (§3.9.11)

> [!CONTACT]
> Refund discrepancies, including a recorded refund that was never paid: support@aapawz.com.
