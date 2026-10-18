---
number: "1.1.2"
title: "Authentication Endpoints"
slug: "authentication-endpoints"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-2-authentication-endpoints.md"
---

# Authentication Endpoints

This document covers how the Platform authenticates three kinds of callers: site visitors and portal users, who authenticate with a server-signed session cookie; Supabase Auth (GoTrue), which backs the password grants and the OAuth flows that mint that cookie; and direct database integrations, which authenticate with Supabase keys or user JWTs against PostgREST.

## Access

API access is issued by the Company and is limited by seller type — manufacturer and supplier accounts receive API access for importing data; other account types use the Seller Center and file imports. The governing instrument is the Developer Agreement (§2.7.1); the Developer API Terms (§2.7.2) govern use.

## The session cookie

The Platform's own authentication authority is a signed cookie named `pawz_session`, implemented in `src/lib/pawz-auth.ts`:

- **Format:** `base64url(payload).base64url(mac)` — the payload is JSON, the MAC is HMAC-SHA256 over the payload body, keyed by the service-role key. The service-role key never leaves the server.
- **Verification** (`verifySessionToken`) splits on `.`, recomputes the MAC, compares with `timingSafeEqual`, then checks that the payload parses and `exp` is in the future. Anything else — wrong shape, bad MAC, expired — returns `null`. There is no error path that a caller can distinguish from "not signed in."
- **TTL:** 7 days (`SESSION_TTL_SECONDS = 7 * 24 * 60 * 60`).
- **Payload:** `sub` (auth user id), `email`, `name`, `role` (portal role), `stationName`, `avatarUrl`, `scope` (which portal issued it), `membershipRole` (the raw membership role — owner, admin, platform_admin, manager, groomer, seller, staff, customer — carried so the seller portal can tell a seller employee from a real admin), `exp`.
- **Cookie flags:** `httpOnly`, `sameSite: lax`, `secure` in production, `path: /`, and `Domain=.aapawz.com` on the Company's own hosts so the cookie survives the apex-to-www hop. On localhost or sandbox previews no `Domain` is emitted — a Domain that is not a suffix of the current host is rejected by the browser.

The shared-domain cookie exists because Google OAuth's registered redirect URI is the apex, but the Platform 308-redirects the apex to `www` — host-only cookies set by the initiator were invisible to the callback on the other host, and the user was silently returned to the login page after authorizing at Google.

## Portals and doors

Five portals, each with a sign-in door and a post-login destination (`PORTALS` in `src/lib/pawz-auth.ts`):

| Portal | Door | Destination | Google OAuth |
|---|---|---|---|
| `customer` | `/access-customer` | `/customer/dashboard` | yes |
| `groomer` | `/employee` | `/employee/dashboard` | yes |
| `seller` | `/access-seller` | `/seller/dashboard` | no |
| `admin` | `/admin-login` | `/admin/dashboard` | yes |
| `lms` | `/learn/sign-in` | `/learn/dashboard` | yes |

Each portal exposes `GET /api/auth/<portal>/session`, and the shared resolver is `sessionForPortal(portal)` in `src/lib/portal-session-scope.ts`: verify the `pawz_session` cookie, fall back to the Supabase SSR session for site-origin sign-ins, resolve the user from the salon records, then run `validatePortalAccess(portal, resolved)` server-side. A user who does not belong to that portal gets no user. The client never decides who someone is; each door answers for itself.

Public site flows (booking wizard, shop checkout handoff) use `sessionForSiteFlow()` instead: same cookie verification, no portal door. Any authenticated identity — customer, staff, the owner testing their own salon — can resume a public flow; data stays scoped to the signed-in email and userId, so this grants no cross-account access. The shop checkout (`src/app/api/shop/checkout/route.ts`) gates on this: no session user, no order — a 401 `{"error": "Sign in required"}` as the server-side backstop behind the client-side redirect to `/access-customer`.

## Authentication endpoints (Next.js)

**`POST /api/auth/login`** — email and password. Two contracts, one route: the imported landing login view sends `{ email, password }` with no portal (the server resolves the role from the salon records and routes by it); the door pages send `{ email, password, portal }` and the door is validated server-side. The route validates the email shape (400 `"Enter a valid email address."`), requires a password (400), rejects unknown portals (400 `"Unknown sign-in portal."`), and performs a real password grant through the Supabase SSR server client (`signInWithPassword`) — which also persists the Supabase session cookies on the response so the site's account pages and the admin API gate keep working. The response sets the `pawz_session` cookie via `signSession()`.

**`GET /api/auth/portal-session`** — the source of truth for the frontend's user store (the Zustand store is treated as a cache). Prefers the cookie, falls back to the SSR session. Served with `Cache-Control: no-store`. Returns `{ user: { id, name, email, role, stationName, avatarUrl, membershipRole, scope } }` or `{ user: null }`.

**`GET /api/auth/session`** — takes a `Bearer` token, validates it with `getSupabase().auth.getUser(token)` (service-role client, `autoRefreshToken: false, persistSession: false` — the lazy `getSupabase()` pattern used across routes so module-level init cannot crash when env keys are not set), and returns the user plus their role from `user_metadata` and their linked CRM record. No bearer header returns `{ user: null }`, not a 401.

**`POST /api/auth/logout`** — clears the `pawz_session` cookie in both variants (host-only and `Domain=.aapawz.com`) plus the `OAUTH_BROWSER_COOKIE`, then signs out of Supabase server-side (clears the SSR session cookies).

