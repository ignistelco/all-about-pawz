---
number: "1.1.14"
title: "Veterinary and Pharmacy Endpoints"
slug: "veterinary-and-pharmacy-endpoints"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-14-veterinary-pharmacy-endpoints.md"
---

# Veterinary and Pharmacy Endpoints

This document describes the telehealth surface as it runs: the Pawzsly triage chat, the vet-lead intake route, the consultation-to-booking conversion, and the telehealth tables in the live schema. It states data fields, request and response shapes, and constraints only. Telehealth is a separate lane from commerce — it does not touch `erp_products`, `commerce_orders`, or Stripe checkout.

Prescription dispensing through the Platform requires a valid prescription from a licensed veterinarian, as governed by the Prescription Products Policy (Sellers) (§2.3.42) and the pharmacy set in §2.5, including the Prescription Authority and VCPR Requirement (§2.5.17), the Pharmacy Partner Standards (§2.5.21), and Prescription Transmission and Fulfillment (§2.5.22). State law governs licensure and the veterinarian-client-patient relationship (VCPR); no endpoint in this document authorizes practice a state forbids, and telemedicine is offered only where the patient's state permits the VCPR to be established by telemedicine, as stated in the VCPR Establishment Rules (§2.5.7) and the State Telemedicine Matrix (§2.5.8).

Access through the developer API is issued by the Company and is limited to manufacturer and supplier accounts, for importing, under the Developer Agreement (§2.7.1). The routes below state their own requirements as implemented; nothing in this document grants broader access.

## The triage flow: `POST /api/pawzsly/chat`

Route: `src/app/api/pawzsly/chat/route.ts` (405 lines). This is not a REST wrapper over a table. It is an orchestration route that (1) rate-limits per IP, (2) assembles pet context, (3) calls the deployed `triage-chat` edge function with a gateway fallback, (4) resolves product picks against Algolia, and (5) persists the conversation for signed-in customers only.

### Request

`POST /api/pawzsly/chat`, JSON body:

| Field | Type | Required | Notes |
|---|---|---|---|
| `message` | string | yes, unless `open` | Truncated to 1,500 characters server-side |
| `history` | array | no | Last 8 turns kept, each content capped at 1,200 chars; roles normalized to `user`/`assistant` |
| `open` | boolean | no | `true` = drawer-open request: no message, returns greeting + product cards |
| `mode` | string | no | `"pet"` (default) includes pet context; `"general"` omits it |
| `activePet` | object | no | From the frontend pet-profile store (works for guests): `name`, `breed`, `weightLbs`, `size`, `species` |
| `sessionId` | uuid string | no | Resume an existing session; must match `pawzly_chat_sessions.id` and the caller's `auth_user_id`, else a new session is created |

Empty message without `open: true` returns `400 {"error": "message_required"}`. Unparseable JSON returns `400 {"error": "bad_request"}`.

### The throttle (in-process, per IP)

The first lines of `POST` build the IP from `x-forwarded-for` and run it through an in-memory `Map` (`hits`): window 60,000 ms, limit 20 requests. The 21st request in a minute returns:

```
429 {"message": "You're sending messages quickly — give me a moment and try again."}
```

There is no `triage_rate_limits` table, no distributed counter, no Redis. This throttle dies with the process — each Vercel serverless instance counts separately, and a redeploy resets every bucket. For a consumer chat surface that is acceptable: it stops a single client from consuming model capacity; it does not promise global fairness. The `Retry-After` convention from Rate Limit Headers (§1.1.18) is NOT sent here. See §1.1.18 for the full rate-limit picture.

### How the answer is produced (three stages)

1. **Triage first.** The route `fetch()`es `${SUPABASE_URL}/functions/v1/triage-chat` with the anon key, passing the message (with pets-on-file appended as context) and conversation history, with a 30-second abort timeout. If it answers, its `message` becomes the reply text, and its `urgency`, `red_flags`, and `triage_id` flow into persistence and the response. The `triage-chat` function's own source is not in this repository — it is deployed separately. This repository only documents the call shape.
2. **Gateway fallback.** If the edge function is unreachable, errors, or returns no message, the route calls the Vercel AI Gateway directly (`https://ai-gateway.vercel.sh/v1/chat/completions`), trying `inclusionai/ling-3.1-flash-free` first and `openai/gpt-4o-mini` only if the free model fails or returns empty. Every attempt — success, HTTP error, empty content, timeout — is logged via `logAiInvocation` with feature names `pawzsly_chat`, `pawzsly_product_pick`, or `pawzsly_grounding`. Note the spelling: `pawzsly`, not `pawzly` — that is what the feature column holds.
3. **Grounding pass.** When triage produced a message and urgency is not `EMERGENCY`, a second gateway call rewrites the reply under strict rules: never invent products, brands, or pet details; never mention suppliers or distributors; mention only store products that the search step actually returned. Emergencies skip this pass — the triage text goes out untouched. If no reply can be produced at all, the client gets a fallback message directing the caller to phone their veterinarian, with `urgency: "INFO"` and no products.

