---
number: "1.1.11"
title: "Governance Endpoints"
slug: "governance-endpoints"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-11-governance-endpoints.md"
---

# Governance Endpoints

Policy and enforcement on this platform are a record chain, not a dashboard: policy version → acceptance → evaluation → violation → investigation → appeal → dispute, with `seller_audit_log` capturing every state change as before/after JSON. The code enforces the chain's shape — required fields, valid status transitions, audit writes — but as of 2026-10-14 no policy version has been published and no enforcement case exists: `seller_violations`, `seller_appeals`, `seller_disputes`, `seller_investigations`, `seller_policy_versions`, `seller_policy_acceptances`, `seller_policy_evaluations`, and `seller_audit_log` all returned zero rows on 2026-10-14. The routes below are real, tested code paths; the caseload has not begun. Build against the shapes; do not assume the rows. Enforcement against sellers is governed by the Seller Enforcement Policy (§2.3.3) and appeals by the Appeals Policy (§2.3.5); this document states the endpoint mechanics.

Access through the developer API is issued by the Company and is limited to manufacturer and supplier accounts, for importing, under the Developer Agreement (§2.7.1). The routes below state their own module permissions as implemented; nothing in this document grants broader access.

## The published policy corpus API

The published policy corpus is served by the docs routes in `src/app/api/docs/`, backed by the `doc_articles` table (16 columns in the live schema description: `id, tenant_id, section_id, number, title, slug, audience_slug, content_type, status, body, keywords, portal_link, sort, published_at, created_at, updated_at`). Published rows exist — this surface is live content, not scaffolding.

- `GET /api/docs/articles?domain=<domain>` — published articles (and tooltips) for a domain, tenant-scoped via `resolveTenantId(req)`. Audience filtering happens client-side. Returns `{ data, total }`, plus a `note: "docs service not configured"` when the service is not configured. Returns an empty list — never a 500 — when the table does not exist yet.
- `GET /api/docs/article?slug=<slug>` — one published article. 400 when `slug` is missing, 404 when no published article matches the slug.
- `GET /api/docs/domains`, `GET /api/docs/sections`, `GET /api/docs/audiences` — the corpus taxonomy: which documentation domains, sections, and audiences exist.

The policy *registry* — the versioned normative text the enforcement chain cites — is a separate set of tables from the readable articles:

- **`seller_policy_versions`** (9 cols): `id, tenant_id, policy_id` (text identifying the policy, for example the Selling Terms of Service (§2.3.1)), `version`, `body` (the normative language), `change_notes`, `published_by`, `published_at`, `created_at`. The row with the latest `published_at` per `policy_id` is current. Consumers must cite `policy_id` + `version`, never "the policy" ambiguously. **Zero rows live.**
- **`seller_policy_acceptances`** (6 cols): `id, tenant_id, seller_id, policy_id, policy_version, accepted_at`. Proof a seller accepted a specific version. The good-standing gate is a missing acceptance row for the current version of a binding policy. **Zero rows live.**
- **`seller_policy_precedence`** (6 cols): `id, tenant_id, policy_id, precedence, overrides_policy_id, created_at`. Ordering between policies for conflict resolution — the more specific controls.
- **`seller_doc_policy_bindings`** (5 cols): `id, tenant_id, article_id, policy_id, created_at`. The two-way trace between help-center articles and the rules they restate: reference, do not copy.
- **`seller_policy_evaluations`** (append-only): `seller_id, policy_id`, subject (`subject_type`/`subject_id` — listing, order, seller), `result`, `details` jsonb, `created_at`. **Zero rows live.**

## Recording a violation

`POST /api/admin/sellers/violations` (`src/app/api/admin/sellers/violations/route.ts`) — the Trust Center write path. Gate: `requireModuleApi("sellers", "write")`.

Body: `{ seller_id, violation_type, severity, description, suspend }`. `seller_id` is required (400 without it). `violation_type` defaults to `"policy"` when omitted. `severity` is whitelisted to `low | medium | high | critical` and defaults to `"medium"` — anything else is silently coerced to medium, not rejected, so validate client-side if the distinction matters. When `suspend: true`, the same request flips the seller's status to `'suspended'` — a violation and a suspension are one atomic operator action, not two calls that can drift apart. The insert stamps `status` on the new row, and `writeSellerAudit` records the action.

`GET /api/admin/sellers/violations?seller_id=<uuid>` — one seller's violations, newest first, limit 100. Gate: `("sellers", "read")`.

## The trust and safety queue

`src/app/api/admin/trust-safety/violations/route.ts` — the operational queue. Gate: `("trust_safety", "read"|"write")`.

