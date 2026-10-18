---
number: "1.2.25"
title: "API Policies"
slug: "api-policies"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-25-api-policies.md"
---

# API Policies

This guide summarizes, for builders, the developer instruments that govern use of the Pawz Shop API: the Developer Agreement (§2.7.1), the Developer API Terms (§2.7.2), and the Acceptable Use and Rate Limits (§2.7.3). It creates no terms of its own. Where this summary and any of those instruments differ, the instrument governs — read the instrument, not the summary, before you rely on a rule. The summary exists so an integrator can find the right instrument and understand, in working terms, what it requires: what you may do with platform data and capabilities, what you may not, and what happens when the line is crossed.

## Access is issued, not self-serve

API access is issued by the Company and gated by seller type. API credentials are issued to manufacturer and supplier sellers, for importing data. There is no self-serve key signup, and no other seller type receives API credentials; resellers and drop shippers import by file upload instead. Every policy in this guide applies to an issued credential from its first call.

## Fair use

The API exists to build on the platform, not to extract from it. Normal integration traffic — syncing your products, managing your orders, reading your analytics — is permitted within your quota. The following are not fair use:

- Replicating the platform's catalog to compete with it.
- Scraping buyer data.
- Reselling API access to third parties.
- Using the API to build a competing marketplace on the platform's data.

The distinction is intent made visible through behavior: an integration that reads its own seller's data is using the API; an integration that reads everyone's data to copy the marketplace is abusing it. The platform monitors for the patterns — broad scans, full-table exports outside the bulk path, and cross-tenant reads, which are a security incident under Security and Compliance (§1.2.21), not only a policy violation. Fair-use violations end with revoked credentials, not warnings.

## Data usage

Data you access through the API is licensed, not sold. You may use it to operate your integration and serve the seller or buyer it belongs to. You may not:

- Sell platform data.
- Share it with third parties beyond what is needed to provide your service.
- Use buyer data for purposes the buyer did not consent to.
- Retain data after the authorizing relationship ends.

When a seller disconnects your integration, their data is deleted on the defined schedule — from your database, your caches, your exports, your analytics, and your AI training data. Aggregated, anonymized statistics are permitted only where the aggregation genuinely prevents re-identification and the sellers have not opted out. If your business model depends on the data rather than the service, the business model is the violation.

## Rate limits and quotas as policy

The technical limits in Core Concepts (§1.2.3) are also policy. Circumventing them — rotating keys to avoid per-key limits, distributing load across false identities, ignoring `Retry-After` — is a violation of the Acceptable Use and Rate Limits (§2.7.3) independent of any technical harm. The feed-sync code models the intended behavior: a `429` means back off for the stated window while other work continues — see Feeds and Bulk Data (§1.2.17). Quota tiers are commercial: the tier issued reflects the use described at issuance, and a material change in use calls for a new tier, not silent overage. If you are consistently near quota because the business grew, that is a success to mark with a tier upgrade, not a limit to engineer around.

## Deprecation and breaking changes

The platform's commitments, stated in Core Concepts (§1.2.3): versions are explicit and pinned; breaking changes ship as new versions with migration guides; deprecations come with timelines measured in months and keep working through the window. Your commitments in return:

1. Pin your API version.
2. Treat deprecation warnings as alerts.
3. Migrate within the window.

Integrations running on deprecated versions past the window are disabled — not out of malice, but because unmaintained integrations are the ones that fail badly and blame the platform. Keep your contact information current so the notices reach someone who acts on them.

## Security obligations

The controls in Security and Compliance (§1.2.21), restated as obligations under the Developer API Terms (§2.7.2):

- Credentials stay secret and scoped; the service-role key never leaves the server — see Authentication and Authorization (§1.2.2).
- Webhook signatures are verified, following the `constructEvent` pattern in Webhooks (§1.2.16).
- Card data never touches your systems — see Payments (§1.2.9).
- Tenant boundaries are absolute: every query carries the tenant explicitly, because the privileged key does not scope the query for you — see Core Concepts (§1.2.3).
- Money writes follow the six integrity rules: single transaction, idempotency key, journal balance guardrail, returns as new negative rows, and the rest as stated in §1.2.21.
- Incidents are disclosed promptly. A security failure in your integration that exposes platform data is your breach to run: contain it, disclose it to the platform and to affected parties quickly and completely, remediate, and document. Prompt, honest disclosure is treated as mitigation; concealment as aggravation — because it is.

## AI obligations

Agents built on the platform are bound by the contract in AI Agents and MCP (§1.2.20) and by the Automated Access and Agent Disclosure (§2.7.11): disclose the agent in every interaction, meter every invocation through `ai_invocations` — the fail-soft logger in §1.2.20 is the pattern — constrain the agent to its declared scope, and pass evaluations before exposure. An unregistered agent invoking platform actions is treated as unauthorized access. Seller-operated AI features stay off until the `seller_ai_disclosures` acknowledgement row exists; your integration checks the row — it does not assume consent.

## Enforcement and appeals

Violations are handled in ordinary steps: investigation, notice, an opportunity to cure, restriction of access for ongoing violations, and revocation of credentials for severe or repeated violations. Every enforcement action cites the policy violated and the evidence observed. Every action may be appealed through the channel the Developer Agreement (§2.7.1) provides; appeals on enforcement of these policies go to legal@aapawz.com. The platform does not want to revoke integrations — every revocation is a seller whose tooling broke — but it does revoke, because one bad integration's reach is every seller and buyer it touches. Build as if revocation is real, because it is.

## The relationship

The API program works when both sides hold up their end: the platform keeps the API stable and documented, and states plainly what each surface does; the integrator builds within the contract, respects the data, and maintains the integration. The Developer Agreement (§2.7.1), the Developer API Terms (§2.7.2), and the Acceptable Use and Rate Limits (§2.7.3) are the written form of that arrangement. Cite them by section, not by memory — and when a policy changes, the change comes with the same notice and migration discipline as any API change.

Questions about these policies: support@aapawz.com. Appeals and legal notices: legal@aapawz.com.
