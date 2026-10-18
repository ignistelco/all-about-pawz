---
number: "1.1.8"
title: "Payments Endpoints"
slug: "payments-endpoints"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-8-payments-endpoints.md"
---

# Payments Endpoints

Money moves through one inbound door — the Stripe webhook at `POST /api/stripe/webhook` — and lands in two ledgers. `payment_transactions` is the unified ledger: every Stripe event type the route handles writes a row there, upserted on `provider_transaction_id` so retried events do not duplicate. `commerce_payments` is the admin Payments interface's table; the webhook mirrors into it via `mirrorToCommercePayments`, idempotent on `processor_transaction_id` (the Stripe payment-intent id). The unified ledger is for reconciliation, `commerce_payments` is for the dashboard, and the mirror exists because `/admin/payments` reads the latter — without it, ecommerce revenue is invisible in the admin panel.

The Company collects payment for a seller's sale as the seller's limited agent for collection only, as stated in the Selling Terms of Service (§2.3.1). The money path for a third-party sale is Buyer → Stripe → Seller; the Company's bank account does not sit in the middle of a third-party transaction.

Access through the developer API is issued by the Company and is limited to manufacturer and supplier accounts, for importing, under the Developer Agreement (§2.7.1). The routes below state their own requirements as implemented; nothing in this document grants broader access.

## The payment lifecycle: checkout → webhook → mirror

The shop checkout (`POST /api/shop/checkout`, see Orders Endpoints (§1.1.5)) creates a Stripe Checkout Session with `metadata.flow_type = 'shop'`, `metadata.commerceOrderId`, and `metadata.cart_items` (JSON). When the buyer pays, Stripe fires `checkout.session.completed` and `handleCheckoutCompleted` runs this exact sequence:

1. **Branch routing.** Before anything generic, the handler checks `metadata.type`: `gift_card` (issues the card, idempotent per session id), `shipping_club` (activates `shipping_memberships`), `bath_club_signup` (activates the membership, posts perks points, sends the welcome + salon alert emails), `booking_payment` / `booking_deposit` (runs `applyBookingPayment`, idempotent), `card_payment` with `pending_charge_id` (finalizes through `finalizePendingCharge` — the point-of-sale counter flow — writes only the ledger row, then returns before the shop branches so revenue is not double-posted). Shop orders fall through to the generic handling.
2. **Unified ledger write.** `payment_transactions` upsert on `provider_transaction_id` = `session.payment_intent`: `provider: 'stripe'`, `transaction_type: 'payment'`, `status: 'completed'`, amount in dollars (cents ÷ 100), currency uppercased, `order_id` = the commerce order id, `metadata` carrying `stripe_session_id`, `flow_type`, `type`, `booking_id`, `cart_items`, `customer_email`, `processed_at`. The `onConflict: "provider_transaction_id"` upsert is the deduplication mechanism — this is how Stripe's retries stay harmless.
3. **Mirror to `commerce_payments`.** `mirrorToCommercePayments` runs three checks in order: (a) does a row with this `processor_transaction_id` already exist? If yes, no-op — the mirror is a no-op on re-delivery. (b) Is there a pre-created **PENDING** row keyed by `external_reference = <stripe session id>`? The counter and booking flows pre-create these; if found, the row is **promoted** (`status → 'succeeded'`, `processor_transaction_id` set) instead of duplicated. (c) Otherwise insert a fresh row: `payment_number` like `PAY-…` (minted from epoch + random), `tenant_id`, `sale_id: null` (no point-of-sale sale — this is an online payment), `payment_method_id` resolved from `commerce_payment_methods` where `code = 'stripe_card'` (mirror skipped with an error log if that method row is missing), `amount`, `tip_amount: 0`, currency, `status: 'succeeded'`. The mirror is best-effort by design — a mirror failure logs and never blocks the webhook.
4. **Order flip.** For shop orders: `commerce_orders` → `status: 'confirmed'`, `payment_status: 'paid'`, `stripe_payment_intent_id` set.
5. **Inventory.** `decrementInventoryForCartItems` writes `erp_inventory_movements` rows (`movement_type: 'sale'`) from the session's `cart_items` — no re-resolution of the cart.
6. **Supplier fan-out.** `createSupplierOrders` (see Fulfillment Endpoints (§1.1.6)).
7. **Fulfillment event + perks + CRM + receipt.** `commerce_fulfillment_events` gets `payment_confirmed`; perks posts `order_completed` points (idempotent on source + source id); `enrollCustomer` ensures the CRM profile; the branded order receipt email goes out, rebuilt from `metadata.cart_items`.
8. **General ledger posting** (`postStripePaymentToGl`): shop sales debit checking **1010** and credit revenue **4000** net of tax, with included tax credited to sales-tax payable **2200** (tax read from `session.total_details.amount_tax`). Non-shop payments (booking deposits) debit 1010 and credit customer-deposit **liability 2300** — not revenue until earned.

