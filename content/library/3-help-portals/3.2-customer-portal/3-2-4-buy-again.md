---
number: "3.2.4"
title: "Buy Again"
slug: "buy-again"
audience: "buyer"
template: "B"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "3-help-portals/3.2-customer-portal/3-2-4-buy-again.md"
---

# Buy Again

This page covers how Buy Again at `/customer/orders/buy-again` builds your reorder list, why the prices shown are today's prices, and the three states a product on the list can be in.

## How the list is built

Buy Again reads your full order history and collects every distinct product you have bought, most recent first, with repeats shown once. Each product appears as a card with an Add to Bag button. Adding from here puts the item in the same bag the shop uses, so you can add items here and continue shopping in the shop with everything in one bag at checkout. The button shows a brief Added confirmation so you can see that the tap registered.

## Prices are today's prices

Every product is priced from the current catalog when the page loads, not from the price recorded on your old order. If the price has risen since you last bought the item, you see the new price before you add it to your bag.

Your order history keeps showing what you actually paid. Buy Again shows what you would pay now. See Order History (§3.2.2).

## The three states of a product

Each card is checked against the current catalog:

1. **Available and in stock.** A normal card: current price, product image, an Add to Bag button, and a link to the product page. Where a genuine comparison price exists — a real earlier price or an approved promotion — the struck-through price appears beside the current price.
2. **Available but out of stock.** The card shows the product marked out of stock, and Add to Bag is disabled. The card remains visible so you can decide whether to wait or choose a substitute.
3. **No longer in the shop.** The card shows the product name from your order history with a note that it is no longer available in the shop. The product was discontinued or removed from sale. It is shown rather than silently dropped, so you can see what happened to it.

## Notes

- If you have never bought anything, the page shows an empty message and points you to the shop. It is not an error.
- A product bought several times appears once. Its position is set by your most recent purchase of it.
- For products you have saved but not yet bought, use your Wish List (§3.2.5). For scheduled repeat shipments of eligible consumables, see Reship (§3.2.6).

> [!CONTACT]
> Questions about reordering or a product that is no longer available: support@aapawz.com.
