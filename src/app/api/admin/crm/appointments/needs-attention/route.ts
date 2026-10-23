import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { pgQuery } from "@/lib/pg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/crm/appointments/needs-attention — B.1.5.3 Needs Attention.
// Every row is DERIVED from a real signal on a real appointment — nothing
// is fabricated and there is no issue store to drift out of sync:
//   1. Unpaid balance — computed total − amount_paid > 0 on an appointment
//      that is completed or whose start time has passed. (The stored
//      outstanding_amount column is NOT trusted: live rows carry 0 there
//      while amount_paid is also 0.)
//   2. Missing / unsigned documents — the customer has a pending row in
//      the crm_unsigned_documents view.
//   3. Vaccine expiring — a pet on the appointment has a vaccination in
//      crm_pet_vaccinations expiring within 30 days (or already expired).
//   4. No-show history — the customer has a prior no_show appointment.
//   5. Follow-up tasks — OPEN crm_tasks rows of type follow_up written by
//      the appointments follow_up action (audit §1.4.6i), surfaced when
//      due within 7 days (or overdue). This is the read leg that makes
//      the task store a queue instead of a write-only table.
// Window: appointments from 30 days ago forward that are not cancelled /
// no-show themselves. Honest empty list when no signal fires.
export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("appointments", "read");
  if (gate) return gate;
  const tenant = resolveTenantId(req);
  try {
    const rows = await pgQuery<{
      appointment_id: string;
      appointment_number: string | null;
      starts_at: string;
      status: string;
      customer_id: string;
      customer_name: string | null;
      priority: string;
      issue: string;
      recommendation: string;
      due_by: string;
    }>(
      `SELECT * FROM (
         SELECT a.id::text AS appointment_id, a.appointment_number, a.starts_at,
                a.status, a.customer_id::text AS customer_id,
                NULLIF(trim(COALESCE(c.first_name, '') || ' ' || COALESCE(c.last_name, '')), '') AS customer_name,
                'High' AS priority,
                'Unpaid balance of $' || trim(to_char((a.total - a.amount_paid), 'FM999999990.00')) AS issue,
                'Take payment at the counter or send a payment reminder' AS recommendation,
                a.starts_at AS due_by, 1 AS rank
           FROM public.crm_appointments a
           JOIN public.crm_customers c ON c.id = a.customer_id AND c.tenant_id = a.tenant_id
          WHERE a.tenant_id = $1
            AND a.status NOT IN ('cancelled', 'no_show')
            AND a.starts_at >= now() - interval '30 days'
            AND (a.total - a.amount_paid) > 0
            AND (a.status = 'completed' OR a.starts_at <= now())
         UNION ALL
         SELECT a.id::text, a.appointment_number, a.starts_at, a.status, a.customer_id::text,
                NULLIF(trim(COALESCE(c.first_name, '') || ' ' || COALESCE(c.last_name, '')), ''),
                'Medium',
                'Unsigned document: ' || u.name,
                'Send the document for signature or collect it at check-in',
                a.starts_at, 2
           FROM public.crm_appointments a
           JOIN public.crm_customers c ON c.id = a.customer_id AND c.tenant_id = a.tenant_id
           JOIN public.crm_unsigned_documents u ON u.customer_id = a.customer_id AND u.tenant_id = a.tenant_id AND u.status = 'pending'
          WHERE a.tenant_id = $1
            AND a.status NOT IN ('cancelled', 'no_show', 'completed')
            AND a.starts_at >= now() - interval '30 days'
         UNION ALL
         SELECT a.id::text, a.appointment_number, a.starts_at, a.status, a.customer_id::text,
                NULLIF(trim(COALESCE(c.first_name, '') || ' ' || COALESCE(c.last_name, '')), ''),
                CASE WHEN v.expires_on < CURRENT_DATE THEN 'High' ELSE 'Medium' END,
                'Vaccination ' || CASE WHEN v.expires_on < CURRENT_DATE THEN 'expired ' ELSE 'expires ' END || to_char(v.expires_on, 'Mon DD, YYYY') || ' for ' || p.name,
                'Request the updated vaccination record before the visit',
                v.expires_on::timestamptz, 3
           FROM public.crm_appointments a
           JOIN public.crm_customers c ON c.id = a.customer_id AND c.tenant_id = a.tenant_id
           JOIN public.crm_appointment_pets ap ON ap.appointment_id = a.id
           JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
           JOIN public.crm_pet_vaccinations v ON v.pet_id = p.id AND v.tenant_id = a.tenant_id
          WHERE a.tenant_id = $1
            AND a.status NOT IN ('cancelled', 'no_show', 'completed')
            AND a.starts_at >= now() - interval '30 days'
            AND v.expires_on <= CURRENT_DATE + 30
         UNION ALL
         SELECT a.id::text, a.appointment_number, a.starts_at, a.status, a.customer_id::text,
                NULLIF(trim(COALESCE(c.first_name, '') || ' ' || COALESCE(c.last_name, '')), ''),
                'Medium',
                'Customer has ' || ns.cnt || ' prior no-show' || CASE WHEN ns.cnt > 1 THEN 's' ELSE '' END,
                'Confirm the appointment and collect the deposit before the visit',
                a.starts_at, 4
           FROM public.crm_appointments a
           JOIN public.crm_customers c ON c.id = a.customer_id AND c.tenant_id = a.tenant_id
           JOIN LATERAL (
             SELECT count(*) AS cnt FROM public.crm_appointments x
              WHERE x.tenant_id = a.tenant_id AND x.customer_id = a.customer_id
                AND x.status = 'no_show' AND x.id <> a.id
           ) ns ON ns.cnt > 0
          WHERE a.tenant_id = $1
            AND a.status NOT IN ('cancelled', 'no_show', 'completed')
            AND a.starts_at >= now()
         UNION ALL
         SELECT a.id::text, a.appointment_number, a.starts_at, a.status, a.customer_id::text,
                NULLIF(trim(COALESCE(c.first_name, '') || ' ' || COALESCE(c.last_name, '')), ''),
                CASE WHEN t.due_at <= now() THEN 'High' ELSE 'Medium' END,
                'Follow-up due: ' || COALESCE(NULLIF(t.description, ''), t.title),
                'Work the follow-up task (Tasks) — complete it or snooze it there',
                t.due_at, 5
           FROM public.crm_tasks t
           JOIN public.crm_appointments a ON a.id = t.appointment_id AND a.tenant_id = t.tenant_id
           JOIN public.crm_customers c ON c.id = a.customer_id AND c.tenant_id = a.tenant_id
          WHERE t.tenant_id = $1
            AND t.task_type = 'follow_up'
            AND t.status IN ('open', 'in_progress')
            AND t.due_at <= now() + interval '7 days'
       ) s
       ORDER BY rank, due_by ASC
       LIMIT 100`,
      [tenant],
    );
    return NextResponse.json({ data: rows, items: rows, total: rows.length });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to derive needs-attention rows" }, { status: 500 });
  }
}