The webhook revalidates `/admin/orders`, `/admin/dashboard`, `/customer/orders`, `/customer/dashboard`, and `/shop` after every event, so the new state shows immediately.

**Express checkout** (wallet buttons on the product detail page) never creates a Checkout Session — it creates a PaymentIntent with `metadata.flow_type = 'shop'` and `metadata.commerceOrderId`. `handlePaymentIntentSucceeded` detects that shape, adapts the intent into the session shape, and calls `handleCheckoutCompleted` — identical ledger, inventory, receipt, and general ledger behavior. One path, two entry points.

## The real event catalog

These are the event types the route's `switch` actually handles — eleven cases, no more. Anything else logs `unhandled event type` and returns 200:

| Event | Handler | Writes |
|---|---|---|
| `checkout.session.completed` | `handleCheckoutCompleted` | `payment_transactions` (upsert), `commerce_payments` (mirror/promote), `commerce_orders` flip, `erp_inventory_movements`, `commerce_supplier_orders`, `commerce_fulfillment_events`, perks, CRM, receipt, general ledger |
| `payment_intent.succeeded` | `handlePaymentIntentSucceeded` | `payment_transactions` (upsert), `commerce_payments` (mirror), CRM enrollment; routes express-checkout shop intents into the full path above; `card_payment` intents finalize the pending charge first |
| `charge.refunded` | `handleChargeRefunded` | `payment_transactions` with `transaction_type: 'refund'`, **negative** amount, `provider_transaction_id` = the charge's payment intent |
| `invoice.paid` | `handleInvoicePaid` | `payment_transactions` (`transaction_type: 'subscription_payment'`), mirror, CRM, Bath Club renewal perks + period rollover on `subscriptions` |
| `invoice.upcoming` | `handleInvoiceUpcoming` | log line only — the renewal-reminder backstop |
| `customer.subscription.updated` / `.deleted` | `handleShippingClubSubscription` | `shipping_memberships` status sync (deleted → `canceled`), guarded on `metadata.type === 'shipping_club'` |
| `customer.updated` | `handleCustomerUpdated` | `crm_customers` first/last name + phone by lower(email) |
| `account.updated` | `handleAccountUpdated` | `tenant_stripe_accounts` flags via `syncTenantStripeAccountByStripeId` |
| `charge.dispute.created` | `fileDisputeTicket` | Support Desk ticket, category `payments`, priority `urgent`, deduplicated on `metadata->>'stripe_dispute_id'` |
| `charge.dispute.closed` | `noteDisputeClosed` | outcome appended to the existing ticket |

Signature verification happens before the switch: `stripe.webhooks.constructEvent(rawBody, sig, STRIPE_WEBHOOK_SECRET)`. A bad signature returns **400**. In production a missing signature or secret is also a 400; in development the route falls back to parsing the body unverified with a warning. The response contract is `{ processed: true, type: <event type> }`, or `{ error }` with 500 on a handler crash. There is **no** `commerce_webhook_events` write anywhere in the route — the table exists in the schema but had zero rows at verification; the operational event log is the structured console output plus the domain-table writes. Deduplication is the `payment_transactions` upsert conflict key plus the mirror's `processor_transaction_id` check.

## Stripe Connect Express — platform design

The settled design is Connect Express with **destination charges** (see Payments (§1.2.9) for the full description, and the limited payment collection agent provision in Article 5 of the Selling Terms of Service (§2.3.1) for the legal basis):

