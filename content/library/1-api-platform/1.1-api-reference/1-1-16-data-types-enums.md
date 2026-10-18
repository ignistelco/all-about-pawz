---
number: "1.1.16"
title: "Data Types and Enums"
slug: "data-types-and-enums"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-16-data-types-enums.md"
---

# Data Types and Enums

This document covers the column types returned by PostgREST and the observed values in the Platform's status and type columns. Values seen in rows are stated as observed values; values taken from documentation elsewhere are stated as the intended contract, and the two are labeled.

## Column types

| PostgREST type | Meaning | Notes |
|---|---|---|
| `string(uuid)` | UUID | Primary keys, foreign keys |
| `string(text)` | Unbounded text | Names, statuses, codes — case-sensitive |
| `number(numeric)` | Arbitrary-precision decimal | All money and quantities; never float |
| `integer` / `smallint` | Integers | Counts, sort orders |
| `boolean` | True/false | Feature and state flags |
| `string(timestamptz)` | ISO 8601 with timezone | All `*_at` columns |
| `string(date)` | ISO 8601 date | Period bounds, expirations |
| `string(character)` | Single character | `currency` on price lists |
| `array(text[])` | Text array | Tags, evidence URLs |
| `jsonb` | JSON document | `metadata`, `attributes`, `payload`, `settings` |

Money is `numeric` paired with a separate currency column. IDs are UUID except legacy surfaces like `commerce_orders.id`, which is text (`ORD-…` — see Glossary (§1.1.24)). There are no true Postgres enums in the spec: PostgREST renders enum types as plain `string`, so the spec never carries allowed values. What follows is what the rows contain, sampled on October 14, 2026.

## Observed vocabularies

Where the observed set is clearly closed it is labeled as such; otherwise it is labeled free text. Row counts are shown in parentheses.

### Catalog

- `erp_products.product_type` (1,000 sampled): `supplier_dropship` 992, `physical` 8. Closed in practice: two values only.
- `commerce_catalog_items.item_type` (1,000 sampled): `dropship` 971, `product` 29. Mirrors `product_type` with different vocabulary — note the mismatch (`supplier_dropship` vs `dropship`).
- `taxonomy_nodes.status` (all 436): `published` 428, `archived` 7, and 1 row in a pre-publication state.
- `taxonomy_nodes.node_type` (all 436): `subcategory` 297, `department` 47, `category` 86, `animal` 6. The six `animal` nodes are the root species trees (dog, cat, fish, bird, reptile, small animal).
- `brands.status` (all 401): every brand row sits in a pre-publication state — none is published, which matters for any seller-side brand-gating logic (see Brand and Manufacturer Endpoints (§1.1.12)).
- `commerce_price_lists.code` (all 1): `RETAIL`.
- `commerce_price_lists.list_type` (all 1): `retail`.

### Orders and payments

- `commerce_orders.status` (all 12): `PAYMENT_PENDING` 4, `pending` 3, `shipped` 1, and 4 rows in a pre-publication state. The mixed case is present in the data — `PAYMENT_PENDING` rows sit next to `pending` rows.
- `commerce_orders.payment_status` (all 12): `unpaid`.
- `commerce_orders.fulfillment_status` (all 12): `UNFULFILLED` 4, `pending` 7, `shipped` 1.
- `commerce_payments.status` (all 34): `succeeded` 25, `pending` 7, `refunded` 1, `cancelled` 1.
- `commerce_refunds.status` (all 2): `completed`.
- `commerce_gift_cards.status` (all 6): `active` 3, `converted` 1, `replaced` 1, `cancelled` 1.

### Sellers

- `sellers.status` (all 1): `approved`.
- `sellers.seller_type` (all 1): `first_party`. The single row is the Platform itself.

### Fulfillment and returns

- `erp_return_authorizations.status` (all 1): `inspection`.
- `erp_fulfillment_orders.method`: free text per schema intent — observed values in documentation include `ship`, `pickup`, `local_delivery`, but no closed set is enforced. The table was empty of rows at sampling.

### Inventory

- `erp_inventory_balances.inventory_status`: free text per warehouse state — no closed set in the spec or data.
- `erp_inventory_movements.movement_type`: free text — the documented working vocabulary is `receipt`, `sale`, `adjustment`, `transfer`, `return` (see Inventory Endpoints (§1.1.4)).

### Telehealth and triage

- `vet_leads.urgency` (route-validated, not database-constrained): `EMERGENCY`, `URGENT`, `ROUTINE`, `INFO` — enforced by `src/app/api/vet-leads/route.ts` (anything else is coerced to `ROUTINE`).
- `pawzly_chat_messages.role`: `user`, `assistant` (as written by the chat route).
- `state_vcpr_rules.state_code`: two-letter US state codes, 51 rows.
- Chat response `urgency` (application contract from `src/app/api/pawzly/chat/route.ts`): `INFO` and `EMERGENCY` are produced in code; other levels arrive from the deployed `triage-chat` function.

### Idempotency

- `commerce_idempotency.operation` (free text): observed operational value `pos_sale` from `completePosSale` in `src/lib/enterprise/pos.ts`.

### Empty tables (vocabulary not yet observable)

`sellers` beyond the single row, `seller_payouts`, `seller_listings`, `seller_appeals`, `seller_disputes`, `seller_violations`, `commerce_webhook_events`, `commerce_carts`, `commerce_subscriptions`, `erp_shipments`, `stripe_pending_charges`. Their status columns accept text; the documented lifecycles in Orders Endpoints (§1.1.5) through Payments Endpoints (§1.1.8) are the intended vocabularies — code against them, but expect the first rows to confirm.

## Additional closed sets

The October 14, 2026 sampling recorded three vocabularies:

1. `commerce_gift_cards.status` — closed set of four: `active`, `converted`, `replaced`, `cancelled`.
2. `commerce_refunds.status` — `completed` only (2 rows).
3. `vet_leads` route-level urgency vocabulary — four values, code-enforced (route, not constraint).

## Conventions

- Status columns are lowercase snake_case by convention (`pending`, `succeeded`, `refunded`). Uppercase values in the data (`PAYMENT_PENDING`, `UNFULFILLED`) are legacy or test rows — normalize on write, tolerate on read.
- Boolean flags (`is_active`, `active`, `sellable`, `purchasable`, `ecommerce_enabled`, `pos_enabled`) are the visibility mechanism, not status strings. A product can be `status: published` and still invisible if `ecommerce_enabled` is false.
- `*_type` columns (`product_type`, `item_type`, `node_type`, `seller_type`, `movement_type`) are categorical; `status` columns are lifecycle state. The two are not interchangeable — a filter on the wrong family silently returns nothing.
- Case-sensitivity matters: `pending` and `PAYMENT_PENDING` are different rows' reality on the same column. Any normalization job must run as an explicit migration, not a filter assumption.
