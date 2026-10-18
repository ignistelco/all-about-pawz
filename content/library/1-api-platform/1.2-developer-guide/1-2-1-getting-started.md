---
number: "1.2.1"
title: "Getting Started"
slug: "getting-started"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-1-getting-started.md"
---

# Getting Started

This guide takes an approved partner account from an issued API key to a working first integration: confirm eligibility, receive and store the key, make a first call, read the result, and handle the failures every new integration meets. It assumes no prior knowledge of the Platform beyond this paragraph. Read the Overview (§1.1.1) alongside it; that document states the conventions every call in this guide follows.

## Who this guide is for

API access is issued by the Company and is limited by seller type — manufacturer and supplier accounts receive API access for importing data. Access and use are governed by the Developer Agreement (§2.7.1) and the API Access Tiers (§2.7.2). There is no self-service sign-up and no self-service key generation: if your account has been approved for API access, the Company issues your credentials to you. Account types that do not receive API access work in the Seller Center and use file imports there.

## Prerequisites

Before the first call, have the following in place:

1. An approved manufacturer or supplier account in good standing.
2. A named owner for the integration inside your organization — the person the Company contacts about the key, usage, and any incident.
3. A server-side system that will hold the key and make the calls. Keys are never used from a browser, a mobile app, or any other client your customers control.
4. A secrets manager, or an equivalent protected store, for the key. The key is shown once, at issuance; it is not displayed again.

## Step 1: Request and receive your key

1. Write to support@aapawz.com stating what you are building, which resources you need (catalog, inventory, orders, and so on), and what data the integration will import.
2. The Company issues a key scoped to your account and to the permissions of your access tier. A key identifies one account; everything it can read or change is scoped to that account.
3. Store the key in your secrets manager at the moment you receive it. Do not place it in source control, in a document, in a ticket, or in a chat message.

If your needs grow — a new resource, a higher volume — request the broader scope rather than working around the scope you have. Key issuance, rotation, and revocation are covered in Authentication Endpoints (§1.1.2), Authentication and Authorization (§1.2.2), and the API Key Management and Rotation Policy (§2.7.4).

## Step 2: Make your first call

Every request goes to one base URL over HTTPS:

```
https://www.aapawz.com/api
```

Every request carries your key as a bearer token:

```
Authorization: Bearer <your-api-key>
```

A first call that lists the first page of your catalog looks like this:

```
GET https://www.aapawz.com/api/catalog/products
Authorization: Bearer <your-api-key>
```

The catalog collection is specified in Catalog Endpoints (§1.1.3); the Catalog guide (§1.2.4) walks through importing and maintaining products end to end. A successful response is `200` with a JSON body: one page of products and a cursor for the next page, as specified in Pagination and Filtering (§1.1.19).

Conventions that apply to this call and to every call after it:

- Requests and responses are JSON. Send `Content-Type: application/json` on every request with a body.
- Every resource has an `id` — an opaque string assigned by the Platform. Treat ids as indivisible values: do not parse, construct, or guess them.
- Timestamps are ISO 8601 in UTC, for example `2026-10-14T10:42:32Z`.
- Money is a decimal string with a `currency` field, for example `"amount": "24.99", "currency": "USD"`. Never send floating-point numbers for money.
- Responses may gain fields as the API develops. Ignore fields you do not recognize rather than failing.

## Step 3: Make a first write, safely

Writes accept an idempotency key so that a retried request is applied once. Send a unique value in the `Idempotency-Key` header on every write, and reuse the same value when you retry that same write:

```
POST https://www.aapawz.com/api/catalog/products
Authorization: Bearer <your-api-key>
Content-Type: application/json
Idempotency-Key: <a-unique-value-for-this-write>

{
  "name": "Example Dog Toy",
  "brand": "Example Brand",
  ...
}
```

The full semantics — how long a key is remembered, and what happens when the same key arrives with a different body — are specified in Idempotency Keys (§1.1.20) and Core Concepts (§1.2.3). Build retry logic around this from the first write; retrofitting it later is how duplicate products and duplicate orders happen.

## Failure handling for the first hour

- `401` — the key is missing, malformed, or not valid for this account. Check the stored value character by character before anything else: a single altered character in copying produces exactly the same `401` as a revoked key. Do not retry a `401` in a loop; fix the key or contact support@aapawz.com.
- `403` — the key is valid but its tier or scope does not permit this resource or action. Request the scope you need; do not probe for a resource that answers.
- `404` — the id in the path does not identify a resource in your account. Confirm the id came from a response, not from your own records of a different system.
- `429` — you are over your rate limit. Honor the response headers and back off; the limits and headers are specified in Rate Limit Headers (§1.1.18).
- Error bodies always have the form `{"error": {"code": "…", "message": "…"}}`. Log the `code` with every failure; Error Codes (§1.1.17) lists what each code means and what to do.

The full field manual is API Troubleshooting (§1.2.24). Read it once now, before you need it.

## Choose your integration shape

Four shapes cover nearly everything built on this API:

- **Account integrations** keep one account's own systems — product information, warehouse, accounting — in step with the Platform. Start with Catalog (§1.2.4), Inventory (§1.2.5), and Orders (§1.2.6).
- **Event-driven integrations** react as things happen instead of polling. Start with Webhooks (§1.2.16) and the event definitions in Webhook Event Schemas (§1.1.15).
- **Program integrations** serve franchise locations (Franchise Integrations (§1.2.14)), veterinary and pharmacy programs (Veterinary and Pharmacy Integrations (§1.2.15)), and brand programs (Brand and Manufacturer (§1.2.13)).
- **Automated clients** act without a person at the keyboard. They follow the same keys, tiers, limits, and idempotency rules as any other client, plus the registration and disclosure duties in AI Agents and MCP (§1.2.20).

Payments (§1.2.9) completes the commerce set: read it before any integration that touches money.

## What to read next

Authentication and Authorization (§1.2.2) for how keys, scopes, and tiers decide what a call may do. Core Concepts (§1.2.3) for the shared vocabulary: resources, pagination, idempotency, errors, and rate limits. Then the domain guide for the work in front of you.

Questions about access or your first integration: support@aapawz.com.