**Google OAuth:** `GET /api/auth/google` (entry) → `/api/auth/google/start` → `/api/auth/google/callback`. The `?portal` parameter is informational only — the callback resolves the user's role from the database and routes to that role's dashboard; nothing the user picked is trusted. Ground truth for which redirect URIs are activated lives in the Google client, not this codebase: `/start` probes Google's own authorize endpoint at click time (`prompt=none` — a registered URI 302s back to the URI, an unregistered one 302s to Google's error page), caching positives for 5 minutes and negatives for 60 seconds. A URI registered in the Google console takes effect within a minute with no code or env change. `GOOGLE_REGISTERED_ORIGINS` (comma-separated env) is honored as an additional skip-the-probe allowlist.

Per-portal sign-in routes (`/api/auth/customer`, `/seller`, `/admin`, `/groomer`, `/employee`, `/lms`, `/booking-signup`, `/email-link`, `/invite`) and `POST /api/auth/logout` variants exist under `src/app/api/auth/` — 17 routes total — but they all funnel into the same `pawz-auth` primitives above.

## How admin routes gate

`requireAdminApi()` in `src/lib/admin/gate.ts` is the gate for all 244 `/api/admin/*` routes. Access is granted when any of three conditions holds:

1. The caller is signed in via Supabase Auth and passes `isAdmin()` (`src/lib/auth/server.ts`).
2. The caller carries the server-signed `pawz_session` cookie resolving to `role === "admin"` and `scope === "admin"` — this is the session a Google sign-in receives; the OAuth callback hosts its own cookie and never creates Supabase SSR cookies, so without this path every `/api/admin/*` call after Google sign-in returned 401.
3. `ALLOW_OPEN_ADMIN_API=1` is set and `NODE_ENV !== "production"` — a local-development convenience. The production check is explicit so a stray env var on the host can never disable the gate where it matters.

Failure returns 401 `{"error": "Admin sign-in required."}`; an exception inside the check returns 500 `"Auth check failed: ..."`.

On top of that, most admin routes call `requireModuleApi(module, level)` (`src/lib/admin/modules.ts`): the owner assigns per-employee module grants in Admin → Staff (`platform_module_permissions`), admins always pass, and an employee passes when their `crm_staff` record carries a grant at or above the required level (`read` < `write` < `full`); `owner` staff records bypass. The module codes are a closed set: `accounting`, `administration`, `ai_ops`, `analytics`, `appointments`, `cms`, `communications`, `customers`, `deposits`, `docs`, `gift_cards_credits`, `inventory`, `invoices`, `lms`, `marketing`, `orders`, `payments`, `policies`, `products_services`, `purchasing`, `refunds_disputes`, `reports`, `sellers`, `shipping`, `staff_groomer_management`, `support`, `trust_safety`. Examples from the routes: the analytics actions route requires `("reports", "write")`, the accounting statements route requires `("accounting", "read"|"write")`, the trust and safety routes require `("trust_safety", ...)`, the seller violations routes require `("sellers", ...)`.

## Proxy: route-level role isolation

`src/proxy.ts` (matcher: everything except `api`, `_next`, `assets`, `favicon`) handles two things before any route runs: `learn.` subdomain rewrites to `/learn/*`, and role validation for `/portal/*` paths — `/portal/admin` requires `admin`, `/portal/employee` requires `groomer`, `/portal/grooming` requires `grooming_customer`, `/portal/shop` requires `shop_customer`, `/portal/learner` requires `learner`. It checks the `lms.lms_roles` table for the user's active roles, with a fallback to the `staff` table (owner and admin → admin, groomer roles → groomer). No user → redirect to `/access-customer`; wrong role → `/portal/unauthorized`. It deliberately excludes `/api/*`: API routes gate themselves.

## Service-role discipline

Server-side route code uses the service-role key through `src/lib/supabase.ts` (`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, never the anon key, never the browser) or the lazy `getSupabase()` pattern shown in `/api/auth/session`. The key bypasses every RLS policy, so the rules are:

1. Never expose it to browsers, mobile clients, or user-controlled code.
2. Always scope by `tenant_id` explicitly — see the multi-tenancy rule in Overview (§1.1.1).
3. Edge functions run with it; they are the trust boundary. Validate the caller's session inside the function before touching cross-tenant data.

Direct PostgREST integrations authenticate with the two-header pattern: `apikey: <anon-or-service-role-key>` plus `Authorization: Bearer <jwt-or-service-role-key>`. Server-to-server calls put the service-role key in both; user calls put the anon key in `apikey` and the user's JWT in `Authorization`. Tenant membership is resolved through `tenant_memberships` (8 rows) and the membership RPCs (`is_tenant_member`, `commerce_has_tenant_access`, `user_tenant_ids`, and others). A user with no membership row for the target tenant gets zero rows on reads and `403` or `42501` on writes.

## API access for external integrations

There is no endpoint for issuing, rotating, or revoking third-party API keys, and no `api_keys` table exists in the schema. External integrations authenticate as a dedicated Supabase Auth user (JWT) scoped to their tenant via `tenant_memberships`, or via a platform-issued service account whose JWT is minted server-side. The `service_role` key must not be handed to a partner under any circumstances.

Questions about API access: support@aapawz.com.

## Failure shapes

| Status | Body | Where |
|---|---|---|
| `401` | `{"error": "Sign in required"}` | Shop checkout, no session |
| `401` | `{"error": "Not authenticated"}` | Seller and customer routes, bad cookie |
| `401` | `{"error": "Admin sign-in required."}` | `requireAdminApi()` denial |
| `400` | `{"error": "Enter a valid email address."}` | Login validation |
| `500` | `{"error": "Auth check failed: ..."}` | Exception inside the admin gate |
| `403` / `42501` | PostgREST JSON error | RLS denied the row (wrong tenant, no membership) |
