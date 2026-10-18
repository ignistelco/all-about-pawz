---
number: "1.2.10"
title: "Pricing"
slug: "pricing"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-10-pricing.md"
---

# Pricing

Pricing on the Platform follows one rule with no exceptions: the displayed price is computed once, at write time, and stored. Nothing in the read path — not the storefront, not an edge function, not the API — multiplies, adds, or adjusts. Price is data, not logic.

Every pricing bug in the Platform's history came from something computing a price at read time that disagreed with the stored price, which is why the rule is absolute: if you see a wrong price on the site, the question is always "what was written to the price row," never "what did the frontend compute." One codebase fact worth knowing: the 1.55 multiplier appears nowhere in the application code — pricing is computed in the import and pricing pipeline (SQL), not in TypeScript. The read path does no arithmetic at all.

## The formula

Displayed price equals supplier cost times 1.55, plus shipping:

```
price = (cost × 1.55) + shipping
```

The 1.55 is the Platform's 55% markup; the shipping component is the weight-based tier ($9 / $12 / $15 / $19 / $32 / $39 / $46 / $60 bands) for PetDropshipper items. The multiplication happens once, when the price row is written — by the import pipeline, the pricing function, or an admin action — and the result lands in `commerce_prices.price` against the catalog item.

A product whose supplier cost changes gets its price recomputed and rewritten; the storefront never does the math. The price row also carries `cost_price` and `shipping_cost`: the audit trail of how the price was derived. If those are empty, the row's origin is unknown — treat it as suspect.

## CJ freight: the landed-cost rule

CJ Dropshipping items follow the same formula with one substitution: instead of the generic weight tier, the shipping component is the destination-specific freight quoted from CJ's `POST /api2.0/v1/logistic/freightCalculate`. CJ's freight is the Platform's actual shipping cost on those items — CJ ships directly to the customer — so the displayed price becomes `(product cost × 1.55) + quoted CJ freight`.

This is also why seller selection across duplicate CJ listings uses landed cost (product + freight), not product cost alone: suppliers who inflate freight to mask low product costs lose under landed-cost comparison. Until a CJ item has its freight quoted, its price row is incomplete — the item is sellable only once the freight component is in.

## Reading prices

Join `commerce_catalog_items` to `commerce_prices` for the current selling price. Two things to know:

- A catalog item may historically have multiple current price rows (a known data condition from overlapping writers). The read contract is one current price per item, so take the latest and report duplicates as a data-quality issue rather than summing or averaging them.
- `manual_override = true` marks a hand-set price the pipeline must never overwrite: the pricing jobs skip flagged rows on recompute, so a merchandiser's price survives the next sync. If your integration sets prices, it sets the flag honestly — flagging a computed price as manual is how prices go stale.

Price writers are idempotent upserts keyed on the catalog item: concurrent writers converge instead of multiplying rows. Changing a price never rewrites history — past orders keep the frozen line-item price from checkout (see Orders (§1.2.6)).

## Discounts are not price edits

The codebase is explicit about this separation. `src/lib/enterprise/promotions.ts` implements the rule: promotions are the discount template (`commerce_promotions`: `percent_off`, `amount_off`, `bogo`, `set_price`, plus caps, rules, and actions); coupons are the redeemable code (`commerce_coupons`) that points at a promotion or stands alone. A coupon validates against its promotion's value, type, `minimum_subtotal`, and `maximum_discount` to compute the discount — and a promotion's scope is a set of targets in any mix: catalog products and/or taxonomy nodes at any level, a node covering its subtree.

The price row keeps the everyday price; the promotion carries the reduction; the storefront renders both. Never implement a sale by overwriting the price row: that destroys the everyday price, breaks the manual-override flag's meaning, and makes the promotion un-auditable. The POS writer (`completePosSale` in `pos.ts`) resolves eligible lines and computes the discount through `loadPromotionTargets`, `resolveEligibleLines`, and `computePromotionDiscount` — the same functions, the same math, one implementation.

Subscription and autoship pricing follows the same pattern: eligibility is flagged on product metadata (`autoship_eligible`), the subscriber discount is a checkout-time adjustment, and the stored price does not move.

## Free shipping is a membership benefit, not a price

Only recurring-subscription members get free shipping. For everyone else, shipping is baked into the displayed price via the formula above. The shipping-club membership (`shipping_memberships`, activated by the Stripe webhook on `metadata.type = "shipping_club"`) is what the checkout checks — not a coupon, not a flag on the order.

## What to build

- **Building pricing:** write through the idempotent writer, recompute on cost or freight changes, flag manual overrides honestly, populate `cost_price` and `shipping_cost` on every row, and never compute at read.
- **Building the storefront or cart:** read the stored price, apply promotions as adjustments through the promotions module, and treat the price row as the single source of truth.
- **Building analytics:** margin is stored price minus landed cost (product cost + actual freight); the 1.55 is the policy input, not a number you re-derive.

Pricing is the Platform's most consequential data — a wrong price either loses money on every sale or overcharges every customer — so the contract is conservative by design: write carefully, read simply, and never improvise arithmetic at the edge.
