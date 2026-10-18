---
number: "1.2.21"
title: "Security and Compliance"
slug: "security-and-compliance"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-21-security-compliance.md"
---

# Security and Compliance

Security on All About Pawz is divided into three parts: the database enforces isolation, the API enforces authorization, and your integration enforces discipline. The platform holds the first two; the third is yours, and it is where breaches actually happen. This guide states the controls your integration runs against and the compliance duties it touches. It is an integration guide, not legal advice.

## Tenant isolation

1. Every data table carries `tenant_id`, and row-level security enforces that a credential sees only its own tenant's rows — enforced by the database, not by your query. A missing tenant scope returns nothing rather than everything.
2. Always operate in an explicit tenant context. Server-side, `TENANT_ID()` resolves the tenant and falls back to the marketplace tenant when the environment variable is unset — check the environment before you blame the data.
3. Never cache across tenants, and never expose tenant selection to unauthorized users.
4. Treat any cross-tenant data access as a security incident, not a defect.
5. The service-role key bypasses row-level security entirely. It never leaves the server, never appears in client code, and never gets logged. The credential split lives in `src/lib/supabase.ts`.
6. If your design needs the browser to read platform data, it uses the anon key with row-level security doing the enforcement — and you test the policies with the anon key, not the service role, because the policies are the security boundary.

## The money-code integrity rules

`src/lib/enterprise/pos.ts` states its financial integrity rules as a numbered list. They are the security contract for anything that touches money:

1. A single database transaction — BEGIN, COMMIT, ROLLBACK. The sale either fully posts or fully does not.
2. The idempotency key in `commerce_idempotency`: a retried request returns the cached response instead of double-posting.
3. The journal balance guardrail: total debits minus total credits must equal zero before commit, or the transaction rolls back.
4. Returns create new negative rows. Historical rows are never updated or deleted.
5. Gift cards draw from a distinct ledger, with `balance_before` and `balance_after` logged on every movement.
6. The cash drawer opens through the ESC/POS command embedded in the receipt's raw text.

The card payments module in `src/lib/card-payments.ts` adds the availability rule: when `STRIPE_SECRET_KEY` is not set, card charging fails with `503` and code `stripe_not_configured`, with a message naming what still works. The system degrades to cash, check, gift card, and manual records rather than failing open.

## Credential hygiene

1. Secret keys live in secret managers, injected at deploy time — never in repositories, images, logs, or chat.
2. Rotate on schedule and on suspicion, with overlap so rotation does not cause downtime.
3. Scope keys to the minimum the integration needs, name them by purpose, and alert on anomalous use — a sync key reading the payments domain at 3 a.m. is an alert, not a curiosity.
4. Webhook signing secrets are verified on every delivery with constant-time comparison; follow the `constructEvent` pattern in Webhooks (§1.2.16). OAuth refresh tokens are encrypted at rest.
5. If you would not email it, do not log it. Keys in logs are keys compromised.
6. Treat `401` as a signal to investigate — check for key corruption first, the classic cause on this platform — not as a cue to retry.

## Payments and PCI

Card data never touches your integration or the platform's database. Stripe handles card input (Elements for keyed register payments), tokenization, and storage. The platform sees PaymentIntent IDs, transfer IDs, and fee amounts — never primary account numbers, never card verification values. Cards on file live on the Stripe customer object, resolved through the CRM → shop record → `stripeCustomerId` chain; no local table stores payment-method IDs. This keeps the platform's PCI scope minimal, and your integration must preserve it: never accept, log, or transmit raw card numbers, even temporarily. An integration found handling raw card data loses its payment scopes immediately.

## Seller identity and tax compliance

- The INFORM Act requires marketplaces to collect and verify seller identity for high-volume sellers and keep it current. The platform collects this at onboarding through Stripe's identity verification flow, in the Connect onboarding described in Payments (§1.2.9). Your integration does not re-collect it and does not store copies.
- Stripe generates 1099-K forms for sellers. The platform remits marketplace-facilitator sales tax where thresholds are met — in Tennessee, $100,000 in gross sales to Tennessee buyers over twelve months.
- Your tax obligation is narrow but absolute: report transaction amounts accurately — and remember the TEXT money columns: parse them, do not trust them — do not misclassify what is taxable, and never promise a seller their tax treatment. That sits between the seller and their accountant.

## Content and intellectual property

The DMCA process is operational: rights holders submit takedown notices, the platform acts expeditiously, sellers hold counter-notice rights, and repeat infringers lose the platform. DMCA notices go to the designated agent at legal@aapawz.com. If your integration lists products — especially a feed integration — it is your responsibility not to supply infringing content: counterfeit brand goods, copied images, plagiarized descriptions. The brand gating in Brand and Manufacturer (§1.2.13) is one control; your supply chain is the other. A feed full of counterfeits does not get a warning; it gets disconnected.

## Data retention and deletion

Customer data is kept as long as it is needed — orders for tax and dispute windows, accounts for the relationship — and deleted on the defined schedule after. When a customer or seller requests deletion, your integration honors it across every store it controls: your database, your caches, your exports, your analytics, and your AI training data. Deleting from the application while keeping the warehouse export is not deletion. Build the deletion path when you build the storage, not when the request arrives.

## What to build

Threat-model your integration before you ship it: what happens if the key leaks, if the webhook endpoint is discovered, if a seller's grant is abused, if your database is breached. The answers should be uneventful — rotated keys, verified signatures, revoked grants, encrypted fields, transactional money writes under the six integrity rules, and nothing sensitive stored. Security work gets no credit for working; it gets noticed for failing. Build for the day you are glad nobody noticed.

Security questions: support@aapawz.com. Legal notices, including DMCA notices: legal@aapawz.com.
