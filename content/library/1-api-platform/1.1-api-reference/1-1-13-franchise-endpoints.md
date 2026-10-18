---
number: "1.1.13"
title: "Franchise Endpoints"
slug: "franchise-endpoints"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-13-franchise-endpoints.md"
---

# Franchise Endpoints

The franchise model is tenants throughout. The parent company is a tenant; each franchise location is a child tenant linked by `parent_tenant_id`; the business-facing record lives in `franchise_locations` and the legal terms in `franchise_agreements`. RLS, module permissions, and every admin list already scope by `tenant_id`, so a franchise child tenant inherits the whole platform's isolation — that is the entire reason for the design. The Franchise Disclosure Document controls the offer and sale of franchises; franchise terms are governed by the Franchise Agreement Policy (§2.4.30) and the Franchise Fees & Royalties Policy (§2.4.34). As of 2026-10-14 the machinery exists and no franchise has been onboarded through it: `franchise_locations` and `franchise_agreements` returned no rows, and all 3 live `tenants` rows are `tenant_type = 'master'` with no `parent_tenant_id`.

Access through the developer API is issued by the Company and is limited to manufacturer and supplier accounts, for importing, under the Developer Agreement (§2.7.1). The routes below state their own admin requirements as implemented; nothing in this document grants broader access.

## The tenant hierarchy as it stands

`tenants` holds 3 rows, all `tenant_type = 'master'`, all with `parent_tenant_id = null`:

| id | slug | name |
|---|---|---|
| `b2a3b20c-9816-5518-92db-f9395c063acd` | `all-about-pawz` | All About Pawz |
| `00000000-0000-0000-0000-000000000001` | `primary-workspace` | Primary Workspace |
| `ffa61e73-099a-4e57-9a9c-0741796371e2` | `acme-operations` | Acme Operations |

The marketplace tenant — the `b2a3b20c…` row from the multi-tenancy rule — is the `all-about-pawz` row. The franchise signup route finds the master by `WHERE slug = 'all-about-pawz'`, falling back to `TENANT_ID()` when the lookup misses, and hangs every new franchise child under it with `tenant_type = 'franchise'`.

The `tenants` columns (verified in the live schema description): `id, name, slug, active, status, tenant_kind/tenant_type, parent_tenant_id, legal_name, dba_name, tax_id`, branding (`logo_url, logo_dark_url, favicon_url, primary_color, secondary_color, accent_color, brand_font`), `support_email, support_phone, website_url, custom_domain, primary_domain, social_links (jsonb), seo_identity, default_currency, settings (jsonb), stripe_connect_account_id, stripe_connect_status, plan_tier, subscription_status`.

## Onboarding: POST /api/admin/franchise/signup

`src/app/api/admin/franchise/signup/route.ts` — full franchise onboarding in one call, gated by `requireAdminApi()`. This is the implemented workflow; there is no other writer for these tables.

**Body:** `{ businessName, slug?, ownerName, ownerEmail, ownerPhone?, address_line1?, address_line2?, city?, state?, postal_code?, phone?, email?, wordpress_url?, royalty_rate?, sendInvite? }`. Only `businessName`, `ownerName`, and `ownerEmail` are required (400 otherwise). `slug` is derived from the business name when omitted, lowercased, non-alphanumerics collapsed to dashes, capped at 60 chars — and it must be unique across **both** `tenants.slug` and `franchise_locations.slug`, or the call fails with 400 `"Slug … is already taken"`.

**What it creates, in order:**

