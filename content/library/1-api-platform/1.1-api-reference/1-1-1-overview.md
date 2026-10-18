---
number: "1.1.1"
title: "Overview"
slug: "overview"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-1-overview.md"
---

# Overview

This document covers the two API surfaces of All About Pawz, the base URLs for each surface, the resource model, the multi-tenancy rule, and the conventions that apply across the API Reference (§1.1).

## Access

API access is issued by the Company and is limited by seller type — manufacturer and supplier accounts receive API access for importing data; other account types use the Seller Center and file imports. The governing instrument is the Developer Agreement (§2.7.1); the Developer API Terms (§2.7.2) govern use.

## The two surfaces

The Platform has no separate API server. It has two API surfaces that work together.

**Surface 1: Next.js route handlers.** `src/app/api/*` in the repository — 393 `route.ts` files as of October 14, 2026, of which 244 sit under `src/app/api/admin/`. These run in the Next.js app router on the storefront host and hold the application logic: authentication gates, multi-tenant resolution, Stripe flows, email, and anything that needs secrets. A route handler is the only thing that may touch the `service_role` key.

**Surface 2: Supabase PostgREST and RPC.** `https://qdgfkxbkqcnuhckhvhzd.supabase.co/rest/v1` — the database exposed over HTTP. The OpenAPI document for this surface listed 694 table and view definitions and 72 RPC paths as of October 14, 2026; the counts move as migrations land. Tables accept `GET`, `POST`, `PATCH`, and `DELETE`. Stored procedures are called as `POST /rest/v1/rpc/{function}` with a JSON body of named arguments. Supabase Auth (GoTrue) lives at `https://qdgfkxbkqcnuhckhvhzd.supabase.co/auth/v1`.

PostgREST reads data; route handlers decide. The shop checkout (`POST /api/shop/checkout`, `src/app/api/shop/checkout/route.ts`) re-verifies every product and price server-side from the enterprise schema (`erp_products`, `erp_product_skus`, `commerce_catalog_items`, `commerce_prices`, `commerce_product_media`) via `listCatalogProducts()` in `src/lib/enterprise/catalog.ts` — client-sent prices are never trusted — then writes the order to both `commerce_orders` and the legacy `orders` table, then creates the Stripe Checkout Session. A direct PostgREST integration could write an order row, but it could not safely do the price re-verification or the Stripe handshake. Use the route handler for flows; use PostgREST for data.

A third, smaller surface exists: seven Supabase Edge Functions in `supabase/functions/`:

| Function | Purpose |
|---|---|
| `api-plp` | Category listing: category slug required; parameters for pet, brand, price range, sort, 24 per page; returns products, totals, and brand and price facets |
| `api-pdp` | Product detail by slug or id |
| `api-recommendations` | Cross-sell by category, upsell by brand |
| `api-salon-favorites` | Premium-tier flag |
| `feed-sync` | Supplier feed ingestion into the enterprise tables via a staging table |
| `send-email` | Email sending via Resend, no SDK |
| `sync-worker` | Drains the `sync_jobs` queue every 5 minutes, syncing products to Stripe and Algolia |

The repository copies of `api-plp` and `api-pdp` contain a stale `applyMarkup × 1.55` and must not be deployed as they stand; the current frontend reads through RPCs and stored prices instead. See Catalog Endpoints (§1.1.3).

## Base URLs

| Surface | Base URL |
|---|---|
| Next.js route handlers | `https://<storefront-host>/api/*` |
| REST and RPC (PostgREST) | `https://qdgfkxbkqcnuhckhvhzd.supabase.co/rest/v1` |
| Auth (Supabase GoTrue) | `https://qdgfkxbkqcnuhckhvhzd.supabase.co/auth/v1` |
| OpenAPI document | `GET https://qdgfkxbkqcnuhckhvhzd.supabase.co/rest/v1/` with `Accept: application/openapi+json` |

The OpenAPI document is generated from the schema. It is the authoritative endpoint list — see OpenAPI Spec (§1.1.22). This reference describes the platform-relevant subset; the full surface includes internal ERP, CRM, and accounting tables that a storefront integration does not use.

## What the route handlers cover

The top-level groups under `src/app/api/`, with route counts as of October 14, 2026:

| Group | Routes | What it does |
|---|---|---|
| `admin/*` | 244 | Admin back office — products, brands, orders, CRM, accounting, trust and safety, analytics, franchise, locations. Every route is gated (see Authentication Endpoints (§1.1.2)). |
| `customer/*` | 19 | Customer portal data (orders, profile, subscriptions) |
| `seller/*` | 11 | Seller portal: dashboard, products, orders, returns, shipping, support |
| `shop/*` | 10 | Storefront commerce: checkout, cart, catalog reads |
| `auth/*` | 17 | Session-cookie authentication: login, logout, portal session, Google OAuth, per-portal sign-ins |
| `docs/*` | 5 | Policy and help corpus API: articles, sections, domains, audiences |
| `stripe/*` | 2 | Stripe Connect webhooks and account flows |
| `subscriptions/*` | 4 | Recurring subscriptions (free shipping is a subscriber benefit) |
| `cron/*` | 3 | Scheduled jobs invoked by the platform scheduler |
| `pawzly/*`, `support/*`, `analytics/*`, and others | remainder | AI triage, support desk, miscellaneous |

