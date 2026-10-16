# Event Channels — the per-surface channel map (I-1 build artifact)

Framework §10 G6: portals.md §1.3 assigns Supabase Realtime to
"portal-facing events" and LISTEN/NOTIFY to "intra-database events"
without saying which events ride which carrier. This document is that
map. The executable form is `src/lib/events/channels.ts`; if the two
ever disagree, the code is wrong.

## Carriers

| Carrier | Status in this slice | Carries |
|---|---|---|
| Supabase Realtime broadcast | **installed** — the drain publishes here | every produced event, on the channels below |
| In-process consumers on the drain | **installed** — `src/lib/events/consumers.ts` | the audit/metrics subscriber (M7's seat); module consumers land with their producers in later slices |
| Postgres LISTEN/NOTIFY | later slice | intra-database module signaling (M1/M2/M3/M5/M13 internals) |
| Webhooks (outbound) | later slice | third-party events (Stripe, Shippo, DEA, PIMS per §1.3) |

## Channel naming

- Tenant surface: `aapawz:tenant:{tenant_id}:{surface}` — surface ∈
  `customer | seller | employee | telemed | admin`
- Platform ops: `aapawz:platform:events` — every event rides it.

## Which surface a subscriber module belongs to

| Subscriber module | Surface |
|---|---|
| M9 (customer portal) | customer |
| M10 (seller) | seller |
| M8 (employee ops), M6 (staff) | employee |
| M11 (telemedicine), M14 (Rx routing) | telemed |
| M7 (metrics) | admin |
| M1, M2, M3, M5, M13 (internals) | — (consumers / LISTEN-NOTIFY, no Realtime channel) |

## The five produced events and their channels

| Event | Registry subscribers | Realtime channels (per tenant) |
|---|---|---|
| `m1.pet.created` | M11, M7 | telemed, admin, platform |
| `m1.appointment.created` | M7, M8, M9 | admin, employee, customer, platform |
| `m1.appointment.completed` | M3, M7, M8, M9 | admin, employee, customer, platform |
| `m1.appointment.cancelled` | M3, M7, M8, M9 | admin, employee, customer, platform |
| `m2.order.placed` | M1, M3, M7, M9, M10, M13 | admin, customer, seller, platform |
| `m3.payment.captured` | M1, M2, M7, M9, M10 | admin, customer, seller, platform |

## Delivery discipline (all channels)

- Retry: §9.4 — 5 retries at 1s / 10s / 1min / 10min / 1hr backoff,
  then dead-letter (`commerce_outbox_events.status = 'dead_letter'`)
  plus the alert hook. See `src/lib/events/drain.ts`.
- Idempotency: consumers key on the envelope `id`;
  `commerce_event_consumptions` holds one row per (event, consumer),
  upserted on redelivery.
- Ordering: the registry's per-event scope (per-tenant, per-order,
  per-transaction…) is the drain's claim order within a scope
  (created_at order); strict per-scope sequencing across concurrent
  drains is a later-slice concern, recorded honestly here.

## Schema accommodations (recorded, not hidden)

- `commerce_orders.id` and `dogs.id` are TEXT (some order ids are not
  uuids). The envelope's `subject_id` carries the id verbatim;
  `aggregate_id` is the uuid cast when possible, else a deterministic
  md5-derived uuid of `subject_type:subject_id` — stable across replays.
- Trigger-emitted envelopes carry `actor_role: 'system'` (a database
  emission has no human actor); `crm_appointments.created_by` is
  carried as `actor_id` when present.
- `dogs.tenant_id` is NULL on live rows: resolved row tenant →
  customer's tenant → master tenant, in that order.
