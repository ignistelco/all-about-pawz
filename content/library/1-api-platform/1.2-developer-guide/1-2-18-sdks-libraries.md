---
number: "1.2.18"
title: "SDKs and Libraries"
slug: "sdks-and-libraries"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-18-sdks-libraries.md"
---

# SDKs and Libraries

No official client packages are published for the Pawz Shop API. None are needed to start: the API is plain REST over HTTPS with JSON bodies, and `curl`, any HTTP client, and the authentication header are enough. This guide states the client contract — the five behaviors every client must implement, the design decisions the platform's own code demonstrates, and the limits of what a client may do — so code you write today follows the same contract the official clients for Python, TypeScript/JavaScript, and Ruby are built to when they are released. API access itself is issued by the Company and is not self-serve; see API Policies (§1.2.25).

## The client contract

Every client, official or hand-built, does the same five things:

1. **It authenticates.** It takes the credential once, attaches it to every request, and never logs it.
2. **It paginates.** Collection methods return iterators, not arrays, walking every page without you managing offsets, with a stable `order` so inserts mid-walk do not cause skips.
3. **It retries.** Transient failures — `5xx`, `429`, network errors — get exponential backoff with jitter, honoring `Retry-After`. Permanent failures — `4xx` other than `429` — surface immediately with the platform's error shape; see Core Concepts (§1.2.3).
4. **It is idempotent.** Write methods accept an idempotency key and generate a UUID when you do not provide one, mirroring the `commerce_idempotency` pattern the point-of-sale writer uses server-side. Retries never double-create.
5. **It is versioned.** The client pins an API version. Upgrading the client library never silently changes the API version underneath you.

## What the platform's own code teaches

The `repo` helper in `src/lib/repo.ts` is the closest thing to a client library in the codebase, and its design decisions are worth copying:

- **Typed resource mapping.** Resource names are decoupled from table names — `"products"` maps to `commerce_products` through the `CmsResource` map — so a table rename does not ripple through every call site.
- **Caching with explicit invalidation.** Reads are cached through `src/lib/cache.ts`. The cache is a performance feature with a correctness contract, not a hope.
- **Graceful degradation.** When keys are not configured, reads return empty results instead of throwing: the client fails in a way the interface can render, not in a way that crashes the page.

For anything transactional — the point-of-sale writer, the card payments module, the supplier splitter — the codebase skips the REST wrapper and uses `withPg` in `src/lib/crm/enterprise.ts`, direct Postgres with retries, because transactions and exact SQL semantics do not survive the PostgREST translation. Your client should offer both paths: the convenient REST surface for reads and simple writes, and a direct path for the operations that need exact transactional behavior.

## Patterns by language

- **Python:** synchronous-first with an async variant, built on `httpx`. Construct the client once — `client = PawzShop(api_key=..., environment="sandbox")` — then call resource methods such as `client.orders.get(order_id)` and `client.products.list(...)`.
- **TypeScript/JavaScript:** promise-based, with types generated from the API schema — a typed `Order` from `client.orders.retrieve(id)`, with types updating at each API version.
- **Ruby:** the same shape, with blocks for pagination.

All three share one error taxonomy: `AuthenticationError`, `NotFoundError`, `RateLimitError`, `ValidationError`, `IdempotencyConflictError`, `ServerError`. Catch the specific error, not the base class, because the recovery differs: rotate the key, fix the request, back off, or stop retrying.

## What clients do not do

Clients are transport and convention, not business logic.

- They do not compute prices. Prices are stored — see Pricing (§1.2.10) — and the 1.55 multiplier lives in the pipeline, not in any client.
- They do not decide tax. Tax follows the platform's tax configuration — see Payments (§1.2.9).
- They do not apply enforcement decisions; those are the Company's, under the policies summarized in API Policies (§1.2.25).
- They do not parse the platform's TEXT money columns silently. That is what `parseMoney` in `src/lib/orders/lifecycle.ts` is for; your client should expose the same helper rather than letting every integrator discover a value like `"$25.27"` the hard way.
- They do not cache aggressively. Caching policy is your application's decision, because staleness tolerance varies by use case.

A client library that starts making business decisions stops being a client: two integrations on two client versions would then apply two different policies.

## Building your own client

If you work in a language without an official client, build a thin one. Wrap authentication, add the retry policy, implement pagination iterators, generate idempotency keys on writes, map the error shape to exceptions, and add the `parseMoney` equivalent for the TEXT money columns. Keep it thin: every line of business logic in your client is a line that can drift from the platform's behavior. Because both your client and the official clients implement this same contract, moving to an official client later is mechanical — same method names, same patterns.

## Versioning and upgrades

Client versions track API versions explicitly, and the changelog says so. Upgrading within a major version is safe: bug fixes and additive features only. A new major version means new API version support, with a migration guide covering renamed methods, reshaped responses, and retired patterns. Pin your client version in production. Using the latest version in development is fine; in production it is how an ordinary weekday deploy breaks checkout.

Questions about clients: support@aapawz.com.
