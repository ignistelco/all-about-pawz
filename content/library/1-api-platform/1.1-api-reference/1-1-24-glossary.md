---
number: "1.1.24"
title: "Glossary"
slug: "glossary"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-24-glossary.md"
---

# Glossary

This document defines the terms used across the API Reference (§1.1), as they are used in the schema, the repository code, and the Platform's documented rules.

**Allocation** — stock committed to a specific order line downstream of reservation (`erp_inventory_balances.allocated`). Part of the availability computation.

**API key (project)** — the Supabase `anon` or `service_role` key sent as the `apikey` header. Not a per-developer credential (see Authentication Endpoints (§1.1.2)).

**Application fee** — the Platform's cut on a Stripe destination charge, set via `application_fee_amount` at PaymentIntent creation (see Payments Endpoints (§1.1.8)).

**Availability** — `on_hand − reserved − allocated − picked − packed`, exposed per SKU per warehouse in `erp_inventory_availability`. The only quantity the storefront may sell against.

**Catalog item** — one `commerce_catalog_items` row: the storefront-facing representation of a single SKU. Carries visibility flags (`active`, `ecommerce_enabled`, `sellable`) but never a price.

**CatalogProduct.priceCents** — the active unit price in cents as resolved by `getCatalogProductById` in `src/lib/enterprise/catalog.ts` (sale price when on sale, otherwise the base price from `commerce_prices`). What the chat route's product cards carry as `price` and what checkout's `activePriceCents` reads. Cents — not the `numeric` dollars on `commerce_prices`.

**Chargeback** — a buyer-initiated reversal through the card network, recorded via `commerce_disputes` and resolved through the Platform's dispute workflow.

**Clawback (transfer reversal)** — `stripe.Transfer.create_reversal` pulling funds from a seller's Express balance after a dispute finding. Recorded in `seller_wallet_transactions` and `commerce_refunds`.

**Compare-at price** — `commerce_prices.compare_at_price`: the strikethrough anchor. Only set from a real prior price or an approved promotion — never invented.

**Destination charge** — the Stripe charge type the marketplace uses: the buyer pays the Platform, the platform fee is taken, and the remainder is transferred to the seller's Express account in the same operation.

**Drawer-open** — the Pawzly chat request with `open: true` (see Veterinary and Pharmacy Endpoints (§1.1.14)): returns the greeting and up to 4 Algolia product cards before the shopper types anything. No triage, no persistence.

**Dropship** — fulfillment where the supplier ships directly to the buyer. `erp_products.product_type = 'supplier_dropship'`; `commerce_catalog_items.item_type = 'dropship'`. The only active supplier lanes are PetDropshipper and CJ Dropshipping.

**Flow type** — `metadata.flow_type` on the Stripe Checkout Session and the `commerce_orders.metadata` JSONB: `'shop'` for storefront checkout. The webhook keys off it to recognize the flow (see Orders Endpoints (§1.1.5) and Webhook Event Schemas (§1.1.15)).

**Fulfillment order** — one `erp_fulfillment_orders` row: the warehouse document that moves an order through release → pick → pack → stage → dispatch.

**hasFreeShipping** — `src/lib/shipping-club.ts`: returns whether an email belongs to an active recurring-subscription member. Free shipping exists only for subscription members; the checkout route credits the baked-in shipping per unit on consumables when this is true.

**Idempotency key** — a client-generated UUID scoped to (`tenant_id`, `operation`), stored in `commerce_idempotency`, `erp_idempotency_keys`, or `crm_idempotency_keys`, making retried writes safe. Enforcement exists in `completePosSale`, the webhook's `processor_transaction_id` mirror, and `acct_post_journal` — there is no header middleware (see Idempotency Keys (§1.1.20)).

**Landed cost** — product cost plus freight to the buyer. The Platform's seller-selection rule: choose the seller by landed cost, not product cost alone (CJ freight is quoted per destination via CJ's freight API).

**Manual override** — `commerce_prices.manual_override = true`: a hand-set price that pricing jobs must not overwrite.

**Marketplace facilitator** — the Platform's tax role: above the $100,000 Tennessee threshold, the Platform (not the seller) collects and remits sales tax on marketplace transactions.

**Mirror (webhook)** — `mirrorToCommercePayments` in `src/app/api/stripe/webhook/route.ts`: writes the `commerce_payments` row that keeps `/admin/payments` in sync with the Stripe ledger, idempotent on `processor_transaction_id`, promoting a pre-created `PENDING` row when one exists. Best-effort — a mirror failure never blocks the webhook.

