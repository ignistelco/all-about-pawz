---
number: "3.9.13"
title: "Fees and Financial Settings"
slug: "fees-and-financial-settings"
audience: "admin"
template: "B"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "3-help-portals/3.9-admin-portal/3-9-13-fees-financial-settings.md"
---

# Fees and Financial Settings

This page covers the fee schedule surface at `/admin/fees` and the financial settings surface at `/admin/financial-settings`: what the schedule contains, how a fee change is made, and what the financial settings control. This page summarizes the Seller Fee Schedule (§2.3.14) and the Selling Terms of Service (§2.3.1), which govern. A fee exists only if it is stated in the Seller Fee Schedule (§2.3.14). A fee that is not in the schedule is not chargeable, and an unset fee is charged at zero.

## Before you begin

- Required permission: the sellers module grant at write level for the fee schedule, and the administration grant for financial settings.
- A fee change is a commercial decision with contractual consequences. Before you begin, have the decision that authorizes the change, the affected seller types, and the effective date.

## The fee schedule

The schedule view shows the current fees and, because fees vary by seller type, the seller roster for context. The schedule has three families:

- **Referral fees by category** — the percentage the Company takes on each sale, varying by product category, as stated in the Referral Fee Schedule (§2.3.15).
- **Fulfillment fees** — fees for units fulfilled under Fulfillment by Pawz Shop — Program Terms (§2.3.47), where applicable.
- **Program fees** — subscription, placement, and service fees for programs the seller participates in.

Two rules follow from the exclusivity rule, and both bind at the desk:

1. **You cannot charge a fee that is not in the schedule.** If there is no entry for it, the chargeable amount is zero. "We have always charged for that" is not a fee. Enter it in the schedule, with notice to sellers as required below, or stop charging it.
2. **You cannot waive a fee that is in the schedule without a record.** A fee quietly not charged is revenue given away without authorization. A waiver — for a promotion, goodwill, or a partner arrangement — is recorded as a decision with its reason and its expiry.

## Changing a fee

1. Record the change in full: which fee, the old value, the new value, the effective date, and the seller types affected.
2. Check the notice requirement. The Selling Terms of Service (§2.3.1) governs notice and re-acceptance where a change affects fees. Sellers must be notified with the effective date before the change applies, in the manner that document requires.
3. Enter the change through the fees surface with its effective date. The change must be prospective: it applies to transactions on or after the effective date, never to earlier transactions.
4. Read the schedule back and confirm the change is recorded as intended.
5. Check a recent transaction's fee calculation against the new schedule.

> [!WARNING]
> Changing a fee changes what the Company takes from every affected seller's sales from the effective date. A fee change entered without the seller notice the Selling Terms of Service (§2.3.1) requires is still recorded by the console, but it breaches those terms, and a fee applied retroactively to completed transactions breaches them further. The console does not send the seller notice and does not check the effective date against the notice period — both are your responsibility before you save the change.

## Financial settings

`/admin/financial-settings` holds the money rules that put the payment policies into effect: payout delay, hold periods, reserve percentages, and tax configuration, implementing the Payment Holds and Reserves Policy (§2.3.18) and the Final Settlement and Payout Policy (§2.3.17), which govern.

Treat each setting as the implementation of a policy, not as a preference. The payout delay exists because the dispute and return period must run before funds are beyond recovery; shortening it for a seller removes that protection before the seller has earned it. A reserve percentage is not a suggestion. Before changing any financial setting, identify the provision that authorizes the new value. If you cannot identify one, do not make the change.

> [!WARNING]
> A financial settings change takes effect across the Platform as soon as it is read. Lowering a reserve or shortening a hold releases the Company's protection on every affected seller at once, and funds paid out under the changed setting cannot be recalled by restoring the setting afterward.

## Checking fees against the payment processor

The Company's fee is taken at the time of charge through the payment processor, so the schedule and the fee on each charge must agree. To check:

1. Take a sample of recent charges.
2. For each, compare the schedule rate multiplied by the transaction amount with the fee the processor recorded. A difference means either the schedule changed mid-period — check the effective dates — or the charge was calculated from an out-of-date schedule, which is a defect to report.
3. For refunded transactions, confirm whether the fee was refunded or retained, and that the treatment matches the dispute or refund decision on record. See Refunds and Returns (§3.9.10).

## Troubleshooting

- **Sellers are charged a fee nobody can find in the schedule.** Either the schedule view you are reading is out of date — refresh it and check effective dates — or a charge is being calculated outside the schedule. The second case is serious: find every place a fee is set and verify that each one reads the schedule.
- **A fee changed, but older transactions show the old fee.** That is correct. Fees apply prospectively. Do not restate completed transactions at the new rate; a person who "corrects" historical transactions to the new fee has rewritten the financial record. Establish who did it from the audit log and restore the original figures.
- **A seller's fee does not match their seller type.** Seller type assignment re-prices the seller; see Sellers Management (§3.9.12). Check when the type changed against the transactions in question, and whether the schedule has entries for that type. A seller type with no fee entries is charged zero in category fees — either an intentional onboarding arrangement or a missing schedule entry. Establish which before changing anything.

## Related pages

- Payouts Oversight (§3.9.11)
- Sellers Management (§3.9.12)

> [!CONTACT]
> Fee schedule and financial settings questions: support@aapawz.com.