- `GET /api/admin/trust-safety/violations?status=<status>&search=<text>` — up to 200 rows, `created_at` desc, each joined to `sellers.display_name` as `seller_name`. The search strips `%` and `_` and matches `violation_type`/`description` case-insensitively. Columns returned: `id, tenant_id, seller_id, violation_type, severity, status, description, created_at`.
- `PATCH /api/admin/trust-safety/violations` — body `{ id, status }`, both required (400 otherwise). Reads the before-state, updates the status, and writes `violation.status_changed` to the audit log with `{ status }` before/after. Returns `{ updated: bool, violation: { id, status } }`.

`src/app/api/admin/trust-safety/appeals/route.ts` — the appeals queue.

- `GET /api/admin/trust-safety/appeals?status=<status>` — up to 200 rows joined to the seller's display name *and* the violation's `violation_type`, so the queue shows what the appeal is about without a second query.
- `PATCH /api/admin/trust-safety/appeals` — body `{ id, status }` where status must be one of `approved | denied | pending` (400 otherwise — the whitelist here is enforced, unlike severity on violations). Deciding stamps the decision columns the table carries: `decision`, `decided_by` (the actor's UUID), `decided_at` (`now()`). Reopening — status back to `pending` — clears all three stamps. The audit log gets the decision with before/after.

`GET /api/admin/trust-safety/summary` — the Trust & Safety dashboard counts in one call: `openViolations` (status `open`), `resolved_30d` (resolved in the last 30 days), `pendingAppeals`, `activeInvestigations` (status `open`/`in_progress`), plus the 10 most recent events unioned across violations, appeals, and investigations as `{ id, kind, label, status, created_at }`. Gate: `("trust_safety", "read")`.

Current behavior integrators must plan around: the appeals route accepts filings but enforces no filing deadline in application code; a denied appeal currently ends the chain and does not escalate into `seller_disputes`; and `evidence_urls` on appeals accepts any URLs today, while the evidence standard an appeal must meet is the Invoice Evidence for Appeals (§2.3.63).

## Investigations and disputes

**`seller_investigations`** (11 cols): `id, tenant_id, seller_id, violation_id, investigator_id, status, priority, findings, notes, created_at, updated_at`. Zero rows live; no dedicated investigation route was observed — investigations are currently managed through the violations and appeals routes and the summary union.

**`seller_disputes`** (11 cols): `id, tenant_id, seller_id, order_id, return_id, status, dispute_type, evidence_urls, notes, created_at, updated_at`. Buyer–seller order disputes escalated to the platform. Zero rows live.

**`seller_appeals`** (12 cols, from the live schema description): `id, tenant_id, violation_id → seller_violations, seller_id, status, appeal_text, evidence_urls (text[]), decision, decided_by, decided_at, created_at, updated_at`. One appeal per violation — enforced in application code, not by a unique constraint; check for an existing row before inserting. Zero rows live.

## The audit log

`writeSellerAudit` (`src/lib/sellers/audit.ts`) inserts into `seller_audit_log` (12 cols): `tenant_id, seller_id, actor_id, actor_type, action, entity_type, entity_id, before_state, after_state, ip_address, created_at`. `actor_type` defaults to `"staff"` when an actor id is present, `"system"` otherwise. States serialize to JSONB (empty objects when absent). Every enforcement mutation in the trust-safety routes calls it — violation recorded, status changed, appeal decided — with the concrete action names (`violation.status_changed`, appeal decisions) and the entity identified. The log is append-only: application code must not expose PATCH or DELETE on it to any role, and the routes above do not.

## Seller-facing intake

`src/app/api/seller/support/route.ts` files into the **same** Support Desk queue as every other user type (`support_tickets`, `requester_type = 'seller'`, category defaulting to `seller_support` — one of six categories in `src/lib/support/tickets.ts`: `general, billing, technical, seller_support, payments, dmca`). Identity is the session email resolved to a `sellers` row — exactly like `GET /api/seller/me` — and the tenant from `TENANT_ID()`. `GET` returns the seller's tickets with their messages (50 most recent by `last_message_at`); unauthenticated → 401; a signed-in user with no linked seller row gets `{ linked: false, tickets: [] }`, not an error. `POST` creates the ticket and fires the received notification. `support_tickets` holds zero rows as of 2026-10-14.

## Rules

1. No enforcement action without a `policy_id` citing a published `seller_policy_versions` row. With zero versions published, the chain's first real step is publishing the corpus.
2. State transitions are forward-only; corrections are new rows (a decision, a reopen to `pending`), not edits.
3. The audit log is write-once. If an enforcement action is not in `seller_audit_log`, it did not happen.
4. Seller identity on the seller surface is the session email → `sellers` row. Never trust a client-sent seller id.
