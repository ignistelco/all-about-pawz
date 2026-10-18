---
number: "1.1.7"
title: "Returns Endpoints"
slug: "returns-endpoints"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-7-returns-endpoints.md"
---

# Returns Endpoints

Returns move through two different record systems that join at the money. The **authorization** (RMA) is `erp_return_authorizations` — who approved what, where the goods are, what inspection decided. The **money** is `commerce_refunds` (linked to `commerce_payments`) — what was paid back and how. Between them sit inspection records and per-line detail and — when Stripe is involved — the actual Stripe refund plus a webhook event that closes the loop. Buyer-facing return rights are governed by the Returns and Refunds Policy (§2.1.19); seller obligations are governed by the Return and Refund Policy — Sellers (§2.3.6). This document states the endpoint mechanics. Live rows are thin: one RMA (`RMA-TEST-007`, status `inspection`), two completed refunds (`refund_method: 'cash'`).

Access through the developer API is issued by the Company and is limited to manufacturer and supplier accounts, for importing, under the Developer Agreement (§2.7.1). The routes below state their own admin and seller session requirements as implemented; nothing in this document grants broader access.

## The RMA document: `erp_return_authorizations`

The live schema (verified against the schema description):

```
id, tenant_id, rma_number (text, required), order_id (required),
crm_customer_id, status (enum, required), reason_code,
requested_at (required), approved_at, received_at, completed_at,
notes, created_by, created_at, updated_at
```

The status enum is a real Postgres enum, so these are the only values the database accepts: `requested, approved, awaiting_package, in_transit, received, inspection, approved_for_refund, rejected, restocked, refunded, exchanged, completed, cancelled`. That is the whole lifecycle, and there are two distinct approved states: `approved` (the request is approved — the goods are expected back) and `approved_for_refund` (inspection signed off — money may move). Skipping straight to `refunded` without the inspection states is possible in the database, but the code's review flow does not do it.

The operator surface is `POST /api/admin/commerce/actions` with the returns action set (`src/app/api/admin/commerce/actions/route.ts`, ~line 1319):

- `list_returns` — all RMAs for the tenant, newest first, optional `status` filter, limit 100 (cap 500). Joins `crm_customers` for the customer name and resolves the order number from `erp_orders` when present, falling back to the commerce order id. (A join note: `erp_return_authorizations.order_id` is uuid while `commerce_orders.id` is text, so the join casts — and `erp_orders` is not present on the live REST surface, so expect the fallback.)
- `review_return` — body `{ rma_id | return_id, decision, notes? }`. The decision map is explicit because an earlier version silently defaulted both "approve" and "reject" to `inspection` while telling the screen the return was rejected: `approve → inspection`, `reject → rejected`, plus passthrough for the raw enum values (`awaiting_package`, `in_transit`, `received`, `approved_for_refund`, `restocked`, `refunded`, `exchanged`, `completed`, `cancelled`). Unknown decisions are refused with a 400, not guessed. Timestamp stamps follow the target state: `approved_at` when moving to `approved_for_refund`/`restocked`/`completed`, `received_at` on `received`, `completed_at` on the terminal money states. Every review writes an audit row.
- `track_return` — read-only: status plus the four key dates, for the pipeline view.
- `view_return` — the full RMA plus `erp_return_lines` rows (`sku_id`, `quantity_requested`, `quantity_received`, `quantity_approved`) and an audit row.

There is also a lighter-weight request surface on `POST /api/admin/orders/actions` (`create_return` → inserts into the return-request table with `status: 'requested'`; `review_return` → `approve`/`reject` maps to `approved`/`rejected`; `track_return` / `view_return` read it back). And `erp_return_inspections` holds the per-line inspection outcome — condition and disposition (`restock` / `refurbish` / `dispose`). No code in this repository auto-writes inventory on a `restock` disposition; putting returned stock back on hand is a manual stock movement through the inventory endpoints (see Inventory Endpoints (§1.1.4)). The RMA does not close the loop on inventory by itself.

## The money: `commerce_refunds`

`src/app/api/admin/refunds/route.ts`. GET lists `commerce_refunds` joined to `commerce_sales` for customer context, plus `commerce_disputes` and per-refund `commerce_refund_lines`, with summary measures computed from live rows (month-to-date refunded, counts, pending approvals, dispute exposure, store-credit outstanding, refund rate against month-to-date `commerce_payments`). The two live refund rows are `refund_method: 'cash'`, `status: 'completed'`.

POST processes a refund down one of three paths, and the order of operations is always **Stripe first, database second**:

**Path 1 — Stripe refund.** When the caller supplies `paymentIntentId` or `chargeId` and `STRIPE_SECRET_KEY` is set, the route calls `stripe.refunds.create({ amount, reason })` first. Only then, inside a savepoint, it writes a `commerce_payments` ledger row (`status: 'refunded'`, `payment_number` minted, `processor_transaction_id` = the **Stripe refund id** — that is the reconciliation key, not the original charge) and a `commerce_refunds` row (`refund_number` like `RFN-…`, `payment_id` → the ledger row, `amount`, `reason`, `status: 'completed'`, `processor_reference` = the Stripe refund id, `refund_method: 'original_payment'`, `processed_at: now()`). Then a best-effort general ledger reversal: debit revenue 4000, credit cash 1000 (`postRefundGl`), plus a `platformAudit` row (`refund.processed`). A Stripe failure returns 502 with the message — the database is untouched, so a retry is safe. A database failure after a successful Stripe refund rolls back to the savepoint and logs a warning — the money moved but the record did not, which is why the processor_reference matters: reconcile by it.

**Path 2 — store credit.** Body `refund_method: 'store_credit'` creates a `commerce_store_credits` row (`credit_number` like `SC-…`, `balance = original_amount = amount`, `status: 'active'`) and a `commerce_refunds` row with `store_credit_id` set, `payment_id` null, `refund_method: 'store_credit'`. The general ledger entry is Dr 4000 / Cr 2310 (store-credit liability) — no cash moves. A refund references exactly one of `payment_id` or `store_credit_id`; the code enforces it by construction.

**Path 3 — manual/cash.** Neither Stripe nor store credit: a `commerce_payments` row (`status: 'refunded'`, external reference carried from the caller) plus the `commerce_refunds` row, general ledger Dr 4000 / Cr 1000.

**The approval gate** applies to paths 2 and 3. `policy_settings` scope `refunds`, key `approval_required_above_cents` (default 10000 — $100): a refund at or above the threshold is inserted with `status: 'requires_approval'` and `requires_approval: true`, with **no** payment-ledger row, **no** store-credit row, and **no** journal entry. The money moves at approval time (`fin_approve_refund` in the finance actions — see Payments Endpoints (§1.1.8)), not before. The 201 response states this explicitly: the refund is pending approval and no money has moved yet.

## The webhook's role: `charge.refunded`

Refunds initiated in the Stripe dashboard (or by any path outside the admin route) still get recorded. `handleChargeRefunded` in `src/app/api/stripe/webhook/route.ts` writes a `payment_transactions` row: `transaction_type: 'refund'`, `provider_transaction_id` = the charge's `payment_intent`, **negative** `amount` (-refundAmount), `status: 'completed'`, metadata carrying `charge_id`, `refund: true`, and the original charge amount. It does not touch `commerce_refunds` — the ledger is the system of record for dashboard-initiated refunds, and reconciling those against `commerce_refunds` rows (join on `processor_transaction_id` = Stripe refund id vs `metadata.charge_id`) is a real operational task, not an automatic one.

## Disputes

`commerce_disputes` is live in the schema. A `charge.dispute.created` webhook event does not write a dispute row — it files a Support Desk ticket via `fileDisputeTicket` (`src/lib/support/webhook-intake.ts`): category `payments`, priority `urgent`, deduplicated on `metadata->>'stripe_dispute_id'` so retried webhooks do not double-file. The ticket resolver walks dispute → charge (Stripe API) → `customers."stripeCustomerId"` → `crm_customers` to attach the buyer; unresolved disputes file as `external` with the Stripe ids in metadata. `charge.dispute.closed` appends the outcome to the existing ticket (`noteDisputeClosed`) rather than filing a new one. See Webhook Event Schemas (§1.1.15) for the full event contract.

## Seller returns — `GET/POST /api/seller/returns`

The seller portal's returns surface probes rather than assumes (`src/app/api/seller/returns/route.ts`). It checks `information_schema` for `return_requests`, `return_rules`, `refunds`, `commerce_refunds`, and `disputes`, scopes each to the signed-in seller (`seller_id` column or `metadata->>'seller_id'`), and returns honest empty states for tables that are not there or cannot be scoped. `POST /api/seller/returns/rules` writes a seller's return rule — and returns an explicit **501** ("Return rules storage is not wired yet — your rule was not saved") when the table is not present, rather than a false success. The database does carry `seller_return_requests` / `seller_return_rules` definitions, but neither is exposed on the live REST surface, and the seller routes read them through direct pg — treat the seller returns flow as partially wired and verify before integrating.

## Rules that hold across all paths

1. Stripe first, database second. The database row is the record; Stripe is the money. Never reverse the order.
2. A refund references `payment_id` (money back to the buyer) or `store_credit_id` (credit issued) — never both, never neither.
3. Refund amounts must not exceed the payment's unrefunded balance — enforced in application code, not by constraint.
4. Refunds go through `commerce_refunds`; a refunded payment keeps its `refunded` status and is never edited in place.
5. The approval threshold gates non-Stripe refunds before any money moves; the Stripe path has no threshold because the money moves at `stripe.refunds.create` time.
6. Inspection disposition does not automatically restock — `restock` is a manual inventory movement (see Inventory Endpoints (§1.1.4)).

Related: Inventory Endpoints (§1.1.4), Orders Endpoints (§1.1.5), Fulfillment Endpoints (§1.1.6), Payments Endpoints (§1.1.8), Webhook Event Schemas (§1.1.15).
