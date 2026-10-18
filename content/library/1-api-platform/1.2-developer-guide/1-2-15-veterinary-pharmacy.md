---
number: "1.2.15"
title: "Veterinary and Pharmacy Integrations"
slug: "veterinary-and-pharmacy-integrations"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-15-veterinary-pharmacy.md"
---

# Veterinary and Pharmacy Integrations

This guide covers building on the platform's veterinary surface: Pawzly, the Company's teletriage assistant, and the veterinary marketplace of licensed veterinarians, consult booking, and referrals. One rule shapes every step: veterinary medicine is licensed and regulated by state law, and the platform is not a veterinary practice. The API carries data; it does not authorize the practice of veterinary medicine. State law governs the veterinarian-client-patient relationship (VCPR) and prescription dispensing, as stated in the veterinary and pharmacy instruments in §2.5, and no integration may present the platform's rules as permission to do anything a state forbids.

## How Pawzly chat works

`POST /api/pawzly/chat` is triage plus shopping assistant in one route.

1. You send symptom text. Triage — urgency, red flags, and veterinarian escalation — is produced by the Company's own triage service, and product picks are resolved in the route itself against `search_enterprise_products`.
2. You receive a capped, structured response: urgency level, red flags, and a recommended next step. The system prompt forbids diagnosis. Never present the assessment as a diagnosis.
3. Requests pass through the Company's own AI router, `src/lib/ai.ts`, which exposes `generateText` and `generateJson` to the routes. Calls run with `max_tokens` of 400 (1000 on the first attempt path), temperature 0.2, and 12–20 second timeouts. The route's `maxDuration` is 45 seconds.
4. A per-IP rate limiter in the route allows 20 requests per minute per IP, tracked in an in-process `hits` map with a 60-second window. It resets on deploy. Use it for abuse control; do not rely on it for accounting.
5. Signed-in customers get their pets on file supplied as context (`petContext`), and their conversation is saved. Guests can still chat.
6. Every call — success or failure — is logged through `logAiInvocation` into `ai_invocations`, with feature `pawzsly_chat`, token counts, latency, and status.

`POST /api/pawzly/recommendations` returns the proactive picks shown when the chat drawer opens: personalized picks for a signed-in customer, based on their pets' registrations and bookings, and popular picks for guests. The route never throws; an empty list is a valid answer.

## The VCPR gate

The VCPR is the legal foundation of veterinary care. In Tennessee it cannot be established by electronic means alone (Tennessee Code Annotated §63-12-103). Build booking and consult flows in this order:

1. Run the VCPR check before scheduling, not after.
2. A client in the launch market booking a virtual consult attests to an in-person exam within the last 12 months, or the flow routes them to in-person booking.
3. Record the attestation. The ledger is the audit trail.
4. Virtual-VCPR ledger writes are blocked at the database where the state does not allow them — the database refuses, not only the interface.
5. Tele-consults in the launch market are framed as existing-patient follow-ups. The prescription function reads the state matrix: what a veterinarian may prescribe virtually varies by state, and your integration reads the matrix rather than assuming.
6. Teletriage is not affected by the VCPR — general pet-care information requires no relationship — but the moment an interaction becomes a consult, the gate applies.

## Referrals

`vet_referrals` is the practice directory: 69 practices across Memphis, north Mississippi, east Arkansas, and west Tennessee.

1. Pawzly's urgency path routes owners to practices: emergency symptoms to emergency practices, routine needs to nearby general practices.
2. The referral integration at `src/app/api/vet-leads/route.ts` submits owner leads to practices. A lead is not sent until delivery succeeds — the integration confirms receipt rather than assuming the message landed.
3. Practice recruitment at `src/app/api/partner-applications/vet` is a separate flow from owner-lead referral. Do not merge the pipeline that finds veterinarians with the pipeline that sends them clients.
4. Compensation shape carries legal risk. Per-lead payments to or from veterinary providers raise referral-remuneration issues — Florida Chapter 474 makes such payments a disciplinary cause, and Tennessee parallels are unverified. The structures the platform treats as safe are flat directory or marketing fees untied to lead volume, platform seat fees, or free leads paid for through platform consult revenue. If your integration moves money around referrals, have the structure reviewed before it ships.

## Telemedicine sessions: meeting room only

Virtual consults run in meeting rooms, and the data discipline is strict:

- The platform stores pet name, owner name, and contact information.
- The platform does not store pet medical records. There is no table for clinical notes.
- The consult happens in the session; the veterinarian's own practice system keeps the clinical record; the platform keeps scheduling, payment, and session metadata.

If your integration touches consults, it handles scheduling, reminders, the video session, and payment — nothing clinical.

## Pharmacy

Prescription fulfillment — verifying prescriptions, dispensing, and shipping medication — follows the same shape as the consult surface:

1. The veterinarian's prescription is the authority. Dispensing requires a valid prescription from a licensed veterinarian.
2. The state matrix governs what may be dispensed on a virtual relationship.
3. The pharmacy fulfills against the verified prescription only.

Do not build medication flows on the supplement catalog. Supplements and pharmacy products sit in different regulatory categories, and your integration must know which one it is handling.

## What to build

- **Triage-adjacent features:** symptom input in, structured urgency out, veterinarian routing by geography and urgency, never a diagnosis — and log every invocation, because the metering is the accountability.
- **Booking:** the VCPR gate first, scheduling second, the attestation recorded.
- **Veterinarian dashboard:** consult management, the meeting room, and payment, with clinical data staying in the veterinarian's own system.

Veterinary integrations carry a professional's license on the other end. The platform's job is to make the licensed work possible without practicing medicine itself.

Questions about a veterinary or pharmacy integration: support@aapawz.com.
