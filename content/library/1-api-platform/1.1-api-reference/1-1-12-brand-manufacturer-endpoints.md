---
number: "1.1.12"
title: "Brand and Manufacturer Endpoints"
slug: "brand-and-manufacturer-endpoints"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-12-brand-manufacturer-endpoints.md"
---

# Brand and Manufacturer Endpoints

Two tables carry the word "brand," they do different jobs, and older documentation blurred them. An integration that writes to the wrong one is wrong from the first call. Brand gating for sellers is governed by the Brand Gating Policy (Sellers) (§2.3.48) and the Brand Gating Policy (§2.4.3); this document states the endpoint mechanics.

**`brands`** (15 columns) is the *policy* brand table: `id, tenant_id, name, slug, description, logo_url, website, pricing_tier, owner_seller_id, status, published_at, created_at, updated_at, product_count, wholesale_confirmed`. This is the table the brand-gating machinery reads — `product_has_live_brand()` checks `brands.status = 'published'` — and the table that holds the wholesale signals (`pricing_tier`, `wholesale_confirmed`, `owner_seller_id`). All 401 live rows carry the pre-publication status value: no brand has been published through this table.

**`commerce_brands`** (10 columns) is the *merchandising* brand table: `id, tenant_id, name, slug, logo_url, description, is_active, sort_order, created_at, updated_at`. This is what the admin brand CRUD routes write and what the storefront admin lists read. One row live. No publish state, no tiers — `is_active` and `sort_order` only.

The storefront product surface denormalizes the brand onto the catalog item itself: `commerce_catalog_items` carries a `brand` text column (plus `brand_id`), and `src/lib/enterprise/catalog.ts` filters and searches on it directly (`listCatalogProducts`, `searchEnterpriseProducts`, `queryEnterpriseTaxProducts` — the `brands?: string[]` filter lowercases and matches `COALESCE(brand, '')`). The admin products route (`src/app/api/admin/products/route.ts`) loads `commerce_brands` once and joins `brand_name`/`brand_slug` onto each product row in JavaScript so the admin table renders without a second round-trip. Logos are served from `logo_url` as absolute URLs; the brand-logo program updates `logo_url` matching on `name`.

Access through the developer API is issued by the Company and is limited to manufacturer and supplier accounts, for importing, under the Developer Agreement (§2.7.1). The routes below state their own module permissions as implemented; nothing in this document grants broader access.

## Admin brand CRUD

`GET /api/admin/brands` / `POST /api/admin/brands` (`src/app/api/admin/brands/route.ts`), gated on `requireModuleApi("products_services", "write")` for writes. Operates on `commerce_brands` — the route's own header comment says so.

- `GET` lists every brand, `sort_order` ascending then `name` ascending.
- `POST` accepts either JSON — `{ name, slug?, logo_url?, description?, is_active?, sort_order? }`, slug auto-derived from the name when omitted — or `multipart/form-data` with a `file` field. The file is uploaded to the `cms-media` storage bucket at `brands/<timestamp>-<rand>-<safename>.<ext>` (filename sanitized, extension allow-listed to alphanumerics, 60-char cap), and the resulting *public* URL (`/storage/v1/object/public/cms-media/...`) is stored as `logo_url`. The upload uses the service key server-side; if the upload fails, the brand is still created without a logo rather than returning a 500.
- `PATCH /api/admin/brands/[id]` accepts the same two content types (logo replacement via multipart). Coerces `sort_order` to a number and `is_active` to a boolean; stamps `updated_at`.
- `DELETE /api/admin/brands/[id]` refuses with **409** when any `commerce_products` row references the brand via `brand_id`. Delete the products' brand references first, or deactivate instead of deleting.

## Where the gate actually runs

The live-brand gate is real code, and it does not run where an integrator might expect. It is enforced by `trg_product_before()` in `supabase/schema.sql` — a `BEFORE` trigger on the **legacy `products` table**:

```sql
IF NEW.status = 'published' THEN
  IF NEW.brand_id IS NULL THEN
    RAISE EXCEPTION 'Product "%" needs a brand before it can be published', NEW.name;
  END IF;
  -- First-party dropship bypasses marketplace brand gating (separate system).
  IF NEW.fulfillment_type IS DISTINCT FROM 'supplier_dropship' THEN
    IF NOT product_has_live_brand(NEW.id, NEW.brand_id) THEN
      RAISE EXCEPTION 'Product "%" cannot be published: its brand is not live in any of the product''s categories', NEW.name;
    END IF;
  END IF;
  ...
END IF;
```

Three things to notice. First, publishing requires *a* brand — a null `brand_id` raises immediately. Second, the dropship bypass is on `fulfillment_type = 'supplier_dropship'` (the column on the products row, not a separate product-type field): first-party dropship is a separate system from marketplace sellers, and brand gating — purchase order plus manufacturer authorization, Amazon-style — applies to marketplace sellers only, never to the dropship lane. Third, the check itself:

```sql
-- product_has_live_brand(p_product uuid, p_brand uuid) → boolean
SELECT EXISTS (
  SELECT 1
    FROM product_nodes pn
    JOIN taxonomy_nodes pnode ON pnode.id = pn.node_id
    JOIN brand_placements bp  ON bp.brand_id = p_brand AND bp.status = 'published'
    JOIN taxonomy_nodes bn    ON bn.id = bp.node_id
    JOIN brands b             ON b.id = bp.brand_id AND b.status = 'published'
   WHERE pn.product_id = p_product AND paths_related(pnode.path, bn.path));
```

