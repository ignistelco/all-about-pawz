---
number: "1.1.9"
title: "Pricing Endpoints"
slug: "pricing-endpoints"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-9-pricing-endpoints.md"
---

# Pricing Endpoints

The pricing rule is one sentence, decided by the Company, and it is enforced as a write-time invariant: **displayed price = supplier cost × 1.55 + shipping, computed once when the price is written and stored in `commerce_prices.price`. Nothing in the read path ever multiplies.** This document states how that invariant is upheld in code — the resolution order, the write discipline, the checkout re-verification, and the places where the rule is currently not held. Seller pricing obligations are governed by the Seller Pricing Policy (§2.3.36).

Access through the developer API is issued by the Company and is limited to manufacturer and supplier accounts, for importing, under the Developer Agreement (§2.7.1). The routes below state their own requirements as implemented; nothing in this document grants broader access.

## Where the price lives

`commerce_prices` is the table. The full live column set: `id`, `tenant_id`, `price_list_id`, `catalog_item_id`, `price`, `compare_at_price`, `minimum_price`, `cost_price`, `valid_from`, `valid_to`, `shipping_cost`, `manual_override`. Three of those columns carry the whole policy:

- `price` — the stored displayed price (numeric dollars; converted to integer cents in code with `Math.round(price * 100)`).
- `compare_at_price` — the reference price for sale display. Never invented: when no reference exists, it is null, and no badge renders.
- `shipping_cost` — the baked-in per-unit shipping tier for PetDropshipper items (or the quoted CJ freight for CJ items). This is what the storefront silently credits back to subscription members — see below.
- `manual_override` — the flag column for "never overwrite this price automatically." The column exists in the live schema; no code path in the repository currently reads or honors it, so automated re-pricing would overwrite an override-flagged row today. The intended rule — overrides are not overwritten — is decided; the enforcement is not built.

## How the active price resolves (read path)

Every price the buyer sees comes out of the same resolution, with strict precedence:

1. `commerce_prices.price` where `price_list_id` is the **RETAIL list's actual UUID** — resolved per tenant with `SELECT id FROM commerce_price_lists WHERE tenant_id = ci.tenant_id AND code = 'RETAIL' AND active` (the admin upsert in `updateCatalogProduct` uses `LIMIT 1` on the same lookup; the read queries use `LIMIT 1` with `active` too) — and `(valid_to IS NULL OR valid_to >= now())`. Expired rows are invisible; future-dated `valid_from` rows are simply not yet the row the writer put there.
2. Fallback: `erp_product_skus.unit_price`, the base price mirrored onto the SKU at write time.

In `rowToCatalogProduct` (the `CatalogProduct` normalizer every storefront surface consumes): `priceCents = toCents(cp.price ?? sku.unit_price)`, `compareAtPriceCents = cp.compare_at_price` if present, `isOnSale = compareAtCents > priceCents`, `salePriceCents = isOnSale ? priceCents : null`. The sale price **is** the base price — when a product is on sale, `priceCents` is what the buyer pays and `compareAtPriceCents` is the struck-through reference. There is no separate sale-price column.

## Write discipline: upsert, never blind-insert

The invariant is one current price per `(catalog_item_id, price_list_id)`. The writer pattern that maintains it, in `updateCatalogProduct()`:

```sql
INSERT INTO public.commerce_prices
  (tenant_id, price_list_id, catalog_item_id, price, compare_at_price, valid_from)
VALUES ($1, $2, $3, $4, $5, now())
ON CONFLICT DO NOTHING;
-- then:
UPDATE public.commerce_prices SET
  price = COALESCE($2, price),
  compare_at_price = CASE WHEN $3::numeric IS NULL THEN compare_at_price ELSE $3 END,
  valid_from = now()
WHERE catalog_item_id = $1
  AND price_list_id = (SELECT id FROM commerce_price_lists WHERE tenant_id = $4 AND code = 'RETAIL' LIMIT 1);
```

Insert the row if it does not exist; otherwise update the existing row in place and reset `valid_from`. History is not kept per update — a price audit trail does not exist yet; the `valid_from`/`valid_to` columns are the mechanism for one, but nothing currently rotates rows through them on the retail list.

The ×1.55 computation at import time: no code in the repository multiplies by 1.55 (a repository-wide search returns zero hits). The multiplier was applied by migration SQL at import (verified in the Oct 11 audit: price = cost × 1.55 + weight tier across 8,662 migrated rows, zero negatives), and `updateCatalogProduct` writes admin-entered prices. Treat "who applies the 1.55" as a migration and import concern, with one code gap: nothing in the live feed-sync writer (`supabase/functions/feed-sync/index.ts`, the older Shopify-feed writer) computes it either — it writes `v.price` straight through. A feed-sync price path that lands un-marked-up rows is a live hazard worth a test: assert `price >= cost × 1.55` before any price insert, or the read-path invariant holds while the written value violates it.

For CJ items the shipping component is **not** a weight tier — it is quoted destination freight (the landed-cost design: product + freight from the freight-quote API, because manufacturer shipping is where the margin hides). The resulting displayed price lands in the same `commerce_prices.price` column; the reader never knows or cares which shipping model produced it.

No `shipping_apply_tiers` / `shipping_cost_for_lb` helper exists anywhere in `src/` — the tier lives as a stored value on `commerce_prices.shipping_cost`.

## Shipping: baked in, credited back, audited

Shipping is not a line item the buyer sees. It is baked into the displayed price, and the mechanics are:

