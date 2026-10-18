---
number: "1.2.19"
title: "Solution Providers"
slug: "solution-providers"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-19-solution-providers.md"
---

# Solution Providers

Solution providers are independent companies that build products on the Pawz Shop API for many sellers at once — repricing tools, inventory syncs, review managers, shipping optimizers, analytics dashboards, marketing automation. One provider does the integration work once and every seller it serves benefits. This guide states what providers build, how a provider is approved, and the technical obligations of building for many sellers at once. Provider access is issued by the Company after review; it is not self-serve, and the multi-tenant and credential disciplines below bind a provider from its first call.

## What providers build

The categories that matter:

- **Catalog tooling:** bulk editors, feed managers, duplicate resolvers.
- **Pricing intelligence:** repricers that recommend. They never overwrite stored prices directly; price is data written by the pricing pipeline — see Pricing (§1.2.10).
- **Inventory and order sync:** warehouse and ERP connectors working against the signals in Inventory (§1.2.5).
- **Fulfillment:** shipping label generation and tracking aggregation.
- **Customer communication:** review requests and post-purchase flows, within the messaging policy.
- **Analytics:** the seller-facing dashboards built on the metrics in Analytics (§1.2.11).
- **AI assistants:** built under the disclosure and metering contract in AI Agents and MCP (§1.2.20).

A product that moves money, writes catalog data, or contacts customers faces the highest review bar. Those are the capabilities where a bad provider does the most damage.

## Becoming a provider

1. Apply with the product described, the scopes it needs, and the data it touches. Approval is granted by the Company; there is no self-serve enrollment.
2. Review runs on three axes:
   - **Technical:** does the product implement the API contract — idempotency following the `commerce_idempotency` pattern, webhook signature verification following the Stripe webhook pattern in Webhooks (§1.2.16), and rate-limit discipline following the feed pattern in Feeds and Bulk Data (§1.2.17)?
   - **Security:** credential handling, data retention, and incident response.
   - **Commercial:** does the product compete with platform-native features in a way that confuses sellers, and does its pricing exploit the sellers it serves?
3. Approval grants a provider identity, a public listing with verified capabilities, and elevated quota.

The review is neither a formality nor an obstacle course. It exists because sellers trust the provider directory, and that trust is the program's product.

## The multi-tenant obligation

A provider serves many sellers from one codebase, and the tenant boundary is absolute.

1. Seller A's data never appears in Seller B's context — not in the interface, not in exports, and not in aggregate "benchmarks" unless the sellers opted in with informed consent.
2. The platform's own code models this: every `withPg` query carries the tenant explicitly, because the service-role key does not scope the query for you — see Authentication and Authorization (§1.2.2) and Core Concepts (§1.2.3). Your provider backend must do the same.
3. Keep one credential set per seller, encrypted, with the grant's scope recorded. Never use one seller's grant to access another seller's data, even for a quick check.
4. Never cache across tenant boundaries. Cross-tenant reads are the fastest way out of the program.
5. When a seller disconnects, delete their data on the defined schedule — from your database, your caches, your exports, and your analytics. Deleting data from the application while keeping the warehouse export is not deletion. Build the deletion path when you build the storage.

## Provider responsibilities

- **Uptime and support are yours, not the platform's.** If your repricer goes down, your sellers' prices go stale, and that is your incident to run.
- **Monitor your own signals.** Track your error rates, your quota consumption, and your webhook deliveries. The platform exposes the signals; you build the alerting.
- **Disclose incidents promptly.** A breach or data-integrity failure affecting sellers is reported to the platform and to affected sellers quickly and completely. Concealment is always worse than the incident.
- **Follow the money-code discipline** in Payments (§1.2.9) inside your own systems: idempotent writes, complete audit trails, and no parallel money logic.

## The directory and the badge

Approved providers are listed in the provider directory with verified capabilities, pricing, and support terms. The listing is earned continuously, not granted once: seller ratings, incident history, and scope hygiene feed the listing's standing, and providers that let security lapse or support deteriorate lose placement. Sellers choose providers from the directory trusting that the platform vetted them. The program's job is to keep that trust accurate — build as if your listing depends on it, because it does.

Questions about the provider program: support@aapawz.com.