1. **Child tenant** — `INSERT INTO tenants (parent_tenant_id, tenant_type, name, slug, status)` with `tenant_type = 'franchise'`, `status = 'active'`, parent = the master lookup. The returned id is the franchise's `tenant_id` for everything downstream.
2. **`franchise_locations`** (19 cols) — the business record: `tenant_id` (the child's own tenant), `parent_tenant_id` (the franchisor), `business_name, slug`, address fields, `phone, email, wordpress_url`, `status = 'active'`, `settings` jsonb.
3. **`franchise_agreements`** (12 cols) — `tenant_id, parent_tenant_id, agreement_type = 'franchise', status = 'pending'`, `royalty_rate` from the body (or null — no invented default), `fee_schedule = '{}'::jsonb`. **Pending until signed**: the agreement is created unsigned, and it takes effect when `status` moves and `document_url` points at the executed agreement with `signed_at`/`starts_at`/`expires_at` filled. Royalty math reads `royalty_rate` and `fee_schedule` from this row — never hardcode rates in application code.
4. **`tenant_locations`** — the primary physical location on the franchise tenant: name `"<businessName> — Main"`, the address as a JSONB blob, `timezone = 'America/Chicago'`, `is_primary = true`, `is_active = true`.
5. **`portal_users`** — the franchise owner as a mini-owner of their tenant: `role_type = 'franchise_owner'`, `portal = 'admin'`, `is_owner = true`, `is_active = true`. The new user's id is written back to `franchise_locations.owner_portal_user_id`, and a `portal_permission_audit_log` row (`action = 'franchise_signup'`, details as JSONB) is recorded against the **master** tenant.
6. **Invite email** — template `franchise-invite` to the owner, pointing at the admin portal with the three onboarding steps (business profile, locations/staff/services, connect the WordPress storefront). Fire-and-forget: signup succeeds even if the email fails (`sendInvite: false` skips it).

Every table write is guarded by a `tableExists()` check first — if the franchise schema has not been applied, the route returns 400 (`"franchise_locations table missing — run the franchise permissions schema first"`) instead of returning a 500 on a missing relation. The whole flow runs inside `withPg` against the service-role connection with the master tenant id pinned.

## Operating the hierarchy

**Tenant switching.** `GET /api/admin/tenants/switchable` returns the tenants the calling admin may switch to: the master owner sees all tenants (master first); a `franchise_owner` sees every tenant they own via their `portal_users` rows; franchise employees see only their own tenant. `POST /api/admin/tenants/active` sets the `pawz_active_tenant` cookie (after re-checking the switchable rules) — and that cookie is what `resolveTenantId(req)` reads on every admin route, falling back to the marketplace tenant when it is absent. This is how one admin session moves between the parent and its franchise children without re-authenticating.

**Locations.** `src/app/api/admin/locations/route.ts` manages physical locations with `location_type: 'internal' | 'franchise'`. When a franchise location is created without a `tenant_id`, it lands on the master tenant and must be reassigned through the franchise signup — the route's own header says so. The GET enriches each `tenant_locations` row with `franchise_business_name` and `franchise_slug` via subselects against `franchise_locations` (only when that table exists), so the admin interface can show which franchise a location belongs to without a join the caller has to remember.

**Membership and access.** `tenant_memberships` links users to tenants — the RLS basis (8 rows live; see Authentication Endpoints (§1.1.2)). `portal_users` is the franchise-facing identity table (`tenant_id, role_type, portal, display_name, email, phone, is_owner, is_active`) — zero rows live, which is consistent with zero onboarded franchises. `src/app/api/admin/users/permissions/route.ts` reads both `franchise_locations` and `parent_tenant_id` when resolving what a caller may administer.

**Money per location.** `tenant_stripe_accounts` (7 cols): `tenant_id, stripe_account_id, charges_enabled, payouts_enabled, onboarding_complete, created_at, updated_at` — each franchise location's own Stripe Connect account, the destination for its share of destination-charge payments. See Payments Endpoints (§1.1.8) for the Connect mechanics (application-fee, 7–14 day rolling payout delay, transfer-reversal clawbacks) — the franchise surface is a consumer of that design, not a second one.

## What the code does not yet do

The signup route is implemented; the life of a franchise after signup is not, in any route observed:

- **Royalty settlement.** The agreement carries `royalty_rate` and `fee_schedule`, but no route computes, invoices, or collects royalties from franchise sales. Royalty figures are never invented; the fee schedule schema (`fee_schedule` jsonb) is the shape a future settlement job would read.
- **Franchise portal runtime.** What a `franchise_owner` sees in the admin portal beyond the standard tenant-scoped views, and how the parent monitors child tenants, has no dedicated route — today it is the standard admin surface scoped to the child tenant via the switcher.
- **Agreement execution.** The `pending` → signed transition (collecting `document_url`, `signed_at`, `starts_at`, `expires_at`) has no route; it is a manual or future step. A franchise location is not complete until three rows exist: the child `tenants` row, the `franchise_locations` row, and an executed `franchise_agreements` row with `status` indicating signature.

## Rules

1. A franchise location is not complete until three rows exist: the child `tenants` row, the `franchise_locations` row, and a signed `franchise_agreements` row.
2. Royalty math reads `royalty_rate` and `fee_schedule` from the agreement — never hardcode rates in application code, and never invent the figures.
3. `settings` jsonb on tenants and locations is for operational toggles, not for anything that belongs in a typed column. Promote frequently-queried settings to columns.
4. The master lookup is `slug = 'all-about-pawz'` with the marketplace tenant UUID as fallback — do not re-derive the parent any other way.