**Option signature** — `erp_product_variants.option_signature`: the dedupe key for a variant's option combination.

**Order number** — `ORD-` plus the first 8 hex characters of the commerce order UUID, uppercased (for example `ORD-A1B2C3D4`), generated in `src/app/api/shop/checkout/route.ts`. A display label, not a primary key — the row id is the full UUID.

**Payment number** — `PAY-` plus the last 10 digits of the epoch timestamp plus `-` plus 3 random base-36 chars (for example `PAY-1760412345-x7k`), generated by the webhook's `mirrorToCommercePayments` for each `commerce_payments` row.

**Payout** — movement of a seller's Express balance to their bank account, scheduled in `seller_payouts` and delayed 7–14 days rolling (see Payments Endpoints (§1.1.8)).

**pawz_session** — the signed session cookie (`SESSION_COOKIE_NAME` in `src/lib/pawz-auth.ts`). `sessionForSiteFlow` (`src/lib/portal-session-scope.ts`) verifies it, falling back to the Supabase SSR session for site-origin sign-ins. For shop checkout it is the only authority on who is placing the order — a client-sent `customerId` is accepted but never trusted.

**Price list** — one `commerce_price_lists` row (current value: `RETAIL`). Prices are per (`catalog_item_id`, `price_list_id`); one current price per pair — upsert, never blind-insert.

**RLS (Row-Level Security)** — Postgres policies that scope every query to the caller's tenant. The `service_role` key bypasses RLS; all other credentials are subject to it.

**RMA (return merchandise authorization)** — one `erp_return_authorizations` row tracking request → approve → receive → inspect → refund or complete.

**RPC** — a Postgres function exposed by PostgREST at `POST /rest/v1/rpc/{name}`. The storefront's read paths (`search_enterprise_products`, `get_bulk_availability`) are RPCs.

**Sale tier** — the weight-based shipping tier baked into the displayed price ($9, $12, $15, $19, $32, $39, $46, $60), applied by `shipping_apply_tiers`. CJ items substitute quoted freight.

**sanitizeApiErrorText** — `src/lib/api-error-text.ts`: the client-safe error text sanitizer. Swaps technical payloads (PostgREST codes, Postgres `42xxx` codes, missing-relation messages) for plain language before they reach the UI.

**Seller wallet** — one `seller_wallets` row per seller (`balance`, `pending_balance`); every movement is a `seller_wallet_transactions` row.

**Service role** — the Supabase key that bypasses RLS. Server-side only; never exposed to clients or partners.

**Shipment** — one `erp_shipments` row: a parcel with carrier, tracking number, and label, under a fulfillment order.

**SKU** — one `erp_product_skus` row: a buyable variant combination with its own price, cost, weight, and barcode.

**SPU (standard product unit)** — one `erp_products` row: the product family. One family or SPU → one row. Variants hang off it; SKUs hang off variants.

**Tenant** — one `tenants` row: the isolation boundary. Every data table carries `tenant_id`; the marketplace tenant is `b2a3b20c-9816-5518-92db-f9395c063acd`.

**Tracking event** — one `erp_tracking_events` row: a carrier scan against a shipment, stored with the raw carrier payload.

**Triage throttle** — the in-memory per-IP rate limit on `POST /api/pawzly/chat`: 20 requests per 60-second window, `429` past it (see Rate Limit Headers (§1.1.18)). Process-local, resets on deploy.

**VCPR (veterinarian-client-patient relationship)** — the legal prerequisite for prescription and much of telehealth. Governed per-state by `state_vcpr_rules` (51 rows, `legal_reviewed: false`); cannot be established by electronic means alone in Tennessee (TN Code Ann. §63-12-103). No code in this repository writes `virtual_vcprs` rows or enforces the matrix (see Veterinary and Pharmacy Endpoints (§1.1.14)).

**Variant** — one `erp_product_variants` row: an option combination of a product, with detail in `attributes` JSONB.

**Vet lead** — one `vet_leads` row: a tele-vet intake (`owner_name`, contact, pet identity, `symptoms_summary`, `urgency`, `consent_to_contact`). Status `new` until a partner vet works it. The table held 0 rows as of October 14, 2026.

**Webhook (inbound)** — a provider event received at `/api/stripe/webhook` and logged in `commerce_webhook_events` with signature verification and dedupe on `external_event_id` (see Webhook Event Schemas (§1.1.15)).
