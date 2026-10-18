---
number: "1.2.4"
title: "Catalog"
slug: "catalog"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-4-catalog.md"
---

# Catalog

The catalog has a strict shape, and confusing its parts is the root of every catalog bug: **products describe, variants differentiate, SKUs transact, catalog items sell.**

One product family is one row in `erp_products`. Its variants — size, flavor, count — are rows in `erp_product_variants`, with the machine detail in the `attributes` JSONB column (`sku`, `price`, `in_stock`, `stock_quantity`, `weight_grams`, `allow_backorder`, `compare_at_price`, and dimensions where the supplier provided them). There are no `option_size` or `option_color` columns; a write to variant columns that do not exist fails, and the schema is telling you that you are in the wrong place.

Each purchasable combination is a row in `erp_product_skus` — the inventory-tracked, barcode-bearing record. Each SKU surfaces as one row in `commerce_catalog_items`: `name`, `description`, the customer-facing `sku` string, `sku_id` back to the SKU row, `item_type` (live value `dropship`), and tenant scope. The catalog item is what the storefront renders and the cart accepts.

## Reading the product record

`erp_products` holds the family: `name`, `brand` (text), `description`, `product_type` (live value `supplier_dropship`), and the three sellability flags `is_sellable`, `is_purchasable`, and `is_active`. A customer can buy the product only when all three are true — each answers a different question (offered? transacting? not archived?), so check all three.

The `metadata` JSONB carries the operational attachments: `slug` and `handle` for URLs, `supplier_id` (PetDropshipper `3ca6dd5a-3291-4c95-916f-acff25b77b2e`, or the CJ lane), `fulfillment_type`, `stripe_product_id` and `stripe_price_id` for payments, and `autoship_eligible` for subscriptions. `default_unit_price` is the reference cost basis, not the selling price — the selling price lives downstream in `commerce_prices`, stored at write time (see Pricing (§1.2.10)).

## The legacy read path

The deployed checkout at `src/app/api/checkout/route.ts` does `repo.get("products", productId)` — and the `repo` `TABLE` map sends `"products"` to the legacy `commerce_products` table — then requires `product.stripePriceId` before it will sell. The Pawzly chat route has the same history: its header comment notes that the `triage-chat` edge function "still reads the legacy `products` table and returns nothing," which is why product picks are resolved in the route itself against `search_enterprise_products`.

The rule is explicit: the enterprise schema is the standard, and the flat tables are legacy. If you are building anything new, read `erp_products` → `commerce_catalog_items`. If you are debugging checkout or triage recommendations, know that those paths still read the old tables — that is a migration to finish, not a pattern to copy.

## How the storefront lists products

Category pages do not query the database directly. They call the `api-plp` edge function (`supabase/functions/api-plp/index.ts`): a `GET` with `category` (slug, required), and optional `pet`, `brand`, `price_min`, `price_max`, `sort=best|price_asc|price_desc|newest`, and `page` (24 per page). It returns `{ products[] (card fields), total, page, pages, facets: { brands[], price_buckets[] } }` and it always filters by the requested category — it never returns the whole catalog.

Badges follow a strict priority, one maximum: SALE → SALON FAVORITE → NEW → BEST SELLER (`badgeFor` in the function source). If your integration renders product cards, match this contract: same page size, same badge priority, same facet shape.

A catalog item with no taxonomy placement exists but is unreachable by browsing; a catalog item with no current price row exists but cannot be sold. Both are data-quality problems to alert on, not edge cases to silently skip.

## Taxonomy placement

`product_taxonomy_nodes` maps products to `taxonomy_nodes`, with `is_primary` marking the primary placement. The taxonomy is animal-first — dog, cat, fish, bird, reptile, and small animal trees — and the same product legitimately appears in more than one tree. Do not treat multi-placement as duplication. Category pages, facets, and breadcrumbs derive from this mapping.

If your integration moves products between categories, it writes here — and it never changes a product's category as a side effect of a price or stock sync. Category is merchandising; syncs do not merchandise. The feed-sync function states the same rule: "category never changes on re-sync."

## Brands

The `brands` table is the manufacturer directory: `name`, `slug`, `logo_url`, `website`. Product rows carry brand as text; the table is the authority. Brand pages are real routes — `src/app/(site)/shop/brands/page.tsx` and `src/app/(site)/shop/brands/[brand]/page.tsx` — and there is an admin surface at `src/app/(portals)/admin/brands/page.tsx`.

When you render a brand, use the table's `logo_url`, link the `website`, and match on brand `name`, not a guessed slug — names are the stable key the Platform curates. The import pipeline normalizes brand names against the directory at ingestion; if your integration supplies products, supply the brand name exactly as the directory holds it and flag mismatches rather than creating near-duplicate brands. "KONG" versus "Kong" splits facets, dilutes brand pages, and makes gating unenforceable. Brand gating — which sellers may list which brands — is stated in Brand and Manufacturer (§1.2.13), not here: the catalog records the brand; the gating rules decide who sells it.

## Writing to the catalog

Most integrations read; few should write. Product creation flows through the supplier import pipeline — feed → staging → normalization → ERP tables. The `feed-sync` edge function writes `erp_products`, `erp_product_variants`, `erp_product_skus`, `commerce_catalog_items`, and `commerce_product_media` directly.

Direct inserts into `erp_products` bypass deduplication, taxonomy mapping, and price computation — they create exactly the duplicate-listing problems the pipeline exists to prevent. If your integration supplies products, it supplies a feed (see Feeds and Bulk Data (§1.2.17)) and the pipeline does the rest. The legitimate direct writes are merchandising metadata your integration owns, and even those go through review, because the catalog is shared truth.

## Staying in sync

Do not poll the catalog tables on a timer. For replication, use the feed and bulk path (§1.2.17); for change notifications, use webhooks (§1.2.16). If you must poll, track a high-water mark on `updated_at` — and understand that you are building a weaker version of what the Platform already offers.

Syncs are diff-first by design: hash the fields you care about, skip what has not changed, and never rewrite an identical row. Rewrites churn `updated_at`, invalidate caches, and create phantom "changes" downstream.
