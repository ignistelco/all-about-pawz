---
number: "1.2.9"
title: "Payments"
slug: "payments"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-9-payments.md"
---

# Payments

Payments on the Platform run on Stripe. This guide teaches two things, and keeps them distinct: how money moves in the deployed shop checkout today, and the Connect Express destination-charge model that marketplace sales use. Build to the model that governs your sale, and do not present one as the other.

## How money moves today: the deployed path

The shop checkout is `POST /api/checkout` (`src/app/api/checkout/route.ts`). It takes `{ productId, quantity }`, looks the product up server-side (the price is never trusted from the client), requires `product.stripePriceId` — no Stripe price, no sale, answered `400` — creates the order in `PAYMENT_PENDING` / `UNPAID` with frozen line items, then creates a Stripe Checkout Session: `mode: "payment"`, `line_items: [{ price: product.stripePriceId, quantity }]`, success and cancel URLs back to `/shop`, and `metadata: { orderId, productId, type: "product" }`. The browser redirects to the session URL.

Note what this is: a merchant-model charge. The buyer pays the Platform's Stripe account. There is no `application_fee_amount` and no `transfer_data.destination` in this path — destination charges are the marketplace model described below, not the deployed shop path. If `STRIPE_SECRET_KEY` is not set, the route fails with `503` outright rather than pretending.

## The webhook is the money router

Everything after the charge lands in `src/app/api/stripe/webhook/route.ts`, keyed on `session.metadata.type` — one route, many flows: `gift_card` (issues the card, idempotently per session id), `shipping_club` (activates the membership row), `bath_club_signup` (activates the pending membership, posts perks points, sends the member welcome and the salon signup alert), `booking_payment` and `booking_deposit` (the idempotent applier flips the booking to CONFIRMED, sets paid and balance, sends the confirmation), and the shop order flow.

The shop branch — `handleCheckoutCompleted` — is the pipeline your integration must understand:

1. Stamp the order paid, with `stripe_payment_intent_id`.
2. Decrement inventory from the session metadata's `cart_items`.
3. Fan out to `createSupplierOrders`.
4. Log the `payment_confirmed` fulfillment event.
5. Post perks points (idempotent on source and source_id).
6. Enroll the customer in the CRM.
7. Send the branded order receipt.
8. Post to the accounting general ledger via `postStripePaymentToGl` (revenue and cash for shop orders; deposit liability for bookings).

Each step is independently wrapped so a failure in one does not block the others — a failed receipt email never blocks the supplier split. The handler is idempotent on `processor_transaction_id` (the payment intent id): the same `checkout.session.completed` arriving twice does not double-post the ledger.

The other events: `payment_intent.succeeded` is the POS and manual-payment twin (same ledger, CRM, and receipt shape); `charge.refunded` writes `commerce_refunds`; `invoice.paid` handles subscription renewals. Signature verification is `stripe.webhooks.constructEvent(rawBody, sig, webhookSecret)` — no signature, no processing.

## Counter card payments: the pending-charge pattern

`src/lib/card-payments.ts` is the best-designed money code in the repository and worth studying. A card payment at the register (or the header Process Payment modal) completes four ways — keyed (staff types the card via Stripe Elements), link (the customer pays on a Stripe Checkout page), on_file (charge the customer's saved Stripe payment method), and manual (recorded only, the pre-existing `take_payment` path).

Paths 1–3 all start by writing a `stripe_pending_charges` row snapshotting everything needed to finish the business write; when Stripe confirms, `finalizePendingCharge()` completes through the same code as a counter-paid sale (`completePosSale` for POS, the same `commerce_payments` insert `take_payment` makes). No parallel money logic. Finalization claims the row atomically, so the client confirm call and the Stripe webhook can race safely.

Cards on file live on the Stripe customer — resolved through the chain CRM customer → shop twin → `customers."stripeCustomerId"` (`resolveStripeCustomer`); no local table stores Stripe payment-method ids, and new cards land on the Stripe customer via `setup_future_usage`. If Stripe is not configured, the module fails with `503`, code `stripe_not_configured`, and a message that says exactly what still works: "Cash, check, gift card, or a manual card record still work."

## Per-tenant Connect accounts

`src/lib/stripe-connect.ts` manages `tenant_stripe_accounts` — one row per tenant recording that business's Stripe Connect (Express) account: `stripe_account_id`, `charges_enabled`, `payouts_enabled`, and `onboarding_complete` (which tracks Stripe's `details_submitted`). The master tenant and every franchise tenant links its own bank through Stripe Connect onboarding; bank details are collected and held by Stripe, never typed into or stored in the application. The `account.updated` webhook keeps the cached flags in sync via `syncTenantStripeAccountByStripeId`.

