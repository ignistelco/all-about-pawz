---
number: "3.9.11"
title: "Payouts Oversight"
slug: "payouts-oversight"
audience: "admin"
template: "B"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "3-help-portals/3.9-admin-portal/3-9-11-payouts-oversight.md"
---

# Payouts Oversight

This page covers oversight of seller payouts: the surfaces that show money in, money moving, and each seller's connected account and wallet position; the holds and reserves to watch; the reversal and account-freeze actions; and the reconciliation routine. This page summarizes the Selling Terms of Service (§2.3.1), the Payment Holds and Reserves Policy (§2.3.18), and the Final Settlement and Payout Policy (§2.3.17), which govern.

## How seller money moves

Seller payments are processed through connected accounts with the Company's payment processor, on destination charges. The buyer pays the Platform; the Company's fee is taken at the time of charge; the seller's share is routed to the seller's connected account. The Company's own bank account is not an intermediary for a third-party sale. Payouts from the seller's connected balance to the seller's bank are made on the rolling payout delay stated in the Final Settlement and Payout Policy (§2.3.17), which governs. Amounts recovered from a seller are taken by reversal of the original transfer. The processor performs the seller's identity verification and issues the seller's annual tax information return.

Under the Selling Terms of Service (§2.3.1), the Company collects payment as the seller's limited agent for collection only: the buyer's payment to the Company satisfies the buyer's payment obligation to the seller, and the Company's remedies — including recovery of amounts owed — are as that document states. Your oversight work is operational: you verify that the mechanics follow the documents. You do not vary them.

## Before you begin

- Required permission: the payments module grant — read level for oversight, write level for a reversal or an account freeze.
- Before any reversal or freeze, identify the decision or governing provision that authorizes it, and have the original transfer reference available. A reversal can only be made against the transfer it reverses.

## The oversight surfaces

- **Payments** (`/admin/payments`) — the money-in view: charges, their processor references, fee amounts, and destinations.
- **Deposits** (`/admin/deposits`) — the money-moving view: funds settling, in batches, with timing.
- **Connected accounts** (`/admin/stripe-connections`) — which sellers have completed connected-account onboarding, their account status, and the state of their account capabilities. A seller who has not completed onboarding cannot receive transfers.
- **Wallet records** — the Platform-side record per seller of balances, holds, and reserves: what the Platform shows as owed and what it shows as held back.

There is no single payout schedule view in the admin portal. Payout timing is set on the seller's connected account, not in the Platform's records, so verify a seller's payout delay with the processor. Until a dedicated payout record exists, reconcile across the wallet records, the processor's records, and the payments and deposits surfaces, following the routine below.

## Holds and reserves to watch

Under the New Seller Payment Hold (§2.3.16) and the Payment Holds and Reserves Policy (§2.3.18), which govern:

- **New sellers** are subject to an extended hold and a rolling reserve during the introductory period those documents state.
- **Standard holds** run until delivery is confirmed, and then for the further period those documents state, so that returns and disputes can be resolved against the funds.
- **Enforcement holds** are imposed as an enforcement step and are distinct from standard holds. Record them as enforcement holds, with the case they belong to.
- **Rolling reserves** hold back a portion of a seller's funds against future chargebacks and refunds.

Held and reserved amounts must be distinguishable from the available balance in the wallet record. If you cannot tell, from the record alone, how much of a seller's balance is available, held, and reserved, escalate it: a seller asking where their money is deserves an answer in those three figures.

## Reversals and freezes

**Transfer reversal.** Where the Company decides a dispute against a seller, the amount is recovered from the seller's connected balance by reversing the original transfer, in whole or in part. Reverse the amount the decision states — no more.

> [!WARNING]
> A transfer reversal takes money out of the seller's balance and cannot be undone from this surface. Confirm the decision, the amount, and the original transfer reference before you record it. A reversal with no matching decision is an unauthorized movement of the seller's money.

**Capability freeze.** Disabling transfers on a seller's connected account stops payouts to the seller's external bank account without removing the balance. Funds already in the account remain available for reversals and refunds, which is the correct position during an investigation.

> [!WARNING]
> A capability freeze stops a seller receiving their money. It is an enforcement action, not an administrative convenience: record the reason, the governing provision that authorizes it, and what the seller must do for transfers to be re-enabled, before or at the moment you apply it.

## Reconciliation routine

Perform this reconciliation weekly at minimum, and daily in periods of high volume:

1. For each seller with movement, compare the wallet balance change with the connected-account balance change. Investigate any difference.
2. Confirm every reversal with the processor has a matching decision on the Platform. A reversal without a decision is an unauthorized movement.
3. Confirm every payout with the processor has a matching wallet debit. A payout without a record is a gap in the books.
4. Review holds by age. A hold older than the period the governing document allows is overdue for release. Stale holds are the most common cause of "where is my money" reports, and they are the Platform's error.

## Troubleshooting

- **A seller reports a payout never arrived.** Check in order: (1) the connected account is in good standing — onboarding complete, no freeze; (2) whether the amount is held or reserved in the wallet records; (3) whether the processor actually sent the payout; (4) whether the seller's bank details on file are still valid. Most cases resolve at step (2): the money is held, and the seller was not told clearly.
- **A payout went to the wrong bank account.** The seller's bank details were changed. Verify the change was legitimate before sending anything further: a change of bank details is a known account-takeover method, so treat the report as a security incident until it is shown to be genuine.
- **A seller's wallet balance is negative.** Recoveries exceeded the balance available. Recovery is governed by the Selling Terms of Service (§2.3.1), and operationally the amount is set off against future payouts. Track every negative balance actively; one that is not being worked is a loss in waiting.

## Related pages

- Orders Management (§3.9.9)
- Refunds and Returns (§3.9.10)
- Fees and Financial Settings (§3.9.13)

> [!CONTACT]
> Payout and reversal problems: support@aapawz.com.
> Suspected account takeover or fraud: legal@aapawz.com.
