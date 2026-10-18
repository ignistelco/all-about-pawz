---
number: "1.1.3"
title: "Catalog Endpoints"
slug: "catalog-endpoints"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-3-catalog-endpoints.md"
---

# Catalog Endpoints

The storefront does not read the catalog through PostgREST. Product listing, detail, search, navigation, and category endpoints are served by Next.js server code that runs SQL directly against Postgres (`pg` pool, server-side only) in `src/lib/enterprise/catalog.ts`, plus two deployed edge functions. A description of the catalog as a set of generic REST endpoints does not match the implementation; this document states the actual path from browser request to database row.

Access through the developer API is issued by the Company and is limited to manufacturer and supplier accounts, for importing, under the Developer Agreement (§2.7.1). The routes below state their own session and role requirements as implemented; nothing in this document grants broader access.

## The read path

`src/lib/enterprise/catalog.ts` is the module everything routes through. It is server-only (`import "server-only"`, direct `pg` client via `withPg`), so the database connection never reaches the browser. The shape it returns is `CatalogProduct`, and every storefront surface — product listing grids, the product detail page, search suggestions, the checkout verifier — consumes it:

- **Identities:** `id` = `commerce_catalog_items.id` (the storefront's primary key), `productId` = `erp_products.id`, `skuId` = `erp_product_skus.id`, `sku` (human-readable code), `slug` (stored in `commerce_catalog_items.metadata.slug`).
- **Pricing (cents):** `priceCents`, `compareAtPriceCents`, `salePriceCents` (equal to `priceCents` when on sale, else null), `isOnSale`. Resolution is stated in full in Pricing Endpoints (§1.1.9). In short: retail price from `commerce_prices`, falling back to `erp_product_skus.unit_price`.
- **Media:** `media[]` from `commerce_product_media` (sorted by `sort_order`, primary first), `image` = primary URL.
- **Stock:** `stock` = signed sum of `erp_inventory_movements.quantity` for the SKU. The computation is stated in Inventory Endpoints (§1.1.4).
- **Visibility:** `visible` = `active && ecommerce_enabled && metadata.is_hidden !== true`.

### Where the visibility rule lives

Visibility is enforced in the SQL itself, in the `LIST_SQL` constant shared by `listCatalogProducts()`, `getCatalogProductById()`, and `getCatalogProductBySlug()`:

```sql
WHERE ci.tenant_id = $1
  AND ci.ecommerce_enabled = true
  AND ci.active = true
```

That is the entire gate: wrong tenant, disabled for e-commerce, or inactive — the row never leaves the database. Two points integrators miss:

1. `LIST_SQL` does **not** filter on `ci.sellable`. A catalog item that is active and e-commerce-enabled but not sellable (a service line item or a not-yet-launched SKU) still comes back from `getCatalogProductById()`. The sellable check is added downstream where it matters: the listing grid query (`queryEnterpriseTaxProducts`) and the checkout verifier (`src/app/api/shop/checkout/route.ts`) both add `ci.sellable = true`. A new surface built on `getCatalogProductById()` alone must apply the sellable filter itself.
2. `is_hidden` lives in `erp_products.metadata` and is only a display flag on the `CatalogProduct` object (`visible`), not a SQL filter. Admin tooling can see hidden products; public surfaces check `visible`.

### Price, stock, and media joins inside LIST_SQL

Three joins do the work in one query:

- **Price:** `LEFT JOIN commerce_prices` on `catalog_item_id`, where `price_list_id` is the row in `commerce_price_lists` for this tenant with `code = 'RETAIL'` and `active = true`, and `(valid_to IS NULL OR valid_to >= now())`. Expired price rows are invisible. If no retail row exists, the SKU's `unit_price` stands in — the fallback that keeps hand-created admin products purchasable.
- **Stock:** `LEFT JOIN (SELECT sku_id, SUM(quantity) AS qty FROM erp_inventory_movements GROUP BY sku_id)`. The movement table stores quantity as always-positive with direction in `movement_type`, so this sum as written is a raw total; the signed-sum convention is documented in Inventory Endpoints (§1.1.4).
- **Media:** a `LEFT JOIN LATERAL` over `commerce_product_media` aggregating to JSON, ordered by `sort_order` then `is_primary DESC`.

The query is ordered by `(ci.metadata->>'sort_order')::int ASC NULLS LAST, ci.name ASC` — merchandisers control position with a `sort_order` metadata key; 99 is the conventional default set at write time.

## The product listing grid: taxonomy-scoped query

Category pages do not page through the catalog. They call `queryEnterpriseTaxProducts({ nodeIds, sort, page, perPage, filters })`, and that function builds a query in four stages:

1. **Scope expansion.** A recursive CTE walks `taxonomy_nodes` from the requested node ids down through all descendants. The catalog's live-taxonomy mapping is `commerce_catalog_items.metadata.taxonomy_node_ids` (a JSONB array of node UUIDs), probed with the `?|` operator against the expanded scope. One product can legitimately sit under both the dog and cat trees — taxonomy placement is a merchandising signal, not a filter, and the query handles that without deduplication tricks at this stage.
2. **Review aggregates pre-grouped once.** A `review_agg` CTE aggregates `product_reviews` (`visible = true`) per product id in a single pass. A per-row LATERAL re-scan of the reviews table for every catalog row timed out on large aisles (~90s on throttled compute), so the single pass is deliberate.
3. **Variant-group deduplication.** `ROW_NUMBER() OVER (PARTITION BY ci.metadata->>'slug' ORDER BY price ASC NULLS LAST, created_at DESC)` picks one card per slug — the cheapest active listing becomes the card for the slug. CJ products with many variants collapse to one card this way.
4. **Filters, sort, page** applied over the `ranked` CTE, with a second count query for totals.

Grid-level visibility is stricter than the base list: `active = true AND sellable = true AND ecommerce_enabled = true`, non-empty slug, `price > 0`. Sorts: `best-selling`, `newest`, `price-asc`, `price-desc`, `top-rated` (`top-rated` sorts by the best-seller flag, not by rating).

**Caching and the failure mode it protects against.** The grid query is the most expensive read in the storefront, wrapped in a 5-minute SWR cache (`cached(key, TAX_GRID_TTL_MS, ...)`). On a database failure, `buildGridResult` throws rather than returning an empty grid, because an empty result would be parked in the cache and serve "no products" to every visitor for five minutes. The throw means `cached()` never caches the rejection, earlier results keep being served, and callers already `.catch(() => null)`.

`queryEnterpriseFacetRows(nodeIds)` returns brand, price, and stock rows for the scoped set (capped at 20,000) to power the facet rail — it reuses the same grid SQL without pagination.

## The product detail page

Two code paths serve product detail:

- **`getProductVariantsByCjPid(cjPid)`** populates the variant selector for CJ products: one product = one cj_pid = multiple variant records. Each row carries price (retail price or SKU unit price, coalesced to integer cents), compare-at price, primary image, `inStock` (signed ledger sum > 0), `isActive`, and `cj_vid`. Labels are extracted from names with regex heuristics (", Blue" → "Blue", size patterns), falling back to the first 40 characters of the name.
- **The `api-pdp` edge function** (`supabase/functions/api-pdp/index.ts`): `GET` with `?slug=` (matched via `metadata->>slug`) or `?id=`, gating `active = true AND sellable = true`, then joining `commerce_catalog_items` → `erp_product_skus` (+ variant attributes) → all SKUs for the product → `commerce_product_media` → `erp_products` → reviews → breadcrumbs walked up from `taxonomy_node_ids`.

Two facts about `api-pdp`:

1. Its reviews read the legacy **`reviews`** table (`is_published = true`), not `product_reviews` (which the grid uses, `visible = true`). The same product has two review sources, depending on the surface. This is a known inconsistency, not a design choice.
2. Its `applyMarkup()` multiplies `unit_price` by `pricing.markup_multiplier` from `app_settings`, defaulting to **2.00** when the setting is missing. That is an outdated runtime markup calculation, and it contradicts the write-time pricing rule in Pricing Endpoints (§1.1.9) (price is computed once at write; readers never multiply). Do not treat `api-pdp`'s `price` field as the displayed price — the displayed price is `CatalogProduct.priceCents` via `commerce_prices`.

## The `api-plp` function

`supabase/functions/api-plp/index.ts` requires a warning of its own. Its header comment claims it is grounded in the live schema, but the code reads `taxonomy_nodes`, `product_nodes`, `products`, `product_variants`, `product_media`, and `product_reviews` — the legacy flat tables that the enterprise migration retired. The deployed version of this function queries tables no longer in use and returns empty. The live storefront does not route through it; the grid query above is the real path. Do not build new integrations against `api-plp`. Resurrecting it means re-pointing it at the enterprise tables (or removing it in favor of `queryEnterpriseTaxProducts`).

## Search

`GET /api/shop/search?q=...&limit=8` (header type-ahead) has a two-part design:

1. **Algolia first.** The `aapawz_products` index (~9.6k items) is the index of record for the search bar — sub-50ms, zero Supabase load. This is a Company directive, not a default.
2. **Enterprise RPC fallback.** If Algolia is unconfigured, errors, or returns zero hits, the route falls back to `searchEnterpriseSuggestions()`, which calls the `search_enterprise_products(query, limit, offset, tenant)` RPC (trigram + ILIKE over name, brand, and description, with typo tolerance), then hydrates each hit with the RETAIL price and primary image in the same resolution the grid uses, deduplicating by slug.

The RPC's PostgREST signature takes named arguments (`p_tenant_id`, `result_limit`, `result_offset`, `search_query`); the repository calls it positionally as `(q, limit, offset, tenant_uuid)` in raw SQL. Results are cached in-process for 60 seconds at both parts, and the route never returns a 5xx — an empty dropdown is preferable to a broken one, so every failure path resolves to `{ q, items: [], source: "error" }`.

The full results page uses `searchEnterpriseProducts()` with the same RPC, then applies brand and price filters, sort, and pagination over the ranked hits in code, and returns brand facets (top 30 by count).

## Navigation and categories

- `GET /api/shop/nav` returns the live taxonomy tree for the shop flyout and mega menu. The source of truth is `taxonomy_nodes` via `getTaxonomyTree()` (`src/lib/shop/taxonomy-db.ts`); the static `SHOP_NAV_TAXONOMY` is an instant-paint fallback only. Nodes carry slug, name, product counts, and path; images resolve server-side (curated static assets win for dog and cat, `hero_image_url` fills gaps). Cached with a 300-second revalidation.
- `GET /api/shop/categories` returns the public category tree with visible-product counts rolled up per node, plus the customer-facing route (`/shop/dog/grooming/combs`-style) for every node, so consumers link real URLs instead of legacy `/shop/category/<slug>` redirects.

## Catalog sync to Stripe and Algolia

Two mechanisms keep external indexes in step with the catalog:

- `POST /api/shop/products/sync` (`src/app/api/shop/products/sync/route.ts`) — manual and batch sync of products to Stripe. For each product: create or update the Stripe product (name, description, image), then reuse the linked Stripe price when it is still active and its `unit_amount` matches the catalog price exactly; otherwise create a new price and deactivate the old one (non-fatal on failure). Failures never abort the batch — they land in `failed[]`. The route writes the linkage back via `repo.update("products", ...)` — the legacy flat table, not the enterprise metadata the sync worker uses. This is a second, older Stripe-linkage write path.
- `supabase/functions/sync-worker/index.ts` — the queue-driven worker. It pulls up to 50 pending jobs from `sync_jobs` via the `get_pending_sync_jobs` RPC (`FOR UPDATE SKIP LOCKED`), then syncs each to Stripe and/or Algolia. Retry is up to 3 attempts, then dead-letter. Delete operations archive the Stripe product (`active=false`, preserving history) rather than deleting it. One defect: the worker's price lookup does `.eq('price_list_id', 'retail')`, comparing the column against the literal string `'retail'` — but the read path resolves the RETAIL list's actual UUID. If `price_list_id` is a UUID foreign key (as the live schema shows), that lookup returns nothing and the job throws "Invalid price". Verify against the live schema before relying on the worker's Stripe path.

See also: Authentication Endpoints (§1.1.2) (checkout is gated on session, never anonymous), Inventory Endpoints (§1.1.4), Orders Endpoints (§1.1.5), Payments Endpoints (§1.1.8), Pricing Endpoints (§1.1.9), Webhook Event Schemas (§1.1.15), Data Types and Enums (§1.1.16), Pagination and Filtering (§1.1.19), and the OpenAPI reference for raw table access (§1.1.22).
