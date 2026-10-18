---
number: "1.1.23"
title: "Changelog"
slug: "changelog"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-23-changelog.md"
---

# Changelog

This document records changes to the API surface, newest first. Each entry states the date, the scope (`added`, `changed`, `deprecated`, or `removed`), the affected paths, the change, and what callers must do. Additive changes are backward compatible and need no caller action. `changed` and `removed` entries name the migration path and the sunset date where one applies.

Entry format:

```
## YYYY-MM-DD — scope
**Affects:** `POST /rest/v1/rpc/...`, `commerce_prices`
**Change:** …
**Caller action:** …
```

## Entries

### 2026-10-14 — changed (documentation)

**Affects:** Veterinary and Pharmacy Endpoints (§1.1.14), Data Types and Enums (§1.1.16) through Glossary (§1.1.24) (the whole §1.1 branch)

**Change:** The §1.1 branch was rewritten against the repository and the schema. Corrections in this pass: the Pawzly chat throttle is 20 per minute per IP in-process (no `triage_rate_limits` table exists, and the limit is not 20 per hour); `match_triage_docs` does not exist in the repository or the spec — the chat route calls the deployed `triage-chat` edge function with a fallback to the Company's AI gateway; there is no VCPR write-gate in code (the state-matrix check is decided policy, unenforced in code); no `PAWZ_*` error codes are emitted anywhere; the `Idempotency-Key` header convention has no enforcing middleware — real idempotency is POS `commerce_idempotency`, the webhook's `processor_transaction_id` mirror, `acct_post_journal`'s `p_idempotency_key`, and USPS `X-Idempotency-Key`; vocabularies were re-sampled.

**Caller action:** If you integrated against earlier versions of these pages, re-read Veterinary and Pharmacy Endpoints (§1.1.14), Error Codes (§1.1.17), Rate Limit Headers (§1.1.18), and Idempotency Keys (§1.1.20) — the mechanics changed, not just the prose.

### 2026-10-14 — changed

**Affects:** entire `/rest/v1` surface

**Change:** OpenAPI snapshot: 767 paths, 694 table definitions, 72 RPCs (prior snapshot 766 paths, 693 definitions, 72 RPCs — the difference is schema drift, with RPCs exact). Baseline for drift detection (see OpenAPI Spec (§1.1.22)).

**Caller action:** None. Snapshot `openapi.json` into version control when cutting client releases.

### 2026-10-14 — changed

**Affects:** `erp_product_variants`

**Change:** `option_signature` text column confirmed present in the schema (variant dedupe key).

**Caller action:** Variant writers must populate `option_signature`; collisions are `409`.

### 2026-10-13 — changed

**Affects:** authentication (operational)

**Change:** Supabase `service_role` and `anon` keys rotated; old keys return `401 UNAUTHORIZED_INVALID_API_KEY`.

**Caller action:** All server integrations must use the current keys.

### 2026-10-11 — changed

**Affects:** `commerce_prices`

**Change:** `manual_override` boolean added (`DEFAULT false`). Pricing jobs must not overwrite rows where it is true (a manual price survived `shipping_apply_tiers()` in function testing).

**Caller action:** Admin price writes set `manual_override = true`.

### 2026-10-11 — changed

**Affects:** Stripe product catalog (external, not schema)

**Change:** Stripe re-sync: 10,492 enterprise products received fresh Price objects matching database prices; old Prices archived.

**Caller action:** Checkout must resolve the price via the current product-level pointer; multi-variant products must use the selected SKU's price, not the product minimum.

### 2026-10-10 — changed

**Affects:** `taxonomy_nodes`

**Change:** Taxonomy rebuilt against the production tree: 436 nodes (428 published, 7 archived, 1 in a pre-publication state — re-sampled October 14, 2026). `product_taxonomy_nodes` backfilled (12,891 rows).

**Caller action:** Category reads must filter `status = 'published'`; `product_count` is recomputed via `recompute_category_counts`, not maintained in real time.

## Retired surface

The legacy flat tables (`products`, `product_variants`, `product_media`, `product_nodes`, `commerce_products`, `product_reviews`) are dead — do not build against them. No migration in `supabase/migrations/` drops these tables; the only drop migration present is `20261026_drop_legacy_invoices.sql`. Note the checkout route's own comment: "the legacy enterprise fallback" in `src/app/api/shop/checkout/route.ts` resolves hand-curated items via `getCatalogProductById`.
