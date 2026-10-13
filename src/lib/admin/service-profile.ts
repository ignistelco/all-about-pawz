/**
 * Service Profile — per-customer service analytics (Master Tree 1.20).
 *
 * Pure computation over existing tables. No new tables. Defensive:
 * missing data → null/0, never crash.
 *
 * REWRITE (2026-10-13, B.1.20 execution): the previous version queried
 * crm_appointments through the Supabase client selecting columns that do
 * not exist on the table (service_id, service_name, groomer_id,
 * staff_name, start_at) — PostgREST errored on every call and the route
 * returned an all-null profile for every customer, forever. The real
 * schema (verified live): services live on crm_appointment_services
 * (joined to crm_services), the groomer is crm_appointments
 * .assigned_groomer_id (joined to crm_staff), the timestamp is
 * starts_at, and the appointment total is crm_appointments.total. The
 * SQL shapes below are the same ones customer-metrics.ts uses and were
 * hand-checked against raw appointment rows.
 */

import { pgQuery } from "@/lib/pg";
import { TENANT_ID } from "@/lib/crm/enterprise";

export interface ServiceProfile {
  mostCommonService: string | null;
  mostCommonServiceId: string | null;
  averageFrequencyDays: number | null;
  preferredGroomer: string | null;
  preferredGroomerId: string | null;
  averageSpend: number | null;
  lastService: string | null;
  lastServiceDate: string | null;
  recommendedNextService: string | null;
  recommendedNextVisitAt: string | null;
  totalCompletedAppointments: number;
}

const num = (v: unknown) => (v == null ? 0 : Number(v) || 0);

export async function getServiceProfile(customerId: string, tenantId?: string): Promise<ServiceProfile> {
  const empty: ServiceProfile = {
    mostCommonService: null,
    mostCommonServiceId: null,
    averageFrequencyDays: null,
    preferredGroomer: null,
    preferredGroomerId: null,
    averageSpend: null,
    lastService: null,
    lastServiceDate: null,
    recommendedNextService: null,
    recommendedNextVisitAt: null,
    totalCompletedAppointments: 0,
  };

  if (!customerId) return empty;
  const t = tenantId || TENANT_ID();

  const [svc, groomer, last, agg] = await Promise.all([
    pgQuery<{ name: string | null; sid: string | null; n: string }>(
      `SELECT sv.name AS name, aps.service_id::text AS sid, COUNT(*)::text AS n
         FROM public.crm_appointment_services aps
         JOIN public.crm_appointments a ON a.id = aps.appointment_id AND a.tenant_id = aps.tenant_id
         LEFT JOIN public.crm_services sv ON sv.id = aps.service_id
        WHERE aps.tenant_id = $1 AND a.customer_id = $2::uuid AND a.status = 'completed'
        GROUP BY sv.name, aps.service_id ORDER BY COUNT(*) DESC LIMIT 1`,
      [t, customerId],
    ).catch(() => []),
    pgQuery<{ name: string | null; gid: string | null; n: string }>(
      `SELECT s.display_name AS name, a.assigned_groomer_id::text AS gid, COUNT(*)::text AS n
         FROM public.crm_appointments a
         LEFT JOIN public.crm_staff s ON s.id = a.assigned_groomer_id
        WHERE a.tenant_id = $1 AND a.customer_id = $2::uuid AND a.status = 'completed'
          AND a.assigned_groomer_id IS NOT NULL
        GROUP BY s.display_name, a.assigned_groomer_id ORDER BY COUNT(*) DESC LIMIT 1`,
      [t, customerId],
    ).catch(() => []),
    pgQuery<{ name: string | null; at: string | null }>(
      `SELECT (SELECT sv.name FROM public.crm_appointment_services aps
                 LEFT JOIN public.crm_services sv ON sv.id = aps.service_id
                WHERE aps.appointment_id = a.id LIMIT 1) AS name,
              a.starts_at::text AS at
         FROM public.crm_appointments a
        WHERE a.tenant_id = $1 AND a.customer_id = $2::uuid AND a.status = 'completed'
        ORDER BY a.starts_at DESC LIMIT 1`,
      [t, customerId],
    ).catch(() => []),
    pgQuery<{ completed: string; avg_total: string | null; first_at: string | null; last_at: string | null }>(
      `SELECT COUNT(*)::text AS completed,
              AVG(total)::text AS avg_total,
              MIN(starts_at)::text AS first_at,
              MAX(starts_at)::text AS last_at
         FROM public.crm_appointments
        WHERE tenant_id = $1 AND customer_id = $2::uuid AND status = 'completed'`,
      [t, customerId],
    ).catch(() => []),
  ]);

  const completed = num(agg[0]?.completed);
  if (completed === 0) return empty;

  const profile: ServiceProfile = { ...empty, totalCompletedAppointments: completed };

  profile.mostCommonService = svc[0]?.name ?? null;
  profile.mostCommonServiceId = svc[0]?.sid ?? null;
  profile.preferredGroomer = groomer[0]?.name ?? null;
  profile.preferredGroomerId = groomer[0]?.gid ?? null;
  profile.averageSpend = agg[0]?.avg_total != null ? Math.round(num(agg[0].avg_total) * 100) / 100 : null;
  profile.lastService = last[0]?.name ?? null;
  profile.lastServiceDate = last[0]?.at ?? null;

  // Average frequency: span between first and last completed visit
  // divided by the gaps between them (same formula as getCustomerMetrics).
  if (completed > 1 && agg[0]?.first_at && agg[0]?.last_at) {
    const days = (new Date(agg[0].last_at).getTime() - new Date(agg[0].first_at).getTime()) / 86400000;
    if (days >= 0) profile.averageFrequencyDays = Math.round(days / (completed - 1));
  }

  // Recommended next service = the computed most-common service; the
  // next-visit date = last visit + average frequency. Nothing invented:
  // with no frequency there is no date.
  profile.recommendedNextService = profile.mostCommonService;
  if (profile.lastServiceDate && profile.averageFrequencyDays) {
    const next = new Date(profile.lastServiceDate);
    next.setDate(next.getDate() + profile.averageFrequencyDays);
    profile.recommendedNextVisitAt = next.toISOString();
  }

  return profile;
}
