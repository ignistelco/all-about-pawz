---
number: "1.1.18"
title: "Rate Limit Headers"
slug: "rate-limit-headers"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-18-rate-limit-headers.md"
---

# Rate Limit Headers

This document covers the rate limits that apply on the Platform: the two per-route throttles, what their `429` responses contain, and the client discipline that applies even where no general limiter exists. Neither throttle sends `X-RateLimit-*` headers. Neither sends `Retry-After`.

## Pawzly chat — 20 requests per minute per IP

`src/app/api/pawzly/chat/route.ts`, at the top of the module:

```ts
const hits = new Map<string, { n: number; t: number }>()
function limited(ip: string): boolean {
  const now = Date.now()
  const h = hits.get(ip)
  if (!h || now - h.t > 60_000) {
    hits.set(ip, { n: 1, t: now })
    return false
  }
  return ++h.n > 20
}
```

The IP comes from `x-forwarded-for` (first entry), defaulting to `"anon"`. The check runs before any parsing, session resolution, or model call — a throttled request costs the server nothing but a map lookup. The 21st request inside the 60-second window returns:

```
429 {"message": "You're sending messages quickly — give me a moment and try again."}
```

The limit is 20 per minute, and it is a sliding window anchored to the first request in the burst, not a fixed clock window.

## Vet-lead intake — 5 requests per 10 minutes per IP

`src/app/api/vet-leads/route.ts` uses the identical structure with different constants: window 600,000 ms, limit `++h.n > 5`. The 6th request in 10 minutes returns:

```
429 {"error": "Too many requests. Please try again shortly."}
```

## What "in-memory" means

- **Not distributed.** Every serverless instance holds its own `hits` map. A caller rotating through instances gets N times the budget. The throttle stops a single client from runaway model-token use or vet-lead spam from one connection; it does not enforce a global per-IP quota.
- **Resets on deploy and on scale-to-zero.** New instance, empty map.
- **Keyed on `x-forwarded-for`.** Behind a shared NAT or a corporate proxy, unrelated users share a bucket. The chat limit of 20 per minute is generous enough that this rarely matters; the vet-lead limit of 5 per 10 minutes is tight enough that a shared office IP could collide.
- **The map is unbounded.** It grows one entry per distinct IP and never evicts. Under a sustained distributed crawl the map grows — in practice the instance recycles long before that matters, but a long-lived server process would leak here.

There is no throttling on `/rest/v1` itself. PostgREST serves what Postgres can handle; abusive clients are handled operationally.

## Edge cases and failure modes

**`x-forwarded-for` is caller-influenced.** Both throttles read the first entry of `x-forwarded-for` and fall back to a literal `"anon"` or `"unknown"` when the header is absent. On Vercel the platform sets this header from the connecting IP, so normal traffic is keyed correctly — but two consequences follow: (1) a client that shares a single egress IP with many real users (corporate NAT, VPN exit) shares one bucket, and the vet-lead limit of 5 per 10 minutes can collide on a busy office network; (2) any caller whose requests do not pass through the platform's proxy lands in the `"anon"` bucket and shares it with every other header-less caller. If you operate behind a custom reverse proxy, forward the real client IP or the throttle keys are not meaningful.

**Burst shape matters more than the headline number.** The chat window is anchored to the first request of the burst, not to a clock minute: 20 requests at second 0–10, silence for 50 seconds, then 20 more at second 61 all pass. A client sending exactly 20 per minute sustained never trips it; a client sending 21 in a burst trips immediately. Retrying a `429` after 5 seconds fails again — the window only clears when 60 seconds have passed since the first request of the burst.

**The throttle is also a cost ceiling.** Every unthrottled chat message can trigger up to three gateway calls (triage via the edge function, product picker, grounding rewrite — each a separate model invocation logged to `ai_invocations`). The throttle caps worst-case model spend per IP per minute at roughly 20 × 3 invocations. If you are sizing the AI budget, the throttle is part of the cost model, not just abuse control (see Pricing Endpoints (§1.1.9)).

## Client discipline

These rules hold because they protect the shared database, not just the client:

1. Use `get_bulk_availability` for availability, never one call per product.
2. Page with `limit` and `offset` (see Pagination and Filtering (§1.1.19)) instead of widening result sets.
3. Cache taxonomy trees and price lists client-side; they change slowly (`recompute_category_counts` is the invalidation signal).
4. Webhook handlers must respond within the provider's timeout and do heavy work asynchronously — a slow handler is indistinguishable from a down one.
5. Treat the two `429` bodies as conversational messages, not machine codes: they carry `message` or `error` strings for the UI, no retry metadata. Back off a full minute (chat) or several minutes (vet leads) before retrying.
