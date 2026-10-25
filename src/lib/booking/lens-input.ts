// ---------------------------------------------------------------------------
// Lens input fetcher (M2) — one commitment row with everything a lens
// projection needs, from live tables only (never schema.sql, never the
// DOCX's column guesses):
//   crm_appointments      the commitment itself (M4 machine row)
//   crm_appointment_pets + crm_pets
//                         pet names / breed / coat_type / handling facts
//                         (special_handling + medical_alert are booleans
//                         live, so they contribute flag words; the text
//                         comes from permanent_alert / handling_notes /
//                         behavioral_notes / medical_notes)
//   crm_locations         location name
//   crm_appointment_status_history
//                         the audit trail (from/to/changed_at/changed_by)
//   crm_appointments (same customer, other ids)
//                         the customer's other visits
//   crm_appointments (same customer, no_show this month)
//                         the manager no-show count
// Margin/cost and provider pay have no live per-commitment source, and
// card last-4 has no stored column live — those project as null for the
// audiences allowed to see them (see lenses.ts); nothing is invented.
// ---------------------------------------------------------------------------
import { withPg } from "@/lib/crm/enterprise";
import type { CommitmentLensInput } from "./lenses";

export async function fetchCommitmentLensInput(
  appointmentId: string,
  tenantId?: string | null,
): Promise<CommitmentLensInput | null> {
  return withPg(async (client) => {
    const a = await client.query(
      `SELECT a.id::text, a.status, a.starts_at, a.ends_at, a.checked_in_at,
              a.customer_id::text, a.tenant_id::text, a.total, a.amount_paid,
              a.outstanding_amount, a.internal_notes, a.customer_notes,
              (SELECT l.name FROM public.crm_locations l WHERE l.id = a.location_id) AS location_name,
              (SELECT string_agg(p.name, ', ') FROM public.crm_appointment_pets ap
                 JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
                WHERE ap.appointment_id = a.id) AS pet_names,
              (SELECT p.breed FROM public.crm_appointment_pets ap
                 JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
                WHERE ap.appointment_id = a.id
                ORDER BY ap.sequence_no NULLS LAST LIMIT 1) AS pet_breed,
              (SELECT p.coat_type FROM public.crm_appointment_pets ap
                 JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
                WHERE ap.appointment_id = a.id
                ORDER BY ap.sequence_no NULLS LAST LIMIT 1) AS pet_coat,
              (SELECT NULLIF(concat_ws(' · ',
                 CASE WHEN p.special_handling THEN 'Special handling requested' ELSE NULL END,
                 CASE WHEN p.medical_alert THEN 'Medical alert on file' ELSE NULL END,
                 NULLIF(trim(COALESCE(p.permanent_alert, '')), ''),
                 NULLIF(trim(COALESCE(p.handling_notes, '')), ''),
                 NULLIF(trim(COALESCE(p.behavioral_notes, '')), ''),
                 NULLIF(trim(COALESCE(p.medical_notes, '')), '')), '')
                 FROM public.crm_appointment_pets ap
                 JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
                WHERE ap.appointment_id = a.id
                ORDER BY ap.sequence_no NULLS LAST LIMIT 1) AS handling_alert
         FROM public.crm_appointments a
        WHERE a.id = $1::uuid ${tenantId ? "AND a.tenant_id = $2::uuid" : ""}`,
      tenantId ? [appointmentId, tenantId] : [appointmentId],
    );
    const row = a.rows[0];
    if (!row) return null;
    const [history, others, noShows] = await Promise.all([
      client.query(
        `SELECT from_status, to_status, changed_at, changed_by::text
           FROM public.crm_appointment_status_history
          WHERE appointment_id = $1::uuid
          ORDER BY changed_at ASC NULLS LAST`,
        [appointmentId],
      ),
      client.query(
        `SELECT id::text, starts_at, status
           FROM public.crm_appointments
          WHERE customer_id = $1::uuid AND tenant_id = $2::uuid AND id <> $3::uuid
          ORDER BY starts_at DESC NULLS LAST LIMIT 20`,
        [row.customer_id, row.tenant_id, appointmentId],
      ),
      client.query(
        `SELECT COUNT(*)::int AS n
           FROM public.crm_appointments
          WHERE customer_id = $1::uuid AND tenant_id = $2::uuid
            AND status = 'no_show'
            AND date_trunc('month', starts_at) = date_trunc('month', now())`,
        [row.customer_id, row.tenant_id],
      ),
    ]);
    return {
      id: row.id,
      rawState: row.status,
      startsAt: row.starts_at ? String(row.starts_at) : null,
      endsAt: row.ends_at ? String(row.ends_at) : null,
      checkedInAt: row.checked_in_at ? String(row.checked_in_at) : null,
      locationName: row.location_name ?? null,
      petNames: row.pet_names ?? null,
      petBreed: row.pet_breed ?? null,
      petCoat: row.pet_coat ?? null,
      handlingAlert: row.handling_alert ?? null,
      priceTotal: row.total != null ? Number(row.total) : null,
      pricePaid: row.amount_paid != null ? Number(row.amount_paid) : null,
      priceBalance: row.outstanding_amount != null ? Number(row.outstanding_amount) : null,
      internalNotes: row.internal_notes ?? null,
      auditTrail: history.rows.map((h: any) => ({
        from: h.from_status ?? null,
        to: h.to_status ?? null,
        at: h.changed_at ? String(h.changed_at) : null,
        by: h.changed_by ?? null,
      })),
      otherVisits: others.rows.map((o: any) => ({
        id: o.id,
        startsAt: o.starts_at ? String(o.starts_at) : null,
        state: String(o.status),
      })),
      noShowCountThisMonth: Number(noShows.rows[0]?.n || 0),
    } satisfies CommitmentLensInput;
  });
}