The system prompt states the boundary as a constraint: the assistant is not a veterinarian and must not diagnose. Presentations the prompt identifies as urgent receive an immediate emergency-veterinarian directive.

### Product picks

Product recommendations are resolved **here**, not in the edge function — the comment in the file is explicit: the edge function still reads the legacy `products` table and returns nothing. The flow: the free model is asked for a 2–5 word store-search query (JSON-only reply), `searchAlgoliaProducts(query, 4)` hits the Algolia index (~15 ms; the code comments that the direct-database path timed out with 504s), and each hit becomes a product card via `toProductCard`:

```json
{ "id": "…", "name": "…", "slug": "…", "brand": "…",
  "short_description": "", "price": 1999, "image": "…", "reason": "…" }
```

`price` is cents (`p.priceCents`). Algolia's search function filters undisplayable hits (no slug, zero price) before they reach the route. Product search is skipped entirely when urgency is `EMERGENCY` — emergencies return triage text and nothing else.

Drawer-open (`open: true`) short-circuits everything: no triage, no gateway, no persistence. It runs staple queries (`dog food`, `dog treats`, `dog toys` — species variants if the pet species is known, a dog+cat mix otherwise), takes up to 4 cards from a pool of 8, and greets the shopper by pet name when one is on file. The response includes `triage_id: null, session_id: null`.

### Pet context

In `pet` mode the route builds a "Pets on file" string from either the frontend's `activePet` (preferred — works for guests) or, for signed-in users, the database: `customers` → `dogs` (up to 4, deduplicated case-insensitively), plus pet names from grooming `bookings` for customers who booked with a pet they never registered. The string is appended to the message sent to triage and the gateway. `general` mode (shopping for someone else) omits it. The system prompts forbid inventing pet details — only listed pets may be referenced.

### What is stored (signed-in customers only)

Persistence is gated on `user?.authUserId` — guests chat with nothing written. For a signed-in customer:

- `pawzly_chat_sessions` (`id`, `tenant_id`, `auth_user_id`, `email`, `title` — first 80 chars of the message): the session is created on first message, or resumed if the request's `sessionId` matches a row owned by the same `auth_user_id`.
- `pawzly_chat_messages` (`session_id`, `role`, `content`, `urgency`, `red_flags` as JSON, `products` as JSON, `triage_id`): one `user` row with the raw message, one `assistant` row with the final reply.

Live count: 3 sessions (2026-10-14). A persistence failure is logged server-side and swallowed — the chat answer still goes out.

### Response shape

```json
{
  "message": "…",
  "urgency": "INFO | …",
  "red_flags": ["…"],
  "escalate_to_vet": false,
  "products": [{ "id": "…", "name": "…", "slug": "…", "brand": "…",
                 "short_description": "", "price": 1999, "image": "…", "reason": "…" }],
  "triage_id": "…",
  "session_id": "…",
  "signed_in": true
}
```

`escalate_to_vet` is true when triage sets `escalate_to_vet` or urgency is `EMERGENCY`.

## Vet-lead intake: `POST /api/vet-leads`

Route: `src/app/api/vet-leads/route.ts`. Public intake form — a shopper with a pet problem the chat cannot resolve submits contact details; the route writes one `vet_leads` row in `new` status that partner veterinarians work from. The table carries owner name, contact info, pet name/species/breed, and a symptoms summary — no clinical record.

Throttling: in-memory map again, this time 5 requests per 10-minute window per IP (`++h.n > 5` against a 600,000 ms window). The 6th returns `429 {"error": "Too many requests. Please try again shortly."}`. Same caveats as the chat throttle: process-local, resets on deploy.

Validation, all in the route before any write:

