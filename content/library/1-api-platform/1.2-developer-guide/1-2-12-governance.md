---
number: "1.2.12"
title: "Governance"
slug: "governance"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-12-governance.md"
---

# Governance

The Platform's policies keep sellers honest, buyers protected, and the marketplace legally sound — enforced by software, not by hope. As an integrator, you do not write policy; you build against it. This guide teaches where the policy lives, how to check it at runtime, and what happens when it is violated.

One methodology rule governs all of it: **reference, don't copy.** When your integration needs the return window, it reads it from the policy source — it does not hardcode "30 days" because someone remembered it in a meeting. Hardcoded policy is policy that cannot change without a deploy, and policy must be able to change without deploys. A developer's own obligations — fair use of the API, data use, rate-limit compliance — are stated in the Developer Agreement (§2.7.1) and the Developer API Terms (§2.7.2).

## The document hierarchy

Policy flows from the general to the specific: the Terms of Use (§2.1.1) binds everyone; the Selling Terms of Service (§2.3.1) binds sellers; program rules state the operational detail. Precedence is explicit — on conflict, the more specific document controls.

Reference policy the way the documents reference each other: by title and section number, never by paraphrase. Paraphrase drifts; citations do not.

## The enforcement chain

Every obligation traces an unbroken path: a clause in the governing document → a clause in the audience document → a program rule → a policy registry entry → an enforcement mechanism (a table, a row-level security policy, an edge function, a scheduled job).

Two rules follow. No obligation without an enforcement mechanism: if nothing in the system enforces a rule, the rule does not go in the documents, and your integration should not enforce it either. And no enforcement action without a written rule: if the system suspends a seller, a document says why.

When you build seller tooling, build the chain visibly: the interface shows the rule violated, the document behind it, and the enforcement action taken. A suspended seller who can see the rule, the evidence, and the appeal path is a manageable situation; a suspended seller who sees only "account restricted" is a chargeback and a public complaint.

## Checking standing at runtime

The integrations that matter most are the gates: before a seller lists, before a payout releases, before a dispute auto-resolves — check standing.

Seller standing derives from the measurable service levels in the Service Level Requirements (§2.3.2) (response times, fulfillment times, return handling) and the enforcement state under the Seller Enforcement Policy (§2.3.3) (warnings, restrictions, suspensions). Your integration queries standing; it does not compute it. The computation belongs to the Platform, applied identically to every seller (see the warning in Analytics (§1.2.11) about two integrations computing the same metric differently).

Cache standing briefly, not permanently: a seller who remediates should see the recovery promptly.

## Enforcement steps

The Seller Enforcement Policy (§2.3.3) defines a graduated response: notice, warning, restriction, suspension, removal. Each step has triggers (what behavior puts a seller here), actions (what the Platform does), and exits (what the seller does to come back). Your integration's job at each step is specific:

- **Notice and warning:** surface the issue to the seller, with the evidence and the deadline.
- **Restriction:** enforce the limitation — no new listings, payouts held — in every flow the seller touches.
- **Suspension:** block the seller's operations cleanly. In-flight orders still fulfill, because punishing the seller by stranding buyers is backwards.
- **Removal:** terminal and rare, and it is the Platform's decision, not an integration's.

The money-side enforcement already exists in code: the Stripe capability freeze (`transfers: {requested: False}`) is the technical form of a payout restriction, and transfer reversals are the technical form of a clawback (see Payments (§1.2.9)). When the policy says "hold payouts," that is the mechanism.

## The AI disclosure records

The AI disclosure rules are not just policy text — they have tables. `seller_ai_disclosures` records a per-seller, per-feature acknowledgement: a seller-operated AI feature stays off until the acknowledgement row exists. `ai_incidents` records agent-caused incidents.

If your integration operates seller AI agents (support bots, listing generators, pricing advisors), it checks the disclosure row before enabling the feature and writes the incident row when the agent causes harm. The full contract is AI Agents and MCP (§1.2.20); the governance point is that disclosure is enforced in the data model, not in a terms checkbox nobody reads.

## Disputes and appeals

Buyer-seller disputes run under the Dispute Resolution Policy (§2.1.36): the chat-first interface gate, the 72-hour seller response window, escalation to the Platform, and the transfer-reversal remedy (see Payments (§1.2.9)).

Enforcement appeals run under the Seller Enforcement Policy (§2.3.3). Three points in the appeal rules — the appeal window, whether a denied enforcement appeal can enter dispute resolution, and the invoice-evidence requirements — are set in the policy configuration. Your integration must not hardcode any of the three: read them from the configuration, so a change to the rules takes effect as a configuration change, not a code change. The appeal flow is then: file within the window, with the required evidence, through the defined channel; the Platform decides; the decision is recorded and enforced.

## What to build

- **Seller dashboards:** standing, open violations with evidence and deadlines, and the appeal path — all citing document and section.
- **Operational tooling:** enforcement actions as API calls with the rule reference attached, so every action is auditable back to its written authority.
- **Buyer flows:** the dispute path with its stages visible — a buyer who can see "seller has 72 hours to respond" waits patiently; a buyer who sees nothing files a chargeback.

Governance integrations earn trust by being legible: the rules are written, the enforcement is traceable, and the appeal is real.
