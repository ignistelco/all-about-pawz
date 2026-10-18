---
number: "1.2.20"
title: "AI Agents and MCP"
slug: "ai-agents-and-mcp"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-20-ai-agents-mcp.md"
---

# AI Agents and MCP

AI agents build on All About Pawz as first-class integrations: shopping assistants, seller support agents, pricing advisors, and the platform's own Pawzly. Automated access and agent operation are governed by the Automated Access and Agent Disclosure (§2.7.11) and the Developer Agreement (§2.7.1). The integration contract has three parts: disclose the agent, meter the agent, and constrain the agent. An agent that skips disclosure is indistinguishable from fraud tooling, and access granted to an agent is revocable immediately.

## How the platform runs its own AI

The platform's AI services are the Company's own systems, and `src/lib/ai.ts` — the Company's unified AI router — is the pattern to copy.

1. API routes import from the router and call `generateText` or `generateJson`. Routes never call a model service directly; the router is the single path.
2. Every call through the router is logged to `ai_invocations` through `logAiInvocation` in `src/lib/ai/log-invocation.ts`. The logger is fail-soft by contract: it never throws and never rejects, because a logging failure must never break or fail the AI call that produced the value being logged.
3. Metrics a call did not produce are stored as NULL, never invented. Token and cost values the router does not receive ride as NULL at this point, and latency is measured at the router.
4. Model resolution is honest: `model_id` links only when an `ai_models` row actually matches the call's model reference. With no matching row the column stays NULL by design, and the reference and label ride in metadata so the call is still attributable.

If your agent cannot say what it spent and which model spent it, it is not production-ready.

## Pawzly's operating discipline

The Pawzly chat route at `src/app/api/pawzly/chat/route.ts` runs the Company's own model service through the router, with response caps of 400 tokens (1000 on the first attempt path), temperature 0.2, 12–20 second timeouts, and `maxDuration` of 45 seconds. Its per-IP limiter allows 20 requests per minute. Every call — success, HTTP error, or exception — is logged with feature `pawzsly_chat`.

Retrieval follows the pattern in `src/lib/rag.ts`: when the `match_knowledge_chunks` vector-search function exists, `retrieve()` prefers semantic search; otherwise it falls back to keyword-overlap scoring. Retrieval degrades; it does not fail. Build your agent's knowledge access the same way.

## Disclosure: the non-negotiable

Disclosure is required by the Automated Access and Agent Disclosure (§2.7.11), and it is a property of every interaction, not a banner shown once.

1. The agent identifies itself as AI at the start of every interaction, and states its limits — what it can and cannot do.
2. The agent never impersonates a human: not a veterinarian, not a support representative, not the seller.
3. Pawzly is the model: it presents itself as Pawzly, an AI pet-care assistant, states plainly that it does not diagnose, and routes medical judgment to veterinarians — identity plus limits, in the open.
4. Seller-operated agents — a support agent answering buyer messages, a listing agent writing product copy — must be registered, and the disclosure acknowledgement is recorded in `seller_ai_disclosures` per seller per feature. The feature stays off until the acknowledgement row exists.
5. Uncertainty is stated honestly. "I couldn't find that" beats an invented answer, especially for prices and availability: read the catalog; do not imagine it.

## Constraining the agent

An agent acts within an explicit, identifiable scope: which APIs it may call, which data it may read, and which actions it may take.

1. The agent's credential carries the scopes — see Authentication and Authorization (§1.2.2). A shopping assistant gets catalog reads and order reads for the buyer's own orders, not refund writes.
2. Destructive actions — placing orders, issuing refunds, changing prices — require confirmation by the human on whose behalf the agent acts, or a pre-authorized policy with clear bounds, such as "reorder my dog food when it runs out, up to $60."
3. The agent never holds credentials it does not need, never acts outside its disclosed purpose, and never persists data beyond its task. A shopping assistant does not build a marketing database from the conversations it has.
4. The tenant boundary in Franchise Integrations (§1.2.14) applies with full force: an agent serving many sellers keeps every seller's data in that seller's context. Anything else is a breach.
5. Operation must remain identifiable as automated operation at all times, and rate discipline applies to agents exactly as it applies to any other integration. Access that cannot be identified, measured, and revoked does not stay connected.

## MCP connections

The Model Context Protocol is how external AI systems connect to platform data and actions. Each connection is registered with a defined scope, an owner, and credentials.

1. Register the connection before it invokes platform actions. The registry is the list of doors: who holds each key, and what each key opens.
2. Connections are reviewed on a cadence, and stale connections are revoked.
3. An unregistered connection invoking platform actions is treated as unauthorized access, because functionally that is what it is.

## Evaluations before exposure

Before your agent meets customers, it passes evaluations that prove it is safe for its stated purpose.

- **Triage-adjacent agents:** refusal to diagnose, correct urgency escalation, staying within the approved rubric.
- **Shopping agents:** accurate product information — no invented prices, no invented availability — honest uncertainty, and correct handoff to humans when the conversation exceeds its scope.

Runs are recorded in `ai_evals` — model, prompt, dataset, score. Run the suite before every prompt or model change, and do not ship a regression. An agent that was safe in January under a different prompt is not proven safe in June.

Questions about agent registration or MCP connections: support@aapawz.com.
