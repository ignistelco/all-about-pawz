---
number: "1.2.8"
title: "Returns"
slug: "returns"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-8-returns.md"
---

# Returns

Returns are the Platform's trust mechanism: a customer who knows they can send something back buys more confidently. The integration surface is the return authorization lifecycle wrapped around the refund record: request, approve, receive, refund. Get the lifecycle right and returns are routine; get it wrong and every return becomes a dispute.

## The policy underneath

Return windows, condition requirements, and who pays return shipping are set by the Returns and Refunds Policy (§2.1.19), which states both what sellers must honor and what buyers are entitled to. Your integration does not invent these rules; it enforces them.

The service levels — how fast a seller must respond to a return request, and how fast a refund must issue after receipt — are stated in the Service Level Requirements (§2.3.2), and they are measured, not aspirational: response times feed seller standing. When a return escalates beyond the seller — the seller refuses a valid return, the buyer claims the refund never arrived — it enters the dispute path under the Dispute Resolution Policy (§2.1.36), and enforcement follows the Seller Enforcement Policy (§2.3.3). Your integration should know where each stage hands off; it should never reimplement the governing rules from memory.

## The money side: how refunds post

When Stripe reports `charge.refunded`, `handleChargeRefunded` in the webhook route writes the refund into `commerce_refunds`:

- `refund_number` — the `REF-`-prefixed human reference.
- `sale_id` and `payment_id` — linking back to what is being unwound.
- `amount` — partial refunds are normal (restocking fees, partial returns, shipping adjustments).
- `reason` and `reason_code` — the why.
- `refund_method` — how the money goes back (original payment method, store credit, manual).
- `status` — tracking the refund from initiated to completed.

Refunds above the approval threshold carry `requires_approval`, `approved_by`, and `approved_at` — the integration enforces the threshold; it does not waive it. Issue the refund against the original payment instrument wherever possible: that is what the buyer expects, and it is what the dispute process assumes.

## The POS integrity rule

`src/lib/enterprise/pos.ts` states its financial integrity rules as a numbered list, and rule 4 is the one that matters here: "Returns create NEW negative rows (never UPDATE/DELETE historical)." The sale that happened is a fact; the return is a new fact that offsets it. If your integration processes POS returns, it writes the negative row — it does not edit the sale, does not delete the line, does not "fix" the total. The journal balance guardrail (Σ debits − Σ credits == 0 before commit) then proves the books still balance.

This is also why the idempotency table (`commerce_idempotency`) matters for returns: a retried refund request returns the cached response instead of posting a second negative row.

## The return authorization lifecycle

1. **Request.** The buyer states what is wrong and what they want: refund, replacement, or store credit.
2. **Validation.** The request is validated against the Returns and Refunds Policy (§2.1.19) — inside the window, in eligible condition, for an eligible reason.
3. **Authorization.** Valid requests get a return authorization: an authorization with an ID, return instructions, and a shipping label where the policy says the seller provides one.
4. **Return shipment.** The buyer ships the item back.
5. **Receipt.** Receipt is confirmed (carrier scan, warehouse check-in).
6. **Refund.** The refund is issued, as described in The money side, above.

Each stage is a state on the return record, and the buyer can see the state — "label created," "in transit back," "received," "refunded." A return the buyer cannot track is a return the buyer disputes.

## Denials and exceptions

Not every return is valid, and the integration must handle "no" as carefully as "yes." Out-of-window requests, final-sale items, and items damaged by the customer are denied with the specific policy clause cited, the reason recorded, and the denial appealable under the Returns and Refunds Policy (§2.1.19). Read the appeal window from the policy configuration rather than hardcoding it, so a policy change takes effect without a code change.

Exceptions — lost return shipments, items received in worse condition than claimed, refunds issued but not received — get the same state-machine treatment as the happy path: named states, timestamps, and a defined next step. An exception without a next step is a ticket that never closes.

## What to build

- **Seller tooling:** the queue is open return requests sorted by age against the service-level clock; the actions are approve, deny, issue-label, confirm-receipt, and refund. Every action is policy-checked before it executes, and the money side writes new rows, never edits.
- **Buyer-facing flows:** show the return state honestly, set expectations from the policy, and make the appeal path visible when a return is denied — hiding it does not reduce appeals; it converts them into chargebacks.
- **Analytics:** return rate by product, by seller, and by reason code is the quality signal the whole marketplace runs on.

Returns done well are a feature; returns done badly are churn.