- `ownerName` and `symptoms` (capped at 120 / 2,000 chars) plus at least one of `ownerEmail`/`ownerPhone` are required — else `400 {"error": "Name, symptoms and an email or phone are required."}`.
- Email must match a basic shape — else `400 {"error": "Enter a valid email."}`.
- `consent !== true` — else `400 {"error": "Please agree to be contacted by a veterinarian."}`. Consent is the legal gate: nobody on the veterinary side contacts the submitter without it. The write stamps `consent_to_contact = true` and `consent_at = now()`.
- `urgency` must be one of `EMERGENCY | URGENT | ROUTINE | INFO`; anything else becomes `ROUTINE`.
- `triageSessionId` is accepted only if it looks like a UUID (36 chars, hex-dash pattern); otherwise it is stored as null.

On write: `owner_zip`, `pet_name`, `pet_species`, `pet_breed` are optional text fields. Success returns `200 {"ok": true, "id": "<uuid>"}`. On database failure the client gets `500 {"error": "Could not submit right now. Please call (901) 722-1114."}` — the fallback in the response is the salon phone number. Live count: 0 rows (2026-10-14) — the intake form exists; no leads have been submitted yet.

The `vet_leads` table carries operational columns the route does not set: `status`, `sent_to_vet_at`, `vet_response_at`, `vet_response_notes`, `follow_up_at`, `follow_up_count`, plus billing columns (`is_billable`, `billed_at`, `billed_amount_cents`). Those are for the vet-side workflow and billing. The monetization constraint for this lane is a fact integrators must respect: per-lead payments to veterinarians are a disciplinary cause under Florida Ch. 474 regardless of contract wording, so the monetization shape for this lane must avoid per-referral payments, as governed by the Vet Lead Compensation Policy (§2.5.29). The billing columns exist in the schema; the commercial terms for the lane are not stated in the code.

## Consultation conversion: `POST /api/consultations/convert`

Route: `src/app/api/consultations/convert/route.ts`. Despite the name, this converts a **grooming consultation** into a booking — it is not part of the telehealth consult flow. The sequence:

1. Fetch the `consultations` row; `400 {"error": "consultationId required"}` if missing, `404 {"error": "Consultation not found"}` if unknown.
2. Resolve or create the customer: reuse `consultation.customerId`, else match `customers` by email, else create a customer (first/last name split from the consultation name) and a Stripe customer record (best-effort — failure is logged, customer creation continues without it).
3. Create a `dogs` row from `consultation.dogName`/`breed` if no dog is linked.
4. Create a `bookings` row in `CONFIRMED` status, `paymentStatus: "UNPAID"` — staff-created bookings need no deposit. Body params `service`, `date`, `time`, `groomerId` fill the booking fields; notes come from `consultation.concerns`.
5. Mark the consultation `CONVERTED` and write an `activity_log` row.

Success returns `200 {"ok": true, "customerId": "…", "dogId": "…", "bookingId": "…", "consultationId": "…"}`.

## The telehealth tables (live schema)

These tables exist in the live database and define the intended clinical data model. They are applied and queryable, but **no route in this repository writes to `virtual_vcprs`, `consultation_sessions`, or `prescriptions`** (verified by searching the repository 2026-10-14 — the only "vcpr" mentions are course copy in `src/lib/catalog-modules.ts` and `src/lib/courses-data.ts`).

### `state_vcpr_rules` — the state matrix

Keyed by `state_code` (no `id` column): `state_name`, `virtual_vcpr_allowed`, `requires_synchronous_video`, `max_non_antimicrobial_days`, `max_antimicrobial_days`, `max_flea_tick_days`, `allows_controlled_substances`, `allows_compounding`, `allows_extra_label_use`, `notes`, `legal_reviewed` + reviewer/timestamp. 51 rows live, seeded 2026-10-09. Tennessee's row:

```json
{ "state_code": "TN", "state_name": "Tennessee", "virtual_vcpr_allowed": false,
  "requires_synchronous_video": true, "notes": "Annual in-person exams; bars phone VCPR" }
```

Every row currently has `legal_reviewed: false` — the matrix is seeded policy data awaiting confirmation, not settled law. The hard constraint it encodes is real: under Tennessee Code Annotated §63-12-103, a VCPR cannot be established by electronic means alone, and the Tennessee row's `virtual_vcpr_allowed: false` matches that.