1. **Limited agent appointment.** The platform collects payment as the seller's limited agent.
2. **Destination charge.** The buyer's payment creates a charge on the platform with `transfer_data.destination` = the seller's Express account and `application_fee_amount` = the platform's fee. The buyer-to-seller obligation is satisfied at charge time.
3. **Delayed seller payouts.** 7–14 day rolling delay via the payout schedule, so disputes surface before money leaves.
4. **Clawbacks.** `stripe.Transfer.create_reversal` pulls funds back from the seller's Stripe balance; `refund_application_fee` optionally returns the platform fee to make the buyer whole. Fraud triggers a capability freeze on the Express account — indemnification and the operational response.
5. **Money path.** Always Buyer → Stripe → Seller. The platform's bank account never sits in the middle of a third-party transaction.

What is implemented and what is design: `tenant_stripe_accounts` (`stripe_account_id`, `charges_enabled`, `payouts_enabled`, `onboarding_complete`) is live in the schema, and `account.updated` events sync those flags through `syncTenantStripeAccountByStripeId` (`src/lib/stripe-connect.ts`) — the account-lifecycle plumbing is real. `payment_transactions` carries `connected_account_id` and `application_fee_amount` columns — the ledger is shaped for destination charges. But at verification time `tenant_stripe_accounts` had zero rows, no `payment_transactions` row carried a `connected_account_id`, and the checkout code creates plain platform charges (no `transfer_data.destination`). Seller payouts live in `seller_wallets` / `seller_wallet_transactions` / `seller_payouts` / `seller_statements` as tables; rows were not observed. Treat the charge-splitting and payout-execution steps as the decided design being built, not as observed behavior — the database rows it will land in are live.

## Manual payments and the accounting entries

`POST /rest/v1/rpc/take_payment` posts a payment against invoices in the accounting records — distinct from the storefront flow. The signature returns uuid:

| Argument | Type | Required | Notes |
|---|---|---|---|
| `p_tenant_id` | uuid | yes | |
| `p_payment_date` | date | yes | |
| `p_customer_id` | text | yes | |
| `p_amount` | numeric | yes | |
| `p_method` | text | yes | Payment method code |
| `p_deposit_account_id` | uuid | yes | Where the money lands |
| `p_invoice_ids` | text[] | no | Invoices to apply against |
| `p_currency` | text | no | Default `USD` |
| `p_reference` | text | no | |
| `p_notes` | text | no | |
| `p_ar_account_id` | uuid | no | Accounts-receivable account override |
| `p_stripe_txn_id` | text | no | Stripe transaction reference |

Separately, `POST /api/admin/finance/actions` with `{"action": "take_payment"}` records a manual payment into `commerce_payments` (payload: `customer_id`, `amount`, `reference`, optional `payment_method_id`): `payment_method_id` is NOT NULL, so the route falls back to the tenant's active `manual_cash` method, then any active method, then errors with "No payment method available — configure one in /admin/financial-settings". The row lands `status: 'succeeded'`, currency USD, with an audit row.

The counter/point-of-sale card flow (`src/lib/card-payments.ts`) pre-creates pending charges and finalizes them through `finalizePendingCharge` — the webhook's `card_payment` branch is the backstop for browser-closed or route-failed finalizations, and its claim logic makes the race safe. `stripe_pending_charges` was not visible on the live REST surface at verification — the pending-charge state lives in the application; do not query it through PostgREST.

## Rules

1. The database payment row is written only after Stripe confirms — never optimistically. The mirror's best-effort design exists precisely because the ledger row is the record and the dashboard row is a copy.
2. `processor_transaction_id` is mandatory on `succeeded` payments; it is the reconciliation key for both ledgers.
3. Refunds go through `commerce_refunds` (see Returns Endpoints (§1.1.7)), never by editing the payment row. Dashboard-initiated refunds arrive via `charge.refunded` as negative ledger rows — reconciling those against `commerce_refunds` is operational work.
4. The payment amount must equal the sum of the order's line totals — the checkout route computes both from the same server-verified prices; multi-variant products price from the selected SKU, never a product-level minimum.
5. Webhook handlers are idempotent by construction (upsert keys, promote-before-insert, deduplicated ticket filing). Write new handlers the same way.

Related: Orders Endpoints (§1.1.5), Fulfillment Endpoints (§1.1.6), Returns Endpoints (§1.1.7), Pricing Endpoints (§1.1.9), Webhook Event Schemas (§1.1.15), Error Codes (§1.1.17), Idempotency Keys (§1.1.20).