This is the Connect footprint that exists today: tenant-level Express accounts for payouts.

## Marketplace sales: Connect Express destination charges

Marketplace sales — a buyer paying a seller through the Platform — use destination charges. Sellers hold Express accounts; Stripe handles seller onboarding, identity verification (KYC), and 1099-K generation; the Platform keeps control of branding, fees, and payout timing. At checkout the backend creates a PaymentIntent with the platform fee declared up front and the seller's Express account as the transfer destination:

```python
intent = stripe.PaymentIntent.create(
    amount=10000,                  # $100.00 charged to the buyer
    currency="usd",
    application_fee_amount=1000,   # platform fee, skimmed automatically
    transfer_data={"destination": "acct_123SellerExpressID"},  # $90.00 to the seller
)
```

One API call: the charge settles to the platform balance, Stripe routes the seller's share to the Express balance, and keeps the application fee. Money moves Buyer → Stripe → Seller; the Platform's bank account never sits in the middle. Payouts settle on a 7–14 day rolling delay configured on each Express account's payout schedule — the dispute window made mechanical, so clawbacks pull from a balance that still holds the funds.

Clawbacks are transfer reversals (`stripe.Transfer.create_reversal`, with `refund_application_fee=True` when the Platform makes the buyer whole); persist the transfer ID alongside every PaymentIntent, because without it you cannot reverse. Fraud velocity or ignored disputes trigger capability freezes (`transfers: {requested: False}`) — withdrawals stop, the balance stays available for reversals and refunds, and re-enable runs through the defined remediation path, not a phone call.

## The legal basis: the limited payment collection agent

The money model rests on the Selling Terms of Service (§2.3.1), which provides:

1. **Limited agent appointment** — each seller appoints the Platform as its limited payment collection agent solely to accept buyer payments on the seller's behalf.
2. **Satisfaction of buyer obligation** — payment to the Platform is payment to the seller, extinguishing the buyer's obligation, and the seller looks solely to the Platform for settlement, less fees, reserves, and chargebacks.
3. **Platform remedy and clawbacks** — the Platform may delay or withhold payouts, execute transfer reversals from the Stripe balance or linked bank account, enforce rolling reserves or minimum balances, and freeze transfer capability.
4. **Indemnification** — the seller holds the Platform harmless for losses, negative balances, and bank fees from seller-originated disputes, chargebacks, or fraud.

Combined with the Buyer → Stripe → Seller flow discipline, this is the money-transmitter safe harbor. The Platform acts as the seller's limited payment collection agent; it does not custody third-party funds.

## What to persist

Every payment writes a complete trail: the PaymentIntent or session ID, the transfer ID, the application fee amount, the destination account, the payout schedule in effect, and every reversal with its reason. "Show me the flow of funds" must have a one-query answer. Build the ledger first, the checkout second.

## Card data

Card data never touches your integration or the Platform's database. Stripe handles input, tokenization, and storage; the Platform sees PaymentIntent IDs, transfer IDs, and fee amounts — never card numbers, never security codes. An integration found handling raw card data loses its payment scopes immediately, under the Developer API Terms (§2.7.2).