- `GET /api/shipping/quote?slug=<slug>&zip=<5-digit>` reads `cp.shipping_cost` (the tier) and the SKU weight, then compares the tier against a live Shippo cheapest-carrier rate (cached 6h per weight+zip). The response includes `covered` (tier ≥ cheapest rate?) and `shortfall_cents`. The route header states it plainly: "Used to audit whether the tiers cover real shipping; **checkout still charges the tier**." This is the canary for margin erosion — run it, do not ignore it.
- At checkout (`src/app/api/shop/checkout/route.ts`), the Stripe session shows a `$0` "Complimentary standard shipping (5–7 business days)" option — the shipping was already in the price. The single exception: **Free Shipping Club / Bath Club members** get the baked-in shipping credited back per unit. The checkout code does it in cents: for each line, `cents = Math.max(50, cents - shipCents)` — but only when `freeShipping` (resolved by `hasFreeShipping(user.email)`) **and** the item is consumable (`erp_products.metadata->>'autoship_eligible' = true`). Durables keep their baked shipping even for members. Non-members pay the full baked price and see no shipping line at all.

Free shipping exists **only** for recurring-subscription members — that is the boundary, and the code holds it by making the credit conditional on club membership rather than by toggling a shipping line.

## Checkout re-verification: client prices are never trusted

The checkout route (`src/app/api/shop/checkout/route.ts`) is the pricing enforcement point that matters most, because it is the only place a tampered price becomes money. The flow:

1. **Auth gate.** `sessionForSiteFlow()` — no anonymous checkout. The session cookie is the only authority on who is ordering; a client-sent `customerId` is accepted by the body shape but ignored.
2. **Server-side price re-verification.** Every bag item id is resolved in two batched SQL queries against the enterprise tables (`erp_products` by `ep.id`, `commerce_catalog_items` by `ci.id`), each with `ci.active = true AND ci.ecommerce_enabled = true AND ci.sellable = true` and the same RETAIL-list resolution (`COALESCE(cp.price, es.unit_price)`, `valid_to IS NULL OR valid_to >= now()`). Rows arrive cheapest-first per product and the first (the price used) row wins. A bag id that resolves to nothing fails closed: `"One of the products in your bag is no longer available."` (404). A resolved product with no usable price fails closed: `"${name}" is not available for online purchase yet.` (400). Quantity is clamped to 1–20 per line.
3. **Stripe line items are built from server prices only.** `price_data.unit_amount = cents` from step 2 — the client-sent price is never read, never referenced. Where a managed Stripe price id exists on the product, it is used directly; otherwise an ad-hoc `price_data` line is created.
4. **Tax-inclusive.** Stripe Tax is active on the account (Tennessee head office); every line declares `tax_behavior: "inclusive"` and the session enables `automatic_tax`, because displayed prices are final. The failure mode is handled: if the tax-enabled session create throws, checkout retries once **without** the tax params so a Stripe Tax outage can never block a sale. Prices stay final for the buyer either way.

The comments in the route document a real bug this fixed: checkout used to verify against the normalized enterprise catalog only, whose ids had zero overlap with the feed catalog — every feed product returned 404 at checkout and the whole signup → bag → checkout → Stripe flow was broken. The dual-bridge resolution (feed ids via `erp_products.id`, curated items via `commerce_catalog_items.id`) is the result.

## Stripe sync pricing

`POST /api/shop/products/sync` pushes catalog prices to Stripe with a reuse rule: if the linked Stripe price is still active **and** its `unit_amount` matches the catalog price parsed to cents exactly like checkout does (`parseCents` strips non-numeric characters, requires finite and > 0), it is reused; otherwise a new price is created and the old one is deactivated (failure to deactivate is non-fatal). Per-product failures never abort the batch. The sync worker's price lookup, however, does `.eq('price_list_id', 'retail')` — comparing against the literal string instead of the RETAIL list's UUID — which returns nothing on the live schema and throws "Invalid price for ...". That worker path is broken until the lookup uses the UUID resolution the rest of the codebase uses.

## The runtime markup in `api-pdp` — do not follow

`supabase/functions/api-pdp/index.ts` contains `applyMarkup()`, which multiplies `erp_product_skus.unit_price` by `pricing.markup_multiplier` from `app_settings`, defaulting to **2.00** when the setting is absent. This is a runtime markup calculation and it violates the write-time rule: if anything downstream consumes `api-pdp`'s `price` field as the displayed price, markup is applied at read time on top of an already-marked-up stored price. The displayed-price resolver is `CatalogProduct.priceCents` from `commerce_prices`; `api-pdp`'s price field is legacy behavior, not a second source of truth.

## Error and edge-case summary

- Missing or zero price at write time: feed-sync deactivates the SKU (`is_active = price > 0`) and the catalog item (`active`/`sellable` mirror it); the grid's `price > 0` filter and checkout's 400 keep it off the shelf.
- `compare_at_price` null: no sale badge, `isOnSale` false, `salePriceCents` null. The code never fabricates a reference price — any `compare_at_price` present came from a supplier feed or an admin.
- Price changes mid-session: checkout re-resolves at POST time, so a price edited between "add to bag" and "pay" charges the new price. There is no price-lock on the bag. Whether to honor bag-time prices is an open commercial decision for the Company, with real margin implications during sales events.
- `minimum_price` and `cost_price` columns exist on `commerce_prices` but nothing in the repository reads them; the floor-price guard they imply is not implemented.

See also: Catalog Endpoints (§1.1.3), Inventory Endpoints (§1.1.4), Orders Endpoints (§1.1.5), Payments Endpoints (§1.1.8), Data Types and Enums (§1.1.16), Error Codes (§1.1.17), Idempotency Keys (§1.1.20).
