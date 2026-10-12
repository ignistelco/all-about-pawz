# Algolia Setup — aapawz.com

**App ID:** `3WFT3UN75F`
**Architecture:** Algolia = search bar ONLY. On-page recommendations come from internal analytics rails.

## Indices

### `aapawz_products` (existing, 18,684 records)
Product catalog for the header type-ahead.

**Record shape:**
```json
{
  "objectID": "uuid",
  "name": "Product Name",
  "slug": "product-slug",
  "brand": "Brand Name",
  "price_cents": 1299,
  "compare_at_cents": null,
  "image": "https://…",
  "images": ["https://…"],
  "taxonomy_node_ids": ["uuid", …]
}
```

**Current settings (via API):**
- `searchableAttributes`: `["name", "slug", "unordered(price_cents)"]`
- `attributesForFaceting`: `["brand", "taxonomy_node_ids"]`
- `customRanking`: none

**Recommended changes (apply via dashboard or Admin key):**
- Add `"brand"` to `searchableAttributes` → `["name", "brand", "slug"]`
  (currently brand searches like "Bocce's" don't match well)
- Add `customRanking: ["desc(price_cents)"]` as a placeholder until sales/popularity data is available

**Data quality issues (fix at index time):**
- Some records have `price_cents: 0` — the search API filters these out
- Names have `" - Default"` suffixes and `(CJ…)` junk — cleaned at read time via `cleanProductName()`
- Brand may be empty or a supplier name — nulled at read time via `displayBrand()`

### `aapawz_categories` (new — created by sync script)
Category tree for browse/search.

**Record shape:**
```json
{
  "objectID": "cat:<uuid>",
  "slug": "dry-food",
  "name": "Dry Food",
  "display_name": "Dry Dog Food",
  "parent_id": "<uuid>",
  "level": 2,
  "path": "Dog Supplies > Food > Dry Food",
  "path_slugs": ["dog-supplies", "food", "dry-food"],
  "product_count": 42,
  "hero_image_url": "https://…"
}
```

**Settings (applied by sync script):**
- `searchableAttributes`: `["name", "display_name", "path", "slug"]`
- `attributesForFaceting`: `["level", "parent_id", "path_slugs"]`
- `customRanking`: `["desc(product_count)"]`

## Code

### `src/lib/algolia.ts` (server-only)
- `getAlgoliaClient()` — lazy singleton using the Search API key
- `searchAlgoliaProducts(query, limit)` — type-ahead product search
- `mapAlgoliaHit(hit)` — maps Algolia hits to the dropdown shape (cleans names, nulls supplier brands, drops zero-price items)
- `cleanProductName(name)` — strips `(CJ…)` and `" - Default"` suffixes
- `CATEGORIES_INDEX_SETTINGS` — recommended settings for the categories index

### `/api/shop/search` (updated)
1. Tries Algolia first (`source: "algolia"`)
2. Falls back to DB RPC on Algolia failure or empty results (`source: "db"`)
3. In-process 60s cache per term
4. Never 5xxs — returns `{ q, items: [], source: "error" }` on total failure

The header search (`src/components/site/header-search.tsx`) is unchanged — it already consumes `{ items }` from this endpoint.

## Sync Scripts

### `scripts/sync-algolia-categories.ts`
Syncs the Supabase category tree → `aapawz_categories`.

```bash
ALGOLIA_ADMIN_API_KEY=<admin-key> \
SUPABASE_SESSION_POOLER=<pooler-url> \
npx tsx scripts/sync-algolia-categories.ts
```

**Requires:** Algolia **Admin** API key (write access). Get it from:
Algolia Dashboard → Settings → API Keys → Admin API Key.

**What it does:**
1. Reads `taxonomy_nodes` (falls back to `pet_product_categories`)
2. Builds parent chains → `path`, `path_slugs`, `level`
3. Counts products per node via `commerce_catalog_items.metadata->'taxonomy_node_ids'`
4. `replaceAllObjects` to `aapawz_categories` (clean sync)
5. Applies recommended index settings

## Keys

| Key | Scope | Where |
|-----|-------|-------|
| Search API Key | Read-only | `ALGOLIA_SEARCH_API_KEY` env, or fallback in `src/lib/algolia.ts` (public) |
| Admin API Key | Read + Write | `ALGOLIA_ADMIN_API_KEY` env ONLY — never in code, never committed |

## Investigation Findings (2026-10-12)

### Why search was not rendering
The header search dropdown fetches `/api/shop/search`, which used the DB RPC `search_enterprise_products` with `DEFAULT_TENANT()`. The tenant fallback was the null UUID `00000000-0000-0000-0000-000000000001`, which matches zero rows → the API returned `{ items: [] }` → the dropdown showed "No matches". Fixed by setting the real tenant `b2a3b20c-9816-5518-92db-f9395c063acd` (now also wired to Algolia as primary).

### Why images were small in search
The dropdown product image was hardcoded to `h-9 w-9` (36×36px) in `header-search.tsx`. Enlarged to `h-14 w-14` (56×56px).

### Why Pawzsly AI was not showing images
The chat API (`/api/pawzly/chat`) was failing entirely with "Something went wrong" (AI gateway unreachable — `AI_GATEWAY_API_KEY` missing/service down). When the API fails, it returns `products: []` → no product cards → no images. The image pipeline itself is correct: `searchEnterpriseProducts` selects `image` from `commerce_product_media`, the API maps `image: p.image`, and both chat UIs render `product.image`. Fix the gateway and images appear.
