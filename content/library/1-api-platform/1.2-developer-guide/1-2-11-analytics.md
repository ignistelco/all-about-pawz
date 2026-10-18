---
number: "1.2.11"
title: "Analytics"
slug: "analytics"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-11-analytics.md"
---

# Analytics

Analytics on the Platform answers the questions the business runs on: what is selling, what is profitable, where customers come from, and what the AI costs. The data is already there — every order, every line item, every model invocation, every ledger posting is recorded. The analytics integration's job is to turn those records into answers without breaking the operational database in the process.

## The sources of truth

**Revenue** comes from `commerce_orders` joined to `commerce_order_items` — but revenue is recognized on payment and fulfillment, not on order creation. A `PAYMENT_PENDING` order is intent; count it in funnel analytics, never in revenue. Filter by `payment_status` and `fulfillment_status` before you aggregate, or your revenue number includes orders that never paid. Remember the data-shape warnings from Core Concepts (§1.2.3): money columns are TEXT like `"$25.27"` — aggregate with the same strip-and-cast pattern `parseMoney` uses, not `SUM()` on the raw column.

**Product performance** comes from line items: units, revenue, and (joined to the price and cost data) margin per SKU, per brand, per taxonomy node.

**Customer behavior** comes from orders grouped by `customer_id` — and note the twin: `commerce_orders.customer_id` is the shop customer id; the CRM twin is `crm_customers` via `source_customer_id` (see `loadOrder` in `src/lib/orders/lifecycle.ts` for the join). Unify before you segment, or one customer becomes two.

**AI cost** comes from `ai_invocations`: feature, provider, model reference, input and output tokens, computed cost, latency, and status — written by `logAiInvocation`, which is fail-soft by contract (it never throws; a logging failure must never break the AI call being logged) and stores NULL for any metric the provider did not expose rather than inventing it. That table is what makes AI spend accountable instead of mysterious.

## The accounting records

The general ledger is queryable, not just a concept. `supabase/rpcs/` ships the financial statements as SQL: `01_profit_and_loss.sql`, `02_balance_sheet.sql`, `03_trial_balance.sql`, and `04_general_ledger.sql`. The Stripe webhook posts every payment to the ledger via `postStripePaymentToGl` (revenue and cash for shop orders; deposit liability for bookings).

If your analytics needs finance-grade numbers, these RPCs and the ledger they read are the source — not the orders table, which is the operational record. The distinction matters: orders tell you what was sold; the ledger tells you what was earned.

## Querying responsibly

The operational tables are not an analytics warehouse.

- Aggregate in the database — `GROUP BY`, not "download and loop" — and put time bounds on every query. An unbounded scan over the orders table is the fastest way to degrade checkout for everyone.
- For recurring reporting, materialize: run the aggregation on a schedule and store the result, rather than recomputing "revenue by category for the last 90 days" on every dashboard load.
- If your integration needs near-real-time numbers, say so explicitly and accept the narrower scope that comes with it — real-time "orders in the last hour" is cheap; real-time "lifetime value recomputed per customer" is not.
- Scope every query by `tenant_id`: a franchise operator's dashboard shows their locations, not the marketplace.
- Use `withPg` for analytics SQL, not the PostgREST `repo` — the `repo` is for simple reads; analytics needs real SQL.

## The metrics that matter

Gross merchandise value (paid orders), net revenue (paid minus refunds), units per order, conversion (sessions to paid orders), return rate (refunds over paid orders, by product and by seller), and fulfillment latency (paid to shipped, by supplier lane).

Seller metrics: on-time fulfillment rate, return rate, dispute rate, and response time against the service-level clocks in the Service Level Requirements (§2.3.2). These feed seller standing, so they must be computed the same way everywhere: define each metric once, reference the definition, and never reimplement it. Two integrations computing "on-time rate" differently means two sellers getting different treatment for the same behavior — a fairness problem with legal consequences.

AI metrics: cost per feature, per seller, and per model; error and incident rates from `ai_incidents`; evaluation scores from `ai_evals`. The cost dashboard is how the Platform keeps AI spend intentional.

## Events versus state

The tables record state; analytics often needs events. An order's current `fulfillment_status` tells you where it is, not how long each stage took — for stage durations you need the transition history in `commerce_fulfillment_events` (remembering the `order_id`-NULL, payload-id quirk from Orders (§1.2.6)). The same applies to prices (when did it change, from what to what), inventory signals, and seller standing changes.

If your integration computes time-based metrics, make sure the underlying events exist before you promise the metric. Where event history does not exist, build the narrow version honestly rather than approximating from state.

## What to build

- **Dashboards:** aggregate server-side, materialize recurring reports, scope by tenant, and define each metric once.
- **Seller analytics:** the service-level metrics are the product — computed identically for every seller, with the methodology visible.
- **Marketing analytics:** the funnel is sessions → cart → checkout → paid → fulfilled → retained, and the drop-off between each stage is where the money is.
- **Finance analytics:** read the ledger RPCs, not the orders table.

Analytics earns its keep when the numbers drive decisions; a hundred metrics nobody acts on is slower and more expensive than the ten that change behavior.
