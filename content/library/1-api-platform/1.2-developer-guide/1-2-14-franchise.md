---
number: "1.2.14"
title: "Franchise Integrations"
slug: "franchise-integrations"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-14-franchise.md"
---

# Franchise Integrations

This guide covers building integrations for franchise locations on All About Pawz: the tenant contract every franchise integration follows, how data moves between the franchisor and a franchisee, how money is set up per location, and what franchisor and location tooling each build. The offer and sale of a franchise are governed by the Franchise Disclosure Document; this guide covers integration mechanics only, makes no representation about earnings, and promises nothing about whether or when a location opens.

## Start with the tenant contract

The platform is multi-tenant: one codebase and one database serve the marketplace, the grooming businesses, and each franchise location as separate tenants.

1. Every row in every data table carries `tenant_id`, and row-level security enforces that a credential sees only its own tenant's rows. The database enforces this; it is not a filter your integration applies, so a defect in your query cannot expose another tenant's customers.
2. The marketplace itself is a tenant. Each franchise location is a tenant. The grooming business is a tenant.
3. Server code resolves the tenant through `TENANT_ID()` in `src/lib/crm/enterprise.ts`. It reads the environment first and falls back to the marketplace tenant when `SUPABASE_TENANT_ID` is not set. The fallback exists so development renders; in production the environment variable is always set. If your integration writes franchise data to the marketplace tenant, check the environment first.
4. When your integration authenticates, it authenticates as a tenant, or as the platform operating across tenants with the platform's own elevated credential and an explicit tenant context on each request.
5. Never cache data across tenant boundaries, never join across tenants, and never expose a tenant selector to anyone who is not entitled to use one. Tenant confusion is a data breach, not a display defect.
6. The service-role key bypasses row-level security entirely — see Authentication and Authorization (§1.2.2). For that reason, every `withPg` query in the franchise paths passes the tenant explicitly: the key does not scope the query for you.

## The franchise relationship

A franchisee's tenant is linked to the franchisor's tenant as its parent through `parent_tenant_id`.

- The parent provides the brand and its assets, the service catalog and pricing templates, the operating procedures, and the shared platform services: payments, marketing tools, and analytics.
- The franchisee provides the location, the staff, the customers, and local execution.
- Data flows downhill by design. The franchisor publishes a service, a price, or a promotion; the franchisee inherits it and may override within the allowed bands. A local price override is legitimate; deleting a core service is not.
- Data does not flow uphill without consent. The franchisor sees aggregate performance across locations, not individual customer records. Franchisee customer data stays in the franchisee's tenant.
- The promotions module in `src/lib/enterprise/promotions.ts` implements the downhill pattern: a promotion's scope is a set of catalog products and/or taxonomy nodes, so a franchisor-level promotion can target exactly the part of the catalog a location inherits.

## Money per tenant

Franchise money runs per tenant through Stripe Connect, in `src/lib/stripe-connect.ts`.

1. `tenant_stripe_accounts` holds one row per tenant: `stripe_account_id`, `charges_enabled`, `payouts_enabled`, and `onboarding_complete`, which tracks Stripe's `details_submitted`.
2. The master tenant and every franchise tenant link their own bank account through Stripe Connect onboarding. Bank details are collected and held by Stripe; they are never typed into or stored in the application.
3. The `account.updated` webhook keeps the cached flags in sync through `syncTenantStripeAccountByStripeId`.
4. If you build franchise payouts or payroll funding, treat this table as the source of truth for whether a tenant's money setup is ready. Gate on `charges_enabled` and `payouts_enabled`, not on whether the tenant profile is filled in.

## Application and provisioning

Franchise signup is an application flow. The Franchise Disclosure Document controls the offer and sale of the franchise; nothing in this guide, in the portal, or in any integration content is an earnings representation, and no step in this flow is a promise that a location will open.

1. The applicant provides business details, location, ownership, and background information.
2. The franchisor reviews and approves the application.
3. Approval provisions the tenant: users, roles, the inherited catalog, the location record, the default settings, and the Stripe Connect onboarding link.
4. Provisioning is idempotent and auditable. Re-running it for an existing franchise is a no-op, and every provisioned resource records its origin.
5. Post-approval setup is the franchisee's checklist — staff, hours, services offered at the location, local overrides. Your integration's job is to make the checklist completable, not to complete it silently. A franchise that opens with the wrong hours because the system defaulted them is a franchise that blames the platform for its first bad review.

## Operating across locations

- The franchisor's view is aggregate: revenue by location, service mix, customer satisfaction, and brand-standard compliance, computed across the tenants the franchisor is entitled to see, never by breaking tenant isolation.
- Location switching in operational tools sets the tenant context explicitly. Every write carries the active tenant, and the interface always shows which location is active.
- Shared services — the booking engine, payment processing, and marketing automation — run once at the platform level and serve all tenants. A franchise integration consumes them; it does not reimplement them per location.

## What to build

- **Franchise management:** tenant provisioning, the inheritance-and-override model for catalog and pricing, aggregate reporting across entitled tenants, and brand-standard compliance checks.
- **Location operations:** tenant-scoped customers, appointments, staff, and inventory, with the location context always visible.
- **Franchisor finance:** the per-tenant Connect readiness flags, and the general ledger functions described in Analytics (§1.2.11) scoped per tenant for location profit-and-loss reporting.

Questions about a franchise integration: support@aapawz.com.
