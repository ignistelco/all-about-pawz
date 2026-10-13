// ---------------------------------------------------------------------------
// crm_funnel_events — the bookings-funnel writer (B.9.2 instrumentation).
//
// The funnel table existed since the CRM build with readers on the admin
// dashboard (SA-155 tile), the analytics actions report, and the CRM
// funnel-events list — but NOTHING ever wrote to it, so every funnel
// surface read a permanent zero. This module is the writer. It is called
// only at moments that genuinely happen:
//
//   website_visit     — the storefront page-view beacon (GoogleAnalytics
//                       component → trackPageViewBeacon → the
//                       /api/analytics/events bridge below)
//   account_created   — POST /api/auth/booking-signup creates a NEW salon
//                       customer record
//   intake_started    — first booking-wizard step event of a session
//                       (the wizard IS the intake: Name/Contact/Dog/Coat/
//                       Grooming/…), via the events bridge
//   intake_completed  — the wizard reaches its Review step (all intake
//                       sections done), via the events bridge
//   booking_started   — the wizard's begin_booking event, via the bridge
//   booking_completed — a booking actually completes: applyBookingPayment's
//                       transition to CONFIRMED (deposit/full payment), or
//                       a booking created directly in CONFIRMED state via
//                       POST /api/bookings
//
// Fail-soft by construction: pgQuery/pgExec never throw, and every call
// site treats a funnel write as best-effort — a funnel row must never be
// able to break a booking, a payment, or a signup.
// ---------------------------------------------------------------------------

import { pgExec, pgQuery } from "@/lib/pg";
import { TENANT_ID } from "@/lib/crm/enterprise";

export type FunnelEventType =
  | "website_visit"
  | "account_created"
  | "intake_started"
  | "intake_completed"
  | "booking_started"
  | "booking_completed";

export interface FunnelEventInput {
  eventType: FunnelEventType;
  /** Defaults to TENANT_ID() (the storefront/booking flows are the
   *  master tenant's; admin callers may pass an explicit tenant). */
  tenantId?: string;
  customerId?: string | null;
  /** Resolved to crm_customers.id (tenant-scoped, case-insensitive) when
   *  customerId is not supplied. */
  customerEmail?: string | null;
  sessionId?: string | null;
  source?: string | null;
  landingPage?: string | null;
  metadata?: Record<string, unknown>;
  /** When true (and a sessionId is present), the event is written only
   *  if this session has no event of the same type yet — the intake
   *  stages are once-per-wizard-session by definition. */
  oncePerSession?: boolean;
}

export async function recordFunnelEvent(input: FunnelEventInput): Promise<void> {
  try {
    const tenant = input.tenantId || TENANT_ID();

    let customerId = input.customerId ?? null;
    if (!customerId && input.customerEmail) {
      const rows = await pgQuery<{ id: string }>(
        `SELECT id::text AS id FROM public.crm_customers
          WHERE tenant_id = $1 AND lower(email) = lower($2)
          ORDER BY created_at ASC LIMIT 1`,
        [tenant, input.customerEmail],
      );
      customerId = rows[0]?.id ?? null;
    }

    const metadata = JSON.stringify(input.metadata ?? {});
    const base = [
      tenant,
      input.sessionId ?? null,
      customerId,
      input.eventType,
      input.source ?? null,
      input.landingPage ?? null,
      metadata,
    ];

    if (input.oncePerSession && input.sessionId) {
      await pgExec(
        `INSERT INTO public.crm_funnel_events
           (id, tenant_id, anonymous_session_id, customer_id, event_type, occurred_at, source, landing_page, metadata)
         SELECT gen_random_uuid(), $1, $2, $3::uuid, $4, now(), $5, $6, $7::jsonb
          WHERE NOT EXISTS (
            SELECT 1 FROM public.crm_funnel_events
             WHERE tenant_id = $1 AND anonymous_session_id = $2 AND event_type = $4
          )`,
        base,
      );
    } else {
      await pgExec(
        `INSERT INTO public.crm_funnel_events
           (id, tenant_id, anonymous_session_id, customer_id, event_type, occurred_at, source, landing_page, metadata)
         VALUES (gen_random_uuid(), $1, $2, $3::uuid, $4, now(), $5, $6, $7::jsonb)`,
        base,
      );
    }
  } catch (e) {
    // pg helpers already swallow DB errors; this guards the JSON/lookup
    // path. A funnel write must never surface to the host flow.
    console.error(
      "[funnel] recordFunnelEvent failed:",
      e instanceof Error ? e.message : String(e),
    );
  }
}
