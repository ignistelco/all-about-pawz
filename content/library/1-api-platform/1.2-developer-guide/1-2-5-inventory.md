---
number: "1.2.5"
title: "Inventory"
slug: "inventory"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-5-inventory.md"
---

# Inventory

Inventory on the Platform answers one question the customer asks a hundred ways: can I buy this right now? The Platform is a dropship marketplace — it does not hold stock; suppliers do — so inventory is a signal read from suppliers, cached on the variant, and revalidated before money moves. Every integration that touches availability needs to understand that chain, because the failure mode is not "wrong number in a table," it is "sold something the supplier cannot ship."

There is no standalone inventory table. `commerce_inventory` does not exist in the schema; querying it returns `PGRST205`. Do not retry — fix the request.

## Reading availability

The sellable signal lives on the variant row, in `attributes`: `in_stock` (boolean), `stock_quantity` (number, often null — many suppliers report only in or out, not counts), and `allow_backorder` (whether the sale may proceed at zero stock).

A product is buyable when the variant's `in_stock` is true, or when `allow_backorder` is true and your integration is prepared to communicate a delay honestly. Treat `stock_quantity` as "approximately this many" where present — the supplier's warehouse does not hold units for your cart.

Check the product-level flags too: a variant can report in-stock while the product is deactivated, and the product's `is_sellable`, `is_purchasable`, and `is_active` win. Read both records, every time.

## The supplier stock endpoints

For CJ Dropshipping, per-product stock comes from `GET /product/stock/getInventoryByPid?pid=`, which returns per-warehouse figures — total, CJ-owned, and factory inventory per warehouse. That distinction is the delivery promise: a US-warehouse unit ships in days, a factory unit ships in weeks, and your integration should know which one it is quoting.

For PetDropshipper, availability arrives through the feed sync rather than a live endpoint.

The rule for both lanes: the cached signal on the variant is what the storefront shows; the live supplier check is what happens before the order is submitted to the supplier. Never present the cached signal as a guarantee, and never skip the live check before committing an order. `createSupplierOrders` in `src/lib/supplier-orders.ts` reads the SKU's `standard_cost` at split time for the same reason — cost and availability are re-read at the moment of commitment, not trusted from earlier in the flow.

## The sync design

Inventory syncs run through the `feed-sync` edge function (`supabase/functions/feed-sync/index.ts`), and it is worth reading, because it is the Platform's real sync discipline, not a diagram.

1. The function pulls `products.json` feeds, paginated with `?limit=250&page=`.
2. It upserts into a staging table.
3. It runs a strict mapping into the enterprise tables — `erp_products`, `erp_product_variants`, `erp_product_skus`, `commerce_catalog_items`, `commerce_product_media`.

Settings come from `app_settings` via `getSetting` — the runtime control plane: `sync.enabled`, `sync.interval_minutes`, `sync.rate_limit_backoff_minutes` — read at runtime, with no redeploy. The sync runs on a five-minute cadence under those settings. The tenant id is a module constant.

The design is diff-first: each product's sync state is hashed (title, price, stock, images) and unchanged products are skipped — roughly ninety percent on a typical run — so stock changes propagate within minutes while the sync does not waste budget re-reading the catalog. Category placement never changes on re-sync: taxonomy is merchandising, and the sync does not merchandise.

If your integration maintains its own inventory cache, do the same — hash, compare, skip. And respect the backpressure: when a supplier answers `429`, the Platform marks that lane rate-limited for thirty minutes and keeps the others moving. A rate-limited supplier is a signal to wait, not to retry harder.

## Writing inventory

Direct writes to availability fields are restricted, because the supplier is the source of truth and the sync owns the fields. The legitimate writes are narrow: a seller correcting a signal the supplier got wrong (with an audit trail), or a manual override during a known supplier outage (time-boxed, labeled, and reverted when the supplier recovers).

Every manual inventory write carries who made it, why, and when it expires — an override without an expiry becomes false the moment the supplier's stock changes. If you find yourself wanting to write inventory regularly, what you actually want is a feed (see Feeds and Bulk Data (§1.2.17)): become a supplier lane, and the sync machinery handles the rest.

## Reservations and oversell

The Platform does not hard-reserve supplier stock at cart time — it cannot, because the stock is not the Platform's. The protection against oversell is ordering discipline: revalidate availability between checkout and supplier order submission, and if the revalidation fails, fail the order cleanly with a clear customer message and an immediate refund — not a silent backorder.

For operations where the Platform does hold stock (grooming consumables, salon inventory), standard reservation semantics apply: decrement on order, restore on cancellation, and never let two checkouts consume the same unit. Know which world your integration lives in — supplier stock is a signal, owned stock is a ledger — and do not apply one world's rules to the other.

## What to build

- **Integrating a warehouse or a supplier:** expose a stock endpoint or feed the sync can read on its cadence, report per-warehouse quantities where you have them, and answer revalidation checks fast — the checkout path waits on you.
- **Building a storefront or a shopping agent:** read the variant attributes, display availability honestly ("in stock" versus "ships from supplier"), and handle the revalidation-failure path as a first-class flow, not an error page.

Inventory integrations earn trust by being conservative: better to show "low stock" and deliver fast than to show "in stock" and apologize later.