The page routes mirror this split: `src/app/(site)` is the public storefront (shop, products, grooming, policies, docs), `src/app/(portals)` holds the admin, customer, employee, and seller portals, and `src/app/(education)` is the LMS.

## Resource model

The commerce chain runs through the enterprise schema:

```
erp_products → erp_product_variants → erp_product_skus → commerce_catalog_items
                                                              → commerce_prices (per price list)
```

One family or SPU is one `erp_products` row. Displayed price is computed once at write time — supplier cost × 1.55 plus shipping — and stored in `commerce_prices.price`. Read-time code must never multiply. PetDropshipper items use weight-tiered shipping; CJ items use quoted destination freight; manual overrides (`manual_override=true`) are never overwritten; there is exactly one current price per `(catalog_item_id, price_list_id)` — upsert, never blind-insert. The legacy flat tables (`products`, `product_variants`, `product_media`, `product_nodes`) are dead and must not be used as current. See Catalog Endpoints (§1.1.3).

## Multi-tenancy rule

Every data table carries `tenant_id` (UUID). The marketplace tenant is `b2a3b20c-9816-5518-92db-f9395c063acd` (slug `all-about-pawz` in the `tenants` table). Tenant resolution is a code pattern repeated across the repository:

- Storefront and seller flows: `const TENANT_ID = process.env.SUPABASE_TENANT_ID || "b2a3b20c-9816-5518-92db-f9395c063acd"` — see `src/app/api/shop/checkout/route.ts:45` and the identical `TENANT_ID()` helper in `src/lib/crm/enterprise.ts`.
- Admin routes: `resolveTenantId(req)` in `src/lib/admin-api.ts` reads the `pawz_active_tenant` cookie (set by the tenant switcher at `POST /api/admin/tenants/active`) and falls back to `ADMIN_TENANT_ID()`, which is the same environment-variable-or-default-UUID expression, with the marketplace UUID as the default value.

The `service_role` key bypasses Row-Level Security (RLS), so server-side code must always pass the tenant explicitly — in PostgREST calls as `?tenant_id=eq.<uuid>`, in RPC calls as `p_tenant_id`. Missing tenant scope with a privileged key is a data-leak bug. The route handlers follow this discipline: `src/lib/supabase.ts` builds the server client from `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` and never ships it to the browser.

## Conventions

- **Methods.** Tables: `GET` (read), `POST` (insert), `PATCH` (update), `DELETE` (delete). RPCs: `GET` for no-argument or simple-argument functions, `POST` with a JSON object of named arguments (for example `{"search_query": "bed", "result_limit": 20}`).
- **Authentication.** Two headers on every PostgREST call: `apikey: <anon-or-service-key>` and `Authorization: Bearer <jwt-or-service-role-key>`. See Authentication Endpoints (§1.1.2).
- **Timestamps.** All `*_at` columns are `timestamptz`, ISO 8601, for example `2026-10-14T10:42:32Z`.
- **Money.** `numeric` columns (`price`, `amount`, `total`). No floats; format client-side.
- **IDs.** UUIDs for platform tables; `commerce_orders` and `commerce_order_items` use `text` IDs.
- **Soft state.** Most tables use `is_active`, `active`, or `status` flags rather than hard deletes.
- **Errors.** PostgREST errors are JSON: `{"code": "...", "details": "...", "hint": "...", "message": "..."}`. Route handlers return `{"error": "..."}` with the HTTP status. See Error Codes (§1.1.17).

## Versioning

There is no URL versioning (`/v1`, `/v2`). The PostgREST surface is the database schema: additive changes (new tables, columns, RPCs) are backward compatible; renames and drops are breaking and are announced in the Changelog (§1.1.23). Clients must tolerate unknown fields in responses. The Next.js surface versions implicitly with deploys — the route inventory above is a snapshot, not a contract.

## Operational routes

Three small route groups keep the platform running. `src/app/api/cron/` holds the scheduled jobs — `recurring-invoices`, `subscription-reminders`, `tenant-backups` — invoked by the platform scheduler, not by users. `src/app/api/revalidate/` (plus `revalidate-shop`, which the brand routes call via `revalidateShop()` after writes) clears the ISR cache so admin edits surface on the storefront without a redeploy.

Most admin list endpoints share one helper, `adminList(table, opts)` in `src/lib/admin-api.ts`: schema (default `public`), `search` over `searchCols`, `limit` (default 100), `offset`, `order` (default `created_at.desc`), arbitrary `filters`, and tenant scoping unless `noTenant` is set. A new `GET /api/admin/*` list route follows these parameters — the accounting statements route (`search` over `statement_number` and `status`) is the pattern. The standard failure mode is the gate, not the query: an unauthenticated caller gets the 401 from `requireModuleApi` before any SQL runs.

## Where to go next

Authentication Endpoints (§1.1.2) explains the session-cookie architecture and the admin and module gates. Catalog Endpoints (§1.1.3) through Pricing Endpoints (§1.1.9) cover the commerce chain end to end: catalog, inventory, orders, fulfillment, returns, payments, pricing. Analytics Endpoints (§1.1.10) covers the financial RPCs and analytics actions. Pagination and Filtering (§1.1.19) covers pagination and filtering syntax for PostgREST calls.

Questions about API access: support@aapawz.com.