### `virtual_vcprs`

`id`, `tenant_id`, `client_id`, `vet_id`, `pet_id`, `state_code`, `established_at`, `expires_at`, `establishment_session_id`, `is_active`. 0 rows live. The VCPR record — the legal artifact that gates prescribing.

### `consultation_sessions`

Full session record: `client_id`, `vet_id`, `pet_id`, `patient_state`, `vet_state_at_call`, scheduling (`scheduled_at`, `started_at`, `ended_at`, `duration_minutes`), money (`gross_consult_fee_cents`, `stripe_payment_intent_id`, `stripe_transfer_id`, `vet_payout_cents`, `platform_fee_cents`, `currency`), video (`daily_room_url`, `daily_room_name`, `stream_channel_id`), clinical notes (`chief_complaint`, SOAP fields, `soap_finalized_at`), `urgency_level`, `status`, consent flags. 0 rows live. Treat it as the session record, not a medical chart — see the meeting-room rule below.

### `prescriptions`

`session_id`, `vcpr_id`, `product_id`, `medication_name`, `strength`, `quantity`, `refills_allowed`, `days_supply`, `sig_instructions`, flags (`is_controlled_substance`, `is_extra_label_use`, `is_compounded`), `prescribed_under_state`, `vcpr_type`, `pharmacy_partner`, `pharmacy_order_id`, `pharmacy_status`, `tracking_number`, `status`. 0 rows live. A record in this table does not dispense anything by itself: dispensing requires a valid prescription from a licensed veterinarian and is governed by the Prescription Products Policy (Sellers) (§2.3.42) and the §2.5 pharmacy set cited at the head of this document.

### `triage_sessions` and `vet_knowledge_base`

`triage_sessions` (`client_id`, `pet_id`, `symptoms_text`, `ai_urgency`, `ai_recommendation`, `ai_model`, `retrieved_doc_ids`, `red_flags`, `follow_up_questions`, `escalated_to_booking`, `consultation_id`) — 32 rows live. `vet_knowledge_base` (`title`, `content`, `category`, `species`, `source`, `is_active`) — 8 rows live. The deployed `triage-chat` edge function retrieves from the knowledge base; the repository route does not call `match_triage_docs` — that RPC does not exist in the repository or in the live schema description (checked 2026-10-14), so any document describing it is outdated.

## What is NOT enforced in code

The gaps a developer integrating this lane must know:

- **No VCPR write gate exists.** Nothing in `src/` reads `state_vcpr_rules` before writing a `virtual_vcprs` row, because nothing in `src/` writes `virtual_vcprs` rows at all. The rule "check the matrix before establishing a virtual VCPR, and block the write where the state disallows it" is decided policy until a writer ships and the gate is wired into it. For Tennessee today the operational posture recorded in the code documentation is: require an attested in-person exam within 12 months or route to in-person booking, and frame tele-consults as existing-patient follow-ups.
- **The triage retrieval is opaque to this repository.** The knowledge-base retrieval older descriptions attributed to `match_triage_docs` happens inside the separately deployed `triage-chat` edge function. Until that function's source is brought into this repository (or its interface documented), integrators cannot verify which documents a session retrieved — the route only sees `triage_id` back, and the triage-session columns (`retrieved_doc_ids`, `ai_model`) are written by that function, not here.
- **`vet_shifts`, `vet_profiles`, `veterinarian_licenses`, `pharmacy_profiles`** from earlier descriptions describe the intended vet-identity model; availability and licensure checks have no route implementation in this repository.

## Rules

1. The meeting-room rule is a standing Company direction: the platform stores pet name, owner name, and contact info — never a clinical record. The privacy-policy text (v0.3) storing pet medical records conflicts with this rule; the conflict is unresolved.
2. Triage output is general information, never a diagnosis — in the system prompt, the persistence records, and the response contract.
3. No contact from a veterinarian without `consent_to_contact = true`.
4. Do not ship a VCPR writer without wiring the `state_vcpr_rules` check; a Tennessee virtual VCPR write today would contradict the live matrix and the statute.
5. Product recommendations in the chat lane never mention suppliers, distributors, or internal sourcing by name.

Related: State Telemedicine Matrix (§2.5.8), Telemedicine Data Handling Policy (§2.5.32), Rate Limit Headers (§1.1.18), Glossary (§1.1.24).
