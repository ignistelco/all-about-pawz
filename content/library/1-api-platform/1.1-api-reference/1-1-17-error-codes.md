---
number: "1.1.17"
title: "Error Codes"
slug: "error-codes"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-17-error-codes.md"
---

# Error Codes

This document covers the PostgREST error envelope, the HTTP status mapping, the PostgREST and Postgres codes a caller may receive, and the application error responses returned verbatim by the Platform's route handlers.

## Error envelope (PostgREST)

Every table and RPC error is JSON:

```json
{
  "code": "PGRST116",
  "details": "…",
  "hint": "…",
  "message": "…"
}
```

`message` is human-readable and safe to surface. `details` and `hint` are diagnostic. `code` is the stable machine-readable value — switch on it, not on message text. Example:

```
GET /rest/v1/erp_products?id=eq.not-a-uuid
→ 400
{"code": "22P02", "details": null, "hint": null, "message": "invalid input syntax for type uuid: \"not-a-uuid\""}
```

The application routes (`/api/shop/**`, `/api/pawzly/**`, `/api/admin/**`) do not use this envelope. They return their own small JSON shapes — `{"error": "…"}` or `{"ok": false, "error": "…", "message": "…"}` — documented route by route below. Two different error systems exist on this platform; know which surface you are calling.

## HTTP status mapping (PostgREST)

| HTTP | Meaning on this API |
|---|---|
| `200` | Success (GET, PATCH, DELETE, RPC) |
| `201` | Created (POST insert; response includes the row and a `Location` header) |
| `204` | Success, no content (DELETE with `Prefer: return=minimal`) |
| `400` | Malformed request — bad filter syntax, invalid JSON, bad UUID format |
| `401` | Missing or invalid `apikey` or `Authorization`; expired JWT |
| `403` | Authenticated but RLS denied the row or rows — wrong tenant or no membership |
| `404` | Table, RPC, or row not found |
| `405` | Method not allowed on this path |
| `409` | Conflict — duplicate unique key (`sku`, `option_signature`, `external_event_id`), or a violated exclusion |
| `410` | Resource retired |
| `413` | Payload too large |
| `415` | Wrong `Content-Type` (must be `application/json`) |
| `422` | Valid JSON, failed a check constraint or domain rule |
| `429` | Rate limited (see Rate Limit Headers (§1.1.18)) |
| `500` | Unhandled server error |

## PostgREST codes (selection)

| Code | Meaning |
|---|---|
| `PGRST100`–`PGRST109` | Invalid request parameters (bad `select`, unknown column, bad operator) |
| `PGRST110`–`PGRST119` | Invalid headers or preferences |
| `PGRST200`–`PGRST205` | JWT and authentication errors |
| `PGRST300`–`PGRST303` | Configuration errors (server-side) |
| `42P01` | Undefined table — the path does not exist |
| `42703` | Undefined column — typo in `select` or filter |
| `23505` | Unique violation (surfaced as `409`) |
| `23503` | Foreign-key violation — referenced row missing |
| `23514` | Check-constraint violation (surfaced as `422`) |

## Application error responses (verbatim from code)

### Shop checkout — `src/app/api/shop/checkout/route.ts`

| HTTP | Body | When |
|---|---|---|
| `401` | `{"error": "Sign in required"}` | No session — the server-side backstop behind the client-side gate to `/access-customer`. No anonymous checkout exists. |
| `400` | `{"error": "Your bag is empty."}` | `items` missing or empty |
| `400` | `{"error": "A valid email is required."}` | Email missing or failing the regex |
| `503` | `{"error": "Payments are not configured yet. Set STRIPE_SECRET_KEY in .env to enable shop checkout."}` | `STRIPE_SECRET_KEY` unset |
| `404` | `{"error": "One of the products in your bag is no longer available."}` | Bag id fails the enterprise and legacy price-verification lookup |
| `400` | `{"error": "\"<name>\" is not available for online purchase yet."}` | Item resolves but has no positive server-verified price |
| `500` | `{"error": "<message>"}` | Anything else — the thrown error's message |

Note the exact strings — they include trailing periods, and the `401` text is `"Sign in required"`, not `"Sign in required."` with a period. The `503` tells the caller exactly what to fix; the `500` returns the raw message.

