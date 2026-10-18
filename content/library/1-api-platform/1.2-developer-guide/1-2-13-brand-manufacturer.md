---
number: "1.2.13"
title: "Brand and Manufacturer"
slug: "brand-and-manufacturer"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-13-brand-manufacturer.md"
---

# Brand and Manufacturer

Brands are the trust anchor of the catalog: customers buy "KONG" or "Big Barker" as much as they buy the product. The brand integration surface has two sides — the manufacturer directory the Platform maintains, and the gating that decides which sellers may sell which brands. Both exist to solve the same problem: a marketplace where anyone can list any brand is a marketplace full of counterfeits.

## The brand directory

The `brands` table is the manufacturer record of authority: `name`, `slug`, `logo_url`, `website`. Product rows carry the brand as text; the table is the authority. The storefront renders brands at real routes — the brand index at `src/app/(site)/shop/brands/page.tsx` and the brand landing page at `src/app/(site)/shop/brands/[brand]/page.tsx` — and the admin portal manages them at `src/app/(portals)/admin/brands/page.tsx`.

When you render a brand — a logo on a product card, a brand filter in the facet rail (the `api-plp` edge function returns `facets.brands[]` for exactly this), a brand landing page — use the table's `logo_url` and link the `website`. Do not hotlink logos from elsewhere, do not invent brand pages for names with no row, and match on brand `name`, not on a guessed slug: names are the stable key the Platform curates. The slug is derived once and kept stable, because brand URLs accumulate search value and inbound links that break if the slug churns.

## Brand attribution on products

Every product names its brand, and the attribution must be exact — "KONG" is not "Kong Inc." is not "kong." The import pipeline normalizes brand names against the directory at ingestion; if your integration supplies products, supply the brand name exactly as the directory holds it, and flag anything that does not match rather than creating a near-duplicate brand.

Duplicate brand records split the catalog's brand facets, dilute brand pages, and make gating unenforceable — one brand, one row, enforced at write time. This is also a feed-quality rule (see Feeds and Bulk Data (§1.2.17)): normalize brand names on your side before the Platform has to.

## Brand gating

Not every seller may sell every brand. Gating is the control: to list a gated brand, the seller proves authorization — a purchase order from the brand or distributor, a wholesale account, a brand authorization letter. The check runs at listing time: ungated seller, gated brand, no authorization on file — the listing is blocked, with the reason stated and the remedy described (what documentation unlocks it).

Two rules are settled, and your integration must respect both:

1. Gating applies to marketplace sellers only. It never touches first-party dropship inventory — the Platform's own supplier lanes are not sellers and do not need authorization to sell what the Platform sources itself.
2. The gate is a governance function, not a catalog function: the catalog records the brand; the gating rules decide who sells it.

Your integration does not reimplement the gate; it surfaces the gate's decisions — which of the seller's listings are blocked, why, and what unlocks them.

## Manufacturer integrations

Brands and manufacturers integrate as data suppliers and as partners.

As suppliers, they provide the authoritative product data — names, descriptions, images, specifications — which is better than any scraped or reseller-provided copy. The feed path (§1.2.17) is how that data arrives, and manufacturer-provided data outranks reseller data when normalization conflicts arise.

As partners, manufacturers get brand analytics (how their products perform across the marketplace — built on the sources in Analytics (§1.2.11), scoped to their brand), minimum advertised price monitoring where the brand enforces it, and a direct channel for catalog corrections.

If you are building for a manufacturer: the product data feed is the foundation, the brand dashboard is the value, and the correction channel is what keeps the catalog honest. The intellectual property rule in Security and Compliance (§1.2.21) applies with full force to feeds: a feed full of counterfeits does not get a warning; it gets disconnected.

## What to build

- **Storefront features:** brand cards and carousels from the `brands` table, brand filters from the `api-plp` facet shape, and brand pages at the existing routes with stable slugs.
- **Seller tooling:** gating status per brand per seller, with the unlock path spelled out.
- **Manufacturer tooling:** feeds for authoritative product data, analytics for performance, and a correction workflow that reaches the catalog team.

Brands are how customers navigate trust; the integration's job is to make that trust verifiable — the right logo, the right products, sold by sellers authorized to sell them.
