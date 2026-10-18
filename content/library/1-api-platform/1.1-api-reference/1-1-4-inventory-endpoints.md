---
number: "1.1.4"
title: "Inventory Endpoints"
slug: "inventory-endpoints"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-4-inventory-endpoints.md"
---

# Inventory Endpoints

Inventory is an append-only movement ledger, not a quantity column. A quantity in stock is never updated directly. A row is written stating what happened — `opening`, `sale`, `receive`, `adjustment`, `damage`, `scrap`, `ship` — and stock is always a derivation from those rows.

Access through the developer API is issued by the Company and is limited to manufacturer and supplier accounts, for importing, under the Developer Agreement (§2.7.1). The admin surface below states its own module permission; nothing in this document grants broader access.

## The ledger: `erp_inventory_movements`

Every stock change lands in `erp_inventory_movements`: `tenant_id`, `movement_type`, `sku_id`, `warehouse_id`, quantity, unit_cost, `source_type`, `source_id`, reason, `occurred_at`. Live columns also include `from_location_id`, `to_location_id`, `lot_id`, `serial_number_id`, `total_cost`, `metadata`, `performed_by`.

**Quantity is always positive** — there is a `CHECK (quantity > 0)` on the column. Direction is encoded entirely in `movement_type`. Reads subtract the outbound types (`'sale'`, `'damage'`, `'scrap'`, `'ship'`) and add everything else. A negative quantity is rejected by the constraint; a removal is recorded only as a positive-quantity row under a removal type. `src/lib/enterprise/catalog.ts` documents an incident here: a negative-delta adjustment was silently failing the CHECK, so `adjustInventory()` now converts any negative delta into a positive quantity under a removal movement type (the caller's own type if it already removes, else `'sale'` — the same shape the checkout webhook uses), preserving the requested type in the reason text.

### Who writes movements

A search of the entire repository for `apply_stock_movement` callers returns exactly one result: nothing in `src/` or `supabase/functions` calls it. It exists in `supabase/schema.sql` as a SECURITY DEFINER function operating on legacy `inventory_items` / `inventory_transactions` tables. It has no writers of its own and nothing invokes it; references to it in older documents do not describe the current system. The writers that exist are:

- **`decrementInventoryForCartItems()`** in `src/lib/enterprise/catalog.ts` — called by the Stripe webhook after a successful shop payment (`checkout.session.completed`). For each cart line it resolves `catalog_item_id` → `sku_id` and inserts one `movement_type='sale'` row with a positive quantity, `source_type='ecommerce_order'`, `source_id` = the commerce order id. The comment in the code is explicit: this is the only way stock decreases at the moment of sale. No flat integer column is touched anywhere.
- **`adjustInventory()`** in the same file — the admin manual-adjustment path. It handles the sign convention above and returns the new on-hand.
- **`createCatalogProduct()`** — writes an `opening` movement when a product is created with `openingStock > 0`, recording the catalog item id as the source. The opening-stock load that seeded the store wrote 1,526 `opening` movements for the in-store shelf products.
- **`POST /api/admin/inventory`** — the admin inventory actions route (stock-in, adjustments).

All of them resolve the warehouse with `ensureMainWarehouse()`, which upserts the `erp_warehouses` row `(tenant_id, code='MAIN')` and returns its id. Today every movement resolves to MAIN; per-location stock does not exist in the movements model.

### Availability math

Two derivations answer "how much can be sold," at different points:

1. **The movement-ledger derivation (storefront sale path):**

   ```sql
   SUM(CASE WHEN movement_type IN ('sale','damage','scrap','ship')
            THEN -quantity ELSE quantity END)
   ```

   This is what `getStockOnHand()`, `adjustInventory()`'s return value, and the CJ variant selector (`getProductVariantsByCjPid`) use. The variant selector's `inStock` flag is this sum `> 0` for the variant's SKU.

2. **The `erp_stock_levels` view (admin path):** live columns are `tenant_id`, `sku_id`, `warehouse_id`, `location_id`, `on_hand`, `reserved`, `allocated`. The admin inventory route (`GET /api/admin/inventory`) reads per-warehouse `on_hand` and `reserved` from this view, defaulting to the tenant's MAIN warehouse. There is also `erp_inventory_availability`, which computes `GREATEST(on_hand − reserved − allocated − picked − packed, 0)` per SKU per warehouse.

The distinction matters: the storefront's grid cards do **not** use the ledger derivation. `queryEnterpriseTaxProducts` reads `COALESCE((erp_product_variants.attributes->>'in_stock')::bool, true)` — a merchandising boolean carried on variant attributes, defaulting to true. A product can show `in_stock: true` on the grid while its ledger balance is zero, or the reverse, depending on which writer set the flag. The CJ variant selector uses the ledger; the grid uses the flag. Availability logic must state which source it means — the flag is fast merchandising state, the ledger is the financial record.

### Reservation discipline — and what is missing

The schema has the columns (`reserved`, `allocated` on `erp_stock_levels`; the `erp_inventory_availability` view subtracts them), and the schema defines an `erp_inventory_movement_type` enum that includes `reserve`, `allocation`, `deallocation`, `pick`, `pack`, `ship` — but **no code path in the repository writes a reserve movement at add-to-bag or checkout time.** Stock is decremented at `checkout.session.completed`, after payment succeeds.

Consequences:

- **Oversell window.** Between the moment two buyers see `inStock: true` and the webhook firing, nothing holds units. Two concurrent checkouts for the last unit both succeed at payment; both write `sale` movements; the ledger goes negative. Hard protection on low-stock SKUs requires a reservation write at checkout-session creation (a `reserve` movement with the session id in `source_id`, released or converted to `sale` on webhook outcome) — that build does not exist. Whether to build reservation-at-checkout is an open commercial and user-experience decision for the Company.
- **Webhook failure.** If Stripe fires `checkout.session.completed` and the webhook is down, the order is paid and recorded in `commerce_orders` but the `sale` movements never land — stock stays inflated. The `decrementInventoryForCartItems` function's `source_id` (the commerce order id) is the idempotency key for a reconciliation job: any paid order without matching `sale` movements needs a replay. There is currently no automated reconciliation — this is a runbook item, not a live job.
- **Double-fire.** If the webhook processes the same event twice, `decrementInventoryForCartItems` writes the `sale` movements twice. The webhook must deduplicate on Stripe event id before calling it. See Idempotency Keys (§1.1.20) for the pattern.

### The balance table with no writer

`erp_inventory_balances` exists in the schema with `on_hand`, `reserved`, and related columns — and it has **no live writer and zero rows for the master tenant**. An older version of the admin inventory GET read `on_hand` from this table, so every stocked product displayed 0. The current admin route reads the movement ledger via `erp_stock_levels` instead. Do not read `erp_inventory_balances` for current stock; do not write to it. A future balance writer requires a migration that seeds it from the ledger first.

### Dropship vs. in-store

The catalog splits on `erp_products.metadata->>'fulfillment_type'`:

- **`in_store`** — the Company holds the units on its shelves (the admin route defines membership as the `in_store` flag OR having movement-ledger history, because the opening-stock load wrote movements without setting the flag). The stock math above applies.
- **`supplier_dropship`** — the supplier ships it; the Company holds no stock. The admin inventory route's `dropship` tab shows these products with supplier and cost but no on-hand column, because there is nothing to count. Storefront availability for dropship SKUs comes from the feed's `in_stock` attribute, not the ledger.

Brand gating (purchase order plus manufacturer authorization) applies to marketplace sellers only and never to first-party dropship — it gates onboarding, not inventory, so it never touches these endpoints. See Governance Endpoints (§1.1.11) and Brand and Manufacturer Endpoints (§1.1.12).

### The admin inventory surface

`GET /api/admin/inventory?tab=instore|dropship&q=&page=&warehouse_id=` (50 per page, module-gated `inventory:read` via `requireModuleApi`). The in-store tab returns per-SKU `on_hand` and `reserved` from `erp_stock_levels` at the selected warehouse (defaulting to MAIN), plus `reorder_point` and bin locations from `erp_warehouse_locations` where nonzero stock sits. Bin-level quantities read null today because per-location stock does not exist in the movements model — the interface shows '—' until that build lands. The dropship tab shows name, SKU, brand, unit price, cost, and supplier (joined from `vendors` on `metadata->>'supplier_id'`).

See also: Catalog Endpoints (§1.1.3) (where the storefront surfaces stock and availability flags), Orders Endpoints (§1.1.5) (the commerce order that triggers the decrement), Fulfillment Endpoints (§1.1.6) (pick, pack, and ship movements), Webhook Event Schemas (§1.1.15) (the `checkout.session.completed` webhook contract), Data Types and Enums (§1.1.16) (movement-type enums), Idempotency Keys (§1.1.20) (idempotency for the decrement webhook).
