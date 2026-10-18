---
number: "1.2.22"
title: "Systems Integrations"
slug: "systems-integrations"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-22-systems-integrations.md"
---

# Systems Integrations

Most integrations do not connect to "the Pawz Shop API" in the abstract — they connect a specific business system: the seller's ERP, their warehouse manager, their accounting software, their email platform. This guide maps each system to the platform surface it talks to, so you build the right integration instead of the generic one. One Supabase project hosts all of it: the same database serves the marketplace, the grooming business, the ERP, and the CRM, so every integration below is a different view onto shared data, not a separate database.

## ERP — Enterprise Resource Planning

The ERP is the product and cost truth: `erp_products`, `erp_product_variants`, and `erp_product_skus` — names, costs, suppliers, purchasability.

1. The integration syncs both directions. The seller's ERP pushes product and cost updates in through feeds — see Feeds and Bulk Data (§1.2.17); the `feed-sync` function writes these tables directly. The platform's ERP tables are what the seller's purchasing and costing reports read.
2. The fields the ERP cares about are the cost fields — `standard_cost` on the SKU, the same column `createSupplierOrders` reads at split time — supplier linkage (`supplier_id` in product metadata), and lifecycle flags (`is_active`, `is_sellable`, `is_purchasable`).
3. Price is not the ERP's to set. The pricing pipeline computes the selling price from cost — see Pricing (§1.2.10). The ERP supplies the cost honestly and the platform does the rest.

## PIM — Product Information Management

The PIM owns the sellable story: names, descriptions, images, attributes, and taxonomy placement. It reads and writes the catalog side — `erp_products` for the family story, `erp_product_variants.attributes` for variant detail, `product_taxonomy_nodes` for placement, and `commerce_product_media` for images, written by the feed-sync function.

The PIM's discipline is completeness: every sellable product has a name, a description, at least one image, a brand, and a taxonomy placement — and the PIM integration flags the gaps rather than publishing around them. The PIM never writes prices or inventory; those belong to the pricing pipeline and the supplier signals.

## OMS — Order Management

The OMS lives in `commerce_orders` and `commerce_order_items`, and the codebase provides the lifecycle toolkit in `src/lib/orders/lifecycle.ts`:

- `loadOrder` — the order with both customer stores resolved.
- `loadOrderItems` — items with SKUs and parsed prices.
- `logOrderEvent` — the event log, with the `order_id`-NULL convention.
- `parseShipTo` — the address parser that refuses to guess.
- `existingOrderLabel` — the already-labeled guard.
- `trackingUrlFor` — carrier to tracking URL.

The queue is paid-and-unfulfilled. The actions are fulfill, cancel, split, and exception-handle — each a guarded state transition under Orders (§1.2.6), never a raw status write. If the seller runs their own OMS, the integration keeps the two in sync, with the platform's order as the authority in conflicts.

## WMS — Warehouse Management

For sellers who hold their own stock, the WMS is the inventory authority: quantities, locations, lots, and reservations.

1. The integration publishes availability to the platform's inventory signals — see Inventory (§1.2.5) — and answers the revalidation checks before order submission.
2. The contract is conservative: report what you can ship, reserve on order, restore on cancellation. The platform's oversell protection for owned stock is only as good as the WMS's numbers.
3. For the platform's dropship lanes there is no WMS integration: the supplier's feed and stock endpoints are the warehouse.
4. The label-buy path has its own guard. `existingOrderLabel` treats a non-empty `tracking_number` as the "already labeled" state, and every buy path checks before purchasing, because a second buy silently overwrites tracking the business already paid for.

## CRM

The CRM is the customer truth: `crm_customers`, with the `source_customer_id` twin link to the shop `customers` table, plus pets, appointments, grooming history, and lifecycle segments.

- The paid-order pipeline itself performs CRM enrollment: `enrollCustomer`, called from the webhook's `handleCheckoutCompleted`.
- The card-payments module resolves the Stripe customer through the CRM → shop record → `stripeCustomerId` chain.
- An integration syncing customer data works both directions — the grooming business's bookings and the marketplace's order history, unified into one view.
- The hardest rule is consent: marketing contact requires opt-in, every message honors the channel preference, and deletion requests propagate everywhere. A CRM integration that sends unconsented marketing is a compliance incident under Security and Compliance (§1.2.21), not a marketing win.

## Accounting

The accounting integration reads the money trail: orders, payments, `commerce_refunds` with its approval fields, fees, and payouts — and the general ledger, queryable through the functions in `supabase/rpcs/`: profit and loss, balance sheet, trial balance, and general ledger. The Stripe webhook posts every payment to the general ledger through `postStripePaymentToGl`.

1. Reconcile platform records against Stripe records against the bank on the platform's cadence: daily reconciliation catches the drift that monthly reconciliation buries.
2. The accounting surface includes the Connect mechanics in Payments (§1.2.9) — application fees, transfer reversals, payout delays — because the books must reflect them: the platform fee is revenue, the seller transfer is a liability settled, the reversal is a contra-entry.
3. An accounting integration that cannot explain the flow of funds for any transaction is incomplete.

## Shipping

The shipping integration quotes, labels, and tracks. `src/lib/shipping/` holds the USPS client (`usps.ts`, `usps-client.ts`), the ship-from logic (`ship-from.ts`), and the settings (`settings.ts`), with `src/lib/shippo.ts` alongside.

- Quoting happens at checkout from the freight data: the CJ freight API for that lane, weight-tier estimates elsewhere.
- Labels are generated per supplier shipment, under the already-labeled guard.
- Tracking flows back to the order's `tracking_number`, `carrier`, and `tracking_status`, with URLs derived by `trackingUrlFor`.
- The reliability rule: every shipment has a tracking number, every tracking number is polled until delivery or exception, and exceptions route to the fulfillment exception paths in Fulfillment (§1.2.7).

## Marketing

The marketing integration reads the catalog and the customer data it is entitled to:

- Product feeds for ad platforms, through the bulk export path in Feeds and Bulk Data (§1.2.17).
- Customer segments for campaigns — opt-in only.
- Promotion definitions from `commerce_promotions` and `commerce_coupons`, served by the promotions engine in `src/lib/enterprise/promotions.ts` — see Pricing (§1.2.10).

It never invents prices or availability for ads: the feed carries the stored price and the live availability signal, because an ad promising a price the site does not honor is a false-advertising problem. Campaign attribution joins back to orders, so marketing spend is accountable to revenue, not to clicks. The email side runs through the system in Email Architecture (§1.2.23): templates by domain, per-tenant sending, and a full audit in `email_messages`.

## What to build

Pick your system, learn its tables, implement its contract, and respect the boundaries: the ERP does not set prices, the PIM does not touch inventory, the OMS does not invent policy, the CRM does not send unconsented marketing, accounting reconciles daily, shipping tracks everything, and marketing tells the truth. The codebase already contains the view-models that encode the hard-won rules — `lifecycle.ts`, `promotions.ts`, `card-payments.ts`. Read them before you reimplement them.

Questions about a systems integration: support@aapawz.com.