### Account surface — `src/app/api/account/route.ts`

| HTTP | Body | When |
|---|---|---|
| `503` | `{"error": "Supabase is not configured."}` | Supabase URL or key missing (thrown at module init) |
| `503` | `{"error": "Accounts are not configured."}` | Accounts feature flag off |
| `401` | `{"error": "Sign in required."}` | No session — note the period; different from checkout's periodless string |

### Pawzly chat — `src/app/api/pawzly/chat/route.ts`

| HTTP | Body | When |
|---|---|---|
| `429` | `{"message": "You're sending messages quickly — give me a moment and try again."}` | In-memory per-IP throttle: more than 20 requests in 60 seconds |
| `400` | `{"error": "bad_request"}` | Body is not parseable JSON |
| `400` | `{"error": "message_required"}` | Empty message without `open: true` |

The assistant also has a soft-failure path: if neither triage nor the gateway produces a reply, the client gets `200` with a human fallback message urging the caller to phone their vet — an operational degradation, not an error status.

### Vet leads — `src/app/api/vet-leads/route.ts`

| HTTP | Body | When |
|---|---|---|
| `429` | `{"error": "Too many requests. Please try again shortly."}` | In-memory per-IP throttle: more than 5 requests in 10 minutes |
| `400` | `{"error": "Invalid request"}` | Body is not parseable JSON |
| `400` | `{"error": "Name, symptoms and an email or phone are required."}` | Required fields missing |
| `400` | `{"error": "Enter a valid email."}` | Email fails the regex |
| `400` | `{"error": "Please agree to be contacted by a veterinarian."}` | `consent !== true` |
| `500` | `{"error": "Could not submit right now. Please call (901) 722-1114."}` | Database write failed — fallback is the salon phone number in the source response |

### Consultations — `src/app/api/consultations/convert/route.ts`

| HTTP | Body | When |
|---|---|---|
| `400` | `{"error": "consultationId required"}` | No consultation id in body |
| `404` | `{"error": "Consultation not found"}` | Unknown id |

### Admin pattern — "not configured" responses

The admin routes use 503 responses instead of returning substitute data. When an integration is missing, the API says so rather than returning mock values:

| HTTP | Body | Source |
|---|---|---|
| `503` | `{"error": "Supabase is not configured."}` | Most admin routes when env is missing |
| `503` | `{"ok": false, "error": "stripe_not_configured"}` plus message | `src/app/api/admin/card-payments/route.ts` |
| `503` | `{"ok": false, "error": "usps_not_configured", "message": "USPS is not configured — add USPS API credentials in Admin → Settings → Shipping."}` | `src/app/api/admin/commerce/actions/route.ts` |
| `503` | `{"ok": false, "error": "shippo_not_configured", "message": "Shipping is not configured — set a Shippo API key in Admin → Settings → Shipping."}` | same |

## The client-safe sanitizer — `src/lib/api-error-text.ts`

`sanitizeApiErrorText(text, fallback)` scans any client-bound error string for technical residue (PostgREST codes, `42xxx` Postgres codes, `relation … does not exist`, JSON error shapes) and, if matched, swaps the whole string for plain language:

> "We hit a snag saving your details. Please try again — if it keeps happening, call the salon and we'll get you booked right away."

The server-side mapper `src/lib/db-errors.ts` is the primary defense; the sanitizer is the fallback. It is a pure function, safe for client components. If a Postgres code appears in the UI, something upstream failed to sanitize.

## Application codes

No `PAWZ_*` application error code is emitted anywhere in the repository or schema. Clients must not switch on such codes; use the HTTP status, the PostgREST `code` where present, and the response bodies documented above.

## Retry guidance

Retry with backoff: `429`, `502`, `500` (once, then escalate). Never retry: `400`, `401`, `403`, `404`, `409`, `422` — the request is wrong, not unlucky. For `409` on idempotent creates, re-read the resource instead of resending (see Idempotency Keys (§1.1.20)). For the chat and vet-lead `429`s, the retry interval is measured in minutes — the throttle is per-minute or per-ten-minutes, so an immediate retry is guaranteed to fail again.
