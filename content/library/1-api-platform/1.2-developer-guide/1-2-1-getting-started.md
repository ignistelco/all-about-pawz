---
number: "1.2.1"
title: "Getting Started"
slug: "getting-started"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-1-getting-started.md"
---

# Getting Started

All About Pawz is a custom-built pet marketplace, not a Shopify store with plugins. One Next.js codebase (`src/`) serves the storefront at unleashe.com, the grooming salon at aapawz.com, the customer, employee, seller, and admin portals, the learning center, and about sixty API routes under `src/app/api/`. One Supabase project holds the database behind all of it. If you understand two things — how the application talks to the database, and how the database is shaped — you can build on this platform: a seller integration, a franchise dashboard, a shopping agent, a marketing automation.

## Start with issued credentials

API access is issued by the Company. There is no self-serve sign-up, no open developer registration, and no self-serve key generation. Access is limited by seller type: manufacturer and supplier accounts receive credentials for importing data. Access and use of the API are governed by the Developer Agreement (§2.7.1) and the API Access Tiers (§2.7.2). This guide begins from issued credentials.

1. Confirm the account that will hold the integration is an eligible seller type — a manufacturer account or a supplier account.
2. Tell the Company what you are building, which domains you need, and what data the integration will import. Direct the request to support@aapawz.com.
3. Receive scoped credentials: exactly the domains requested, no broader.
4. Store the credentials server-side, in a secret manager, injected at deploy time. A credential never appears in a browser, in client code, or in a code repository.

The principle holds throughout: declare your intent, receive credentials against that declaration, and request broader scopes when your needs grow instead of working around the ones you have.

## How the application reaches the database

The codebase uses two data-access styles, and you need to know which one you are looking at.

The first is PostgREST, Supabase's auto-generated REST API: `https://qdgfkxbkqcnuhckhvhzd.supabase.co/rest/v1/<table>?select=...`. The `repo` helper in `src/lib/repo.ts` wraps this — it maps friendly resource names to tables (`products` → `commerce_products`, `orders` → `orders`, `commerce_orders` → `commerce_orders`) through the `CmsResource` type and the `TABLE` record, and it caches reads via `src/lib/cache.ts`. When the Supabase keys are not set, `repo` reads return empty results so the site still renders — which means "the API returned nothing" sometimes means "the key is missing," not "the table is empty."

The second style is direct Postgres through `withPg` in `src/lib/crm/enterprise.ts`, which opens a `pg` client, retries the connection up to five times, and runs raw SQL. Money code lives here: `src/lib/enterprise/pos.ts` (the POS sale writer), `src/lib/card-payments.ts` (counter card payments), and `src/lib/supplier-orders.ts` (the supplier order splitter).

Rule of thumb: reads and simple writes go through `repo` and PostgREST; anything that needs a transaction, a join the REST API cannot express, or exact SQL semantics goes through `withPg`.

## Tenancy

Tenancy is not optional. Every data table carries `tenant_id`, and row-level security enforces isolation. The marketplace tenant is `b2a3b20c-9816-5518-92db-f9395c063acd`; server code defaults to it via `TENANT_ID()` in `src/lib/crm/enterprise.ts` (it reads `SUPABASE_TENANT_ID` first, and falls back to the constant). Franchises are child tenants linked by `parent_tenant_id`. Your integration always operates in an explicit tenant context.

The service-role key bypasses row-level security entirely — that is why it lives only in server code (`src/lib/supabase.ts` builds the server client with `SUPABASE_SERVICE_ROLE_KEY`), never in the browser, and never in a code repository.

## The API routes to call

The route handlers under `src/app/api/` are the platform's working API surface. The ones that matter most:

- `POST /api/checkout` — creates the order and the Stripe Checkout Session. See Orders (§1.2.6) and Payments (§1.2.9).
- The Stripe webhook at `src/app/api/stripe/webhook/route.ts` — the money pipeline: `checkout.session.completed`, `payment_intent.succeeded`, `charge.refunded`, `invoice.paid`. See Payments (§1.2.9) and Webhooks (§1.2.16).
- `src/app/api/pawzly/chat/route.ts` — the Pawzly triage assistant. See Veterinary and Pharmacy Integrations (§1.2.15) and AI Agents and MCP (§1.2.20).
- `src/app/api/subscriptions/*` — the Bath Club membership flows.
- The edge functions `supabase/functions/api-plp` and `api-pdp` — category and product-detail APIs, 24 items per page.

There is no versioned public gateway; these routes are what the platform's own frontends call, and they are what your integration calls too.

## Your first call

Against the PostgREST API, listing sellable enterprise products looks like this:

```
GET https://qdgfkxbkqcnuhckhvhzd.supabase.co/rest/v1/erp_products?select=id,name,brand,is_sellable&is_sellable=eq.true&is_active=eq.true&limit=5
Authorization: Bearer <issued credential>
apikey: <issued credential>
```

A `200` returns a JSON array. Every collection works the same way: `select` picks columns, query parameters filter (`eq`, `neq`, `gt`, `lt`, `like`, `in`), `limit` and `offset` page, and `order` sorts.

Two failures you will meet in the first hour: `401` means the credential is wrong or corrupted — and corruption is common enough to check first, because a single mangled character reads exactly like a revoked credential. `404` with code `PGRST205` means the table or column is not in the schema. The full field manual for failures is Troubleshooting (§1.2.24) — read it once now.

## Who builds what

Four integration shapes cover nearly everything. Seller integrators sync a seller's ERP, warehouse, or accounting system against the platform's tables, under the credentials the Company issued for that account. Solution providers build multi-seller products — repricers, review tools, shipping optimizers — on the same surface. Franchise operators drive multi-location businesses against the tenant model (see Franchise (§1.2.14)). AI agent builders — including the platform's own Pawzly — read catalog and order data inside the disclosure and metering contract (see AI Agents and MCP (§1.2.20)).

The guides that follow are organized by domain, not by audience; where a guide is audience-specific, it says so.

## What to read next

Authentication and Authorization (§1.2.2) for the portal session model and the credential rules. Core Concepts (§1.2.3) for the shared vocabulary: tenancy, pagination, idempotency, errors. Then the domain guide you need: Catalog (§1.2.4), Orders (§1.2.6), Payments (§1.2.9), or AI Agents and MCP (§1.2.20).
