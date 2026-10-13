// ---------------------------------------------------------------------------
// Abandoned-booking lead capture — the UNPAID fork of the deposit
// lifecycle (Sunny ruling, 2026-10-13).
//
// A booking abandoned with its deposit PAID resolves through the
// deposit machinery (fee application / refund / customer credit —
// booking-fees.ts + deposit-reconcile.ts). A booking abandoned with
// the deposit NOT paid has no money to resolve; what it has is a
// person — name, email, pet, and the service + slot they wanted.
// Those captured details move into the CRM as a workable lead for the
// occasional, SOFT follow-up track (the abandoned-booking recovery
// email; winback / campaign audiences) instead of dying with the
// session.
//
// Dedupe is absolute: one CRM record per email per tenant (the CRM
// already carries duplicates Sunny has flagged — never mint another).
// An existing customer/lead is ENRICHED with the abandonment context
// as a system note; its lifecycle stage and communication preferences
// are never downgraded or overridden here — the send paths honor the
// record's SA-144 opt-in flags.
// ---------------------------------------------------------------------------

import { pgQuery, pgExec } from "@/lib/pg";
import { TENANT_ID } from "@/lib/crm/enterprise";

export interface AbandonedLeadResult {
  customerId: string;
  created: boolean;
  noteAdded: boolean;
}

export async function captureAbandonedBookingLead(args: {
  booking: {
    id?: string | null;
    email?: string | null;
    ownerName?: string | null;
    dogName?: string | null;
    service?: string | null;
    date?: string | null;
    time?: string | null;
    phone?: string | null;
    /** The shop `customers` row id, when the booking carries one. */
    customerId?: string | null;
  };
  tenantId?: string;
}): Promise<AbandonedLeadResult | null> {
  const b = args.booking;
  const email = String(b.email || "").trim().toLowerCase();
  if (!email) return null;
  const tenantId = args.tenantId || TENANT_ID();

  // Dedupe on email within the tenant — the earliest record is the
  // record; later abandonments enrich it, never duplicate it.
  const existing = await pgQuery<{ id: string }>(
    `SELECT id FROM public.crm_customers
      WHERE tenant_id = $1 AND lower(email) = $2
      ORDER BY created_at ASC LIMIT 1`,
    [tenantId, email],
  );

  let customerId = existing[0]?.id ?? null;
  let created = false;
  if (!customerId) {
    const src = await pgQuery<{ id: string }>(
      `SELECT id FROM public.crm_lead_sources WHERE tenant_id = $1 AND name = 'Website' LIMIT 1`,
      [tenantId],
    ).catch(() => [] as { id: string }[]);
    const nameParts = String(b.ownerName || "").trim().split(/\s+/).filter(Boolean);
    const rows = await pgQuery<{ id: string }>(
      `INSERT INTO public.crm_customers
         (id, tenant_id, customer_type, first_name, last_name, email, phone,
          lifecycle_stage, lifecycle_status, country, source_customer_id, lead_source_id)
       VALUES (gen_random_uuid(), $1, 'individual', $2, $3, $4, $5,
               'new_lead', 'healthy', 'US', $6, $7)
       RETURNING id`,
      [
        tenantId,
        nameParts[0] || "",
        nameParts.slice(1).join(" "),
        email,
        b.phone || null,
        b.customerId || null,
        src[0]?.id ?? null,
      ],
    );
    customerId = rows[0]?.id ?? null;
    created = !!customerId;
  }
  if (!customerId) return null;

  // Enrichment — the abandonment context, once per booking.
  const tag = `abandoned-booking:${b.id || email}`;
  const prior = await pgQuery<{ id: string }>(
    `SELECT id FROM public.crm_notes
      WHERE tenant_id = $1 AND customer_id = $2 AND body LIKE $3 LIMIT 1`,
    [tenantId, customerId, `%[${tag}]%`],
  ).catch(() => [] as { id: string }[]);

  let noteAdded = false;
  if (prior.length === 0) {
    const wanted = [
      b.service || "a grooming appointment",
      b.dogName ? `for ${b.dogName}` : "",
      b.date ? `on ${b.date}` : "",
      b.time ? `at ${b.time}` : "",
    ].filter(Boolean).join(" ");
    await pgExec(
      `INSERT INTO public.crm_notes
         (id, tenant_id, customer_id, note_type, body, is_pinned, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $2, 'system', $3, false, now(), now())`,
      [
        tenantId,
        customerId,
        `Abandoned a booking before paying the deposit — wanted ${wanted}. Captured for the occasional soft follow-up track; honor this record's communication preferences. [${tag}]`,
      ],
    );
    noteAdded = true;
  }

  return { customerId, created, noteAdded };
}