A brand is "live" for a product when the brand has a **published placement** (`brand_placements.status = 'published'`) on a taxonomy node whose path is related to one of the product's own nodes, **and** the `brands` row itself is `status = 'published'`. Placement is per category subtree, not global — a brand can be live in Dog > Food and not yet published in Cat > Toys. The RPC is exposed to `anon`, `authenticated`, and `service_role` alike:

```
GET /rest/v1/rpc/product_has_live_brand?p_product=<uuid>&p_brand=<uuid>
```

The caveat, stated plainly: this trigger and function operate on the legacy tables (`products`, `product_nodes`, `taxonomy_nodes`, `brand_placements`, `brands`). No equivalent trigger was observed on `erp_products` or `commerce_catalog_items` in `supabase/schema.sql`, and no application-side brand check was observed in `createCatalogProduct` (`src/lib/enterprise/catalog.ts`), the admin products route, or the seller products route. On the enterprise path, brand publish-state is currently the application's responsibility — treat the RPC as the check to call, not a guarantee the database enforces. This gap must be closed before the marketplace seller launch, or the gate is documentation rather than enforcement.

## Revalidation: the cascade that demotes

`revalidate_brand(p_brand uuid)` (`supabase/schema.sql`) is the cascade that runs when a brand's standing changes. In order, it:

1. Removes the `published` status from `brand_placements` rows for the brand where supply fails (`NOT brand_supply_ok(brand_id, node_id)`).
2. Returns the `brands` row from `published` to its pre-publication status where the brand's overall supply fails (`NOT brand_supply_ok(id, NULL)`).
3. Demotes every published `products` row under the brand to its pre-publication status where the brand is no longer live for it (`NOT product_has_live_brand(p.id, p.brand_id)`).

Placements lose `published` where supply fails, the brand loses `published` when its overall supply fails, and every published product under the brand is demoted where the brand is no longer live for it. It fires from three places: the brands table trigger (on status changes), `trg_seller_status` — when a seller leaves `approved`, their offers are suppressed to `'suppressed'` and every brand they hold an authorization for is revalidated — and authorization changes. The operational rule: never publish a brand by flipping `status` alone. Run `revalidate_brand` first; it is idempotent and it is the only path that keeps placements, brand, and products consistent.

```
POST /rest/v1/rpc/revalidate_brand        Body: {"p_brand": "<uuid>"}
```

The supply primitives underneath: `brand_supply_ok(p_brand uuid, p_node uuid DEFAULT NULL)` → boolean (true when `brand_supply_source(...)` is not null) and `brand_supply_source(p_brand, p_node)` → the supply detail behind the check. Both are callable as RPCs:

```
GET /rest/v1/rpc/brand_supply_ok?p_brand=<uuid>&p_node=<uuid>
GET /rest/v1/rpc/brand_supply_source?p_brand=<uuid>&p_node=<uuid>
```

`p_node` is optional on the health check (null = whole-brand health).

## Seller brand authorizations

**`seller_brand_authorizations`** (12 columns, verified): `id, seller_id → sellers, brand_id → brands, authorization_type` (text — wholesale authorization, MAP agreement, etc.), `evidence_url` (the purchase order or authorization letter), `status, valid_from, valid_until, reviewed_by, reviewed_at, created_at, updated_at`. This is the proof a marketplace seller may sell a brand — authorization-gated brands require a current, reviewed row before the seller's listings publish. Zero rows live, and no API route writer was observed in `src/app/api/` — the write path does not exist until a route is built (what would verify it: a POST under `/api/admin/sellers/` or `/api/admin/brands/` inserting with `reviewed_by`/`reviewed_at` stamped). Two rules for whoever builds it: `evidence_url` must resolve to the actual authorization document — a row without evidence is not an authorization — and an expired `valid_until` means unauthorized. The listing pipeline must check validity dates, not just row existence.

## Read views and merchandising

`v_brand_facets`, `v_brand_pages`, `v_brand_publish_status` are read views for brand listing pages and publish state (all present in the live OpenAPI schema description; `v_brand_publish_status` exposes 10 columns). Query them like tables: `GET /rest/v1/v_brand_publish_status?tenant_id=eq.<uuid>`.

`POST /rest/v1/rpc/apply_salon_favorite_rules` — applies the Salon Favorite merchandising rules across the catalog; takes no arguments and returns an integer count of affected rows. The premium tier (Big Barker as the anchor; expensive beds and grooming flagged `is_salon_favorite`) is merchandising, not gating — it never blocks a publish.

## Rules

1. Write merchandising brands to `commerce_brands` via the admin routes. Write policy brands to `brands`. They are not interchangeable.
2. Never publish a brand row by flipping `status` alone — run `revalidate_brand` first.
3. The dropship lane (`fulfillment_type = 'supplier_dropship'`) bypasses the live-brand check by design. Marketplace sellers never bypass it.
4. On the enterprise path, call `product_has_live_brand` in application code before publishing — the database trigger covers only the legacy table.
5. An authorization without evidence, or past `valid_until`, is not an authorization.
