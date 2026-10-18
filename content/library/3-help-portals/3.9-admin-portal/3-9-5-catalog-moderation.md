---
number: "3.9.5"
title: "Catalog Moderation"
slug: "catalog-moderation"
audience: "admin"
template: "B"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "3-help-portals/3.9-admin-portal/3-9-5-catalog-moderation.md"
---

# Catalog Moderation

This page covers catalog moderation in the admin portal: the review queue at `/admin/catalog-review`, and the moderation checks performed on the products, pricing, listings, and taxonomy surfaces. Moderation keeps the catalog accurate — real products, correct prices, correct placement — because buyers purchase on the strength of what the catalog states. This page summarizes the listing rules in the seller policies (§2.3.25–§2.3.37), which govern.

## Before you begin

- Required permission: the products and services module grant, at write level for any change you make outside the review queue.
- The review queue itself is a read surface. It does not approve, reject, edit, or suppress items. Catalog changes are made on the product and listing surfaces described below.

## Using the review queue

1. Open `/admin/catalog-review`.
2. Search by product name, slug, or brand to narrow the list. The list is paginated at 50 items per page, and the header shows the total count.
3. Read each row: product name, slug, brand, price, and status.
4. Read any information banner shown above the list. The banner carries notes about the result set, such as a filter applied or a data caution, and it affects how the rows should be read.
5. Record anything that needs action, and make the change on the surface that owns it — products, pricing, or listings — not from the queue.

## Moderation checks

**Products.** On the products surface, verify the fundamentals: one product family has one product record; variants are recorded as separate stock-keeping units; and the supplier linkage is correct. The same product supplied from two sources is one product with two supply sources, not two products. Where you find the same item recorded twice, treat it as a deduplication candidate — but deduplicate within the taxonomy, never by name or price alone, because one product may legitimately appear in more than one category.

**Pricing.** The displayed price is stored on the price record together with the cost and shipping figures it was derived from, so moderation checks stored values, not formulas. Look for:

- A stored price that does not agree with the cost and shipping figures on its own record.
- Manually set price records. A manual price is not overwritten by pricing jobs; verify the manual setting was intentional before leaving it in place.
- More than one current price for the same catalog item and price list. That is a data-integrity error, not a display variation.

> [!WARNING]
> Never record a comparison or strikethrough price that is not a real prior price or an approved promotion price. A strikethrough price without a real basis misstates the price history to the buyer.

**Listings.** On the listings surface, check seller listings against the catalog. Brand gating applies: a seller may list a gated brand only with a verified authorization — a purchase order or a manufacturer authorization — under the Brand Gating Policy (Sellers) (§2.3.48), which governs. The gate applies to seller listings only; it does not apply to products the Company itself sells, which are shown as "Sold by Pawz Shop."

**Categories, brands, and filters.** Taxonomy placement is a measure of a listing's reliability. A product placed in the wrong category is a moderation issue even when every other part of the record is correct, because buyers navigate and filter by category.

## A regular moderation routine

1. Open the review queue and scan the newest items.
2. Check the price of anything that looks out of line against the figures on its price record.
3. Check the category placement of newly imported items; supplier imports do not always arrive in the right category.
4. For seller listings of gated brands, confirm a verified authorization is on record.
5. Record what you changed and why. If the change is not in the audit log, it cannot be shown to have happened; see Audit Logs (§3.9.15).

## Troubleshooting

- **The queue shows items that should not be sellable.** Status values in the catalog are not uniform in form. Verify the actual status values in the records before acting on a group of items; do not assume a status word means what it appears to mean.
- **Prices look wrong across a whole supplier's range.** A pricing job may have run with a wrong input, such as a wrong cost figure or missing freight. Correct the input and re-run the price computation. Do not correct prices record by record at scale: hand-edited prices are marked as manual and are then skipped by later pricing jobs, which removes those records from automated correction permanently.
- **The same product appears twice from one supplier.** Deduplicate within the taxonomy. Where prices differ, the lowest valid price stands; an item with a zero or missing price never displaces a priced item. Archive the duplicate record; do not delete it, so the change can be reversed.

## Related pages

- Sellers Management (§3.9.12)
- Policy Enforcement (§3.9.6)
- Audit Logs (§3.9.15)

> [!CONTACT]
> Catalog data-integrity problems: support@aapawz.com.
