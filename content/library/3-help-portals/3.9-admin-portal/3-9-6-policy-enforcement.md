---
number: "3.9.6"
title: "Policy Enforcement"
slug: "policy-enforcement"
audience: "admin"
template: "B"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "3-help-portals/3.9-admin-portal/3-9-6-policy-enforcement.md"
---

# Policy Enforcement

This page covers the Trust and Safety hub at `/admin/trust-safety` and the admin policies surface at `/admin/policies`: how enforcement cases are organized, how an enforcement action moves from detection to resolution, and what the hub does not do. This page summarizes the Enforcement and Appeals Policy (§2.1.37) and the Selling Terms of Service (§2.3.1), which govern. Help content states how the console works; it does not create, extend, or soften any enforcement power.

## Before you begin

- Required permission: the trust and safety module grant. If you cannot reach the enforcement queues, check your grant first; see Roles and Permissions (§3.9.4).
- Before taking any action described here, identify the governing document and the provision you are applying. An action that cannot be tied to a governing provision must not be taken.

## The hub

The hub is an overview, not a work queue. It shows four counts, each linking to its queue:

- **Open Violations** — violation records awaiting review.
- **Pending Appeals** — appeals filed by sellers.
- **Active Investigations** — investigations open or in progress.
- **Resolved (30d)** — violations resolved in the last 30 days.

Below the counts is a recent-activity list showing each record's identifier, kind, label, status, and time. The counts are drawn from the current records when the page loads. If the counts fail to load, the cards display zeros. Zeros caused by a failed load are not evidence that no cases exist; verify the load before reporting that there are no open violations.

## The three case records

Enforcement work is held in three record types, each scoped to the active tenant:

- **Violation records** — reports of a policy violation by a seller, carrying severity and type. Work them in the violations queue; see Violations and Investigations (§3.9.8).
- **Appeal records** — a seller's challenge to an enforcement action. Decide them in the appeals queue; see Appeals Queue (§3.9.7).
- **Investigation records** — longer-running inquiries, carrying status and priority. See Violations and Investigations (§3.9.8).

## The policies surface

`/admin/policies` is the admin-side view of the policy documents in this library, provided for the people who enforce them. The policy documents state the rules. If the admin surface and a policy document state a rule differently, the document governs what the rule is, and the difference is a defect to report — not a choice to make at the desk. Never enforce the surface's version over the document's version.

## How an enforcement action proceeds

1. **Detection.** A violation record is created: from a report by a buyer, a brand owner, or another reporter; from an automated policy evaluation; or entered manually by an administrator. The record states what was found, against whom, and under which rule.
2. **Review.** Open the violations queue, filter by severity, type, and status, and review the record. The response depends on severity and type. Enforcement proceeds by graduated steps — notice, warning, listing suppression or restriction, payout hold, suspension, then termination — under the Selling Terms of Service (§2.3.1) and the Enforcement and Appeals Policy (§2.1.37), which govern. Serious violations, including counterfeiting, fraud, and product-safety violations, are not required to begin at the first step.
3. **Action.** Change the record's status through the violations queue. Carry out the enforcement action itself — listing suppression, payout hold, or suspension — against the seller record and the related surfaces; see Sellers Management (§3.9.12).

> [!WARNING]
> An enforcement action acts on the seller's listings, funds, or ability to sell. Before you record it, confirm the active tenant, the seller's identity, the governing provision, and the step you are taking. A suspension or payout hold recorded against the wrong seller, or without a governing provision, is not cured by correcting it afterward — the seller's loss in the interval is real, and the record of the error remains.

4. **Appeal.** The seller may appeal through the appeals queue. The appeal is decided on its own record. Do not edit the violation record to reflect the appeal outcome; the appeal record carries the decision.
5. **Resolution.** When the case is complete, move the violation record to resolved. Resolved counts in the trailing 30 days are the measure of case throughput shown on the hub.

## What the hub does not do

- **It does not enforce automatically.** No process reads violation records and suspends sellers on its own. Every status change is a decision by an administrator through the queue. Do not tell a seller that an action was automatic.
- **It does not notify the seller by itself.** A change of status does not send the seller a message unless a notification is in fact sent for that change. After an enforcement action, confirm the notification was sent; a seller who reports being suspended without notice may be describing a completed enforcement action whose notification never went out. See Support and Notifications (§3.9.18).

## Related pages

- Appeals Queue (§3.9.7)
- Violations and Investigations (§3.9.8)
- Sellers Management (§3.9.12)
- Audit Logs (§3.9.15)

> [!CONTACT]
> Enforcement questions: support@aapawz.com.
> Legal process, including subpoenas and matters referred to counsel: legal@aapawz.com.
