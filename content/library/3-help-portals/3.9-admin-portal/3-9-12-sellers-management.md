---
number: "3.9.12"
title: "Sellers Management"
slug: "sellers-management"
audience: "admin"
template: "B"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "3-help-portals/3.9-admin-portal/3-9-12-sellers-management.md"
---

# Sellers Management

This page covers the sellers surface at `/admin/sellers`: the seller list and detail view, the status transitions — approve, suspend, reject — seller type assignment, and brand authorizations. Every status change affects a seller's ability to earn and creates a record the seller may appeal, so this page states what each action does before it states how to perform it. This page summarizes the Selling Terms of Service (§2.3.1) and the Seller Onboarding Policy (§2.3.7), which govern.

## Before you begin

- Required permission: the sellers module grant, at write level for status changes and type changes.
- Never act from a list row alone. Open the seller detail view, which shows verification documents, brand authorizations, listings, orders, wallet position, violations, and appeals, and act on the whole picture.

## The sellers list and detail view

The list shows each seller's identity, status, seller type, verification state, and performance indicators, with filtering and pagination. A feed view shows the seller's operational timeline, and a violations view shows the seller's enforcement history.

1. Open `/admin/sellers` and filter or search to the seller.
2. Open the seller to reach the detail view.
3. Read the verification, listings, wallet, violations, and appeals sections before deciding anything.

## Status transitions

Status changes are recorded through the sellers surface with the seller and the action. The complete set of actions is:

- **Approve** — status becomes approved. This is the onboarding gate: the seller is cleared to list.
- **Suspend** — status becomes suspended. Listings are suppressed, payouts are held under the enforcement hold rules, and no new orders are taken.
- **Reject** — status becomes rejected. This is the refusal of the application.

There is no probationary, warning, or pending-review status. Intermediate measures are taken through the enforcement steps — listing suppression and payout hold — not through seller status. If the action you want is not one of these three, you are reaching for the wrong tool; see Policy Enforcement (§3.9.6).

Every transition records an audit entry with the state before and the state after, the acting administrator, and the network address. If that audit entry is not written, treat the transition as unverified and check the record before relying on it.

### Approve

Before approving, complete the verification checks in the next section. Approving a seller who has not completed verification is not a favor to the seller; it creates liability for the Company and for the seller.

### Suspend

Suspend only for cause — a violation record or an investigation finding. A suspension with no linked violation record is an action without a stated justification and is unlikely to withstand the seller's appeal.

> [!WARNING]
> Suspending a seller suppresses the seller's listings, holds the seller's payouts, and stops new orders. It acts directly on the seller's livelihood. Confirm the seller's identity, the active tenant, and the violation record or investigation finding that justifies the suspension before you record it, and state the reason on the record.

### Reject

Rejection is final for that application. The seller may reapply only after curing the stated reason, so state the reason on the record. A rejection recorded without a reason generates a support contact and, in time, a dispute.

> [!WARNING]
> Rejecting an application ends it. Record the specific reason for the rejection before you record the decision, so the seller knows what must be cured before any reapplication.

## The verification checks before approval

Complete all of the following before you approve a seller:

1. **Business verification** — the entity exists and its identity matches, under the Business Verification Policy (§2.3.8), which governs.
2. **Identity verification under the INFORM Act** — identity verification for all sellers, bank and payment account verification, and annual re-verification for high-volume sellers, under the INFORM Act Compliance Policy (§2.3.11), which governs.
3. **Tax identity** — the seller's tax identity information is collected and on file, under the Tax Identity and 1099 Reporting Policy (§2.3.10), which governs. The payment processor issues the annual information return; the Platform must still hold the identity.
4. **Acceptance of the Selling Terms of Service (§2.3.1)** — including the limited payment collection agency terms. A seller who has not accepted the current Selling Terms is not onboarded, whatever the status field shows.

## Seller type assignment

Seller type is set through the same surface. The value is recorded in a standardized form. Type drives downstream behavior: the applicable fee schedule, program eligibility, and reporting segments. Set it deliberately at onboarding. Changing it later re-prices the seller's economics, so a type change is a commercial decision, not a clerical correction — record the reason for the change.

## Brand authorizations

Authorization records sit alongside the seller record and show, for each gated brand, the authorization type, the evidence, the status, the validity period, and who reviewed it and when. A seller may list a gated brand on either of two bases: a purchase order within the period the Brand Gating Policy (Sellers) (§2.3.48) states, or a current manufacturer authorization. Review is completed within the period that policy states. There is no grace period on expiry: listings are suppressed when an authorization lapses.

The standing rule: **brand gating applies to seller listings only. It never applies to products the Company itself sells.** A brand owner's complaint about a Company listing is not a gating matter, and Company listings must not be suppressed through the seller enforcement tools.

## Troubleshooting

- **A seller says they are approved but cannot list.** Check three separate gates: the status is in fact approved in the record; there is no brand gating issue on the specific brand; and the seller's connected-account onboarding is complete, per Payouts Oversight (§3.9.11). The seller must pass all three.
- **A suspended seller is still receiving orders.** The status was recorded, but listing suppression is a separate action. Verify the listings were actually suppressed.
- **Two seller records appear to be one business.** This is governed by the Multiple Accounts Policy (§2.3.9), which governs when multiple accounts are permitted and when they amount to evasion. Link the related records in the notes; do not merge them, because merging destroys the separate audit histories.

## Related pages

- Policy Enforcement (§3.9.6)
- Appeals Queue (§3.9.7)
- Violations and Investigations (§3.9.8)
- Payouts Oversight (§3.9.11)
- Catalog Moderation (§3.9.5)

> [!CONTACT]
> Seller account questions: support@aapawz.com.
