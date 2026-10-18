---
number: "1.2.17"
title: "Feeds and Bulk Data"
slug: "feeds-and-bulk-data"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-17-feeds-bulk-data.md"
---

# Feeds and Bulk Data

This guide covers moving product data at volume: how the platform's feed sync reads supplier feeds, what a supplier feed must contain, how rate limits and backpressure work, and how bulk export carries platform data out. Feeds are scheduled, high-volume, and designed for completeness over latency. Supplier feeds flow in; catalog exports flow out. Both follow the same discipline: compare first, write idempotently, and report honestly what changed.

## How the sync works

The pipeline lives in `supabase/functions/feed-sync/index.ts`.

1. It pulls `products.json` feeds in pages, using `?limit=250&page=`.
2. It upserts rows into a staging table, then runs a strict mapping into the enterprise tables: `erp_products`, `erp_product_variants`, `erp_product_skus`, `commerce_catalog_items`, and `commerce_product_media`.
3. Settings come from `app_settings` through `getSetting` — `sync.enabled`, `sync.interval_minutes`, and `sync.rate_limit_backoff_minutes` — so cadence and backoff change at runtime without a redeploy.
4. The design compares before it writes. Each product's sync state is hashed from title, price, stock, and images, and unchanged products are skipped — roughly ninety percent on a typical run. Only genuine changes flow through: price updates, stock changes, new images, new products, and discontinuations.
5. Category placement never changes on re-sync. Taxonomy is merchandising, and the sync does not merchandise. A price sync that re-categorized products would undo the merchandising team's work on every run.

There is no feed registry table for your integration to query; sync state is tracked inside the pipeline.

## The supplier lanes

Two lanes are sold: PetDropshipper and CJ Dropshipping. Everything else stays archived, even where a deployed function still names a historical feed — the standing rule governs, not the list in the code.

The two lanes work differently:

- **Feed lane:** a stable `products.json` file, polled on cadence.
- **API lane:** the platform calls your endpoints. CJ works this way — it does not come through the `products.json` feed at all. Product search and import are API-driven, per-product stock comes from `GET /product/stock/getInventoryByPid?pid=`, and freight comes from `POST /api2.0/v1/logistic/freightCalculate`.

If you are building a supplier integration, establish which kind of lane you are becoming before you build.

## Supplying a product feed

A feed is a machine-readable product list the platform reads on its cadence: product identifiers, names, descriptions, brand, images, variants with SKUs, prices, weights, dimensions, and availability. Follow these rules:

1. JSON and CSV are both acceptable. Stability is what matters: the same product carries the same supplier product ID on every read, because the ID is how the platform matches feed rows to ERP products across syncs.
2. Never change your IDs. Changed IDs make the platform treat every product as new: duplicates on the storefront, orphaned price history, and broken taxonomy placement.
3. Include everything the pricing formula needs — cost, and weight for the shipping tier — and everything the storefront renders: images and descriptions. A feed row missing images creates a product someone has to fix by hand.
4. Flag discontinuations explicitly rather than silently dropping the product, so the platform deactivates it in an orderly way instead of discovering the absence.
5. Normalize brand names on your side — see Brand and Manufacturer (§1.2.13). The pipeline normalizes against the directory, but a feed that arrives clean gets its products live faster.

## Rate limits and backpressure

1. When a feed endpoint answers `429`, the platform marks that lane rate-limited for thirty minutes — the `sync.rate_limit_backoff_minutes` setting — and keeps the other lanes moving. One slow supplier does not stall the marketplace.
2. Build your feed endpoint to handle the five-minute cadence comfortably.
3. If you need to throttle, answer `429` with `Retry-After` rather than timing out. A timeout is ambiguous — did the read happen? A `429` is explicit.
4. Keep the feed fast. The sync's budget per supplier is bounded, and a feed that takes twenty minutes to serve gets an incomplete read.

## Bulk export

The reverse path — platform data out at volume — follows the same shape:

- Full catalog exports carry product, variant, price, taxonomy, and availability as point-in-time snapshots with a generated-at timestamp.
- Use exports for replication — a franchisee's local system, a marketing platform's catalog — not for real-time decisions.
- For fresher data than the export cadence, combine the two paths: bulk export for the baseline, webhooks for the changes — see Webhooks (§1.2.16).
- Do not poll the live tables row by row. That is the path that gets rate-limited; the export exists so you do not have to.

## Data quality is the contract

- Deduplicate on your side before the platform has to. The same product under two supplier IDs becomes two storefront listings; the platform's duplicate detection is a safety net, not a service.
- Do not churn fields cosmetically. A description that changes whitespace on every read defeats the comparison hash and wastes the sync budget.
- The platform's normalization — taxonomy mapping, price computation, duplicate detection — runs after ingestion. Your feed's job is to make that normalization uneventful.
- A supplier whose feed is clean gets products live faster with fewer interventions. A supplier whose feed is disordered waits on manual review.

Questions about feeds or bulk export: support@aapawz.com.
