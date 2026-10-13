/**
 * Service Profile — per-customer service analytics (1.20)
 * Pure computation over existing tables. No new tables. Defensive: missing data → null/0, never crash.
 */

import { createClient } from "@supabase/supabase-js";

const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

function sb() {
  if (!SB_URL || !SB_KEY) return null;
  return createClient(SB_URL, SB_KEY);
}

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

function mode<T>(arr: T[]): T | null {
  if (!arr.length) return null;
  const counts = new Map<T, number>();
  for (const v of arr) counts.set(v, (counts.get(v) || 0) + 1);
  let best: T | null = null;
  let bestCount = 0;
  for (const [v, c] of counts) {
    if (c > bestCount) { bestCount = c; best = v; }
  }
  return best;
}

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

  const client = sb();
  if (!client || !customerId) return empty;

  try {
    let q = client
      .from("crm_appointments")
      .select("id, service_id, service_name, groomer_id, staff_name, start_at, total, status")
      .eq("customer_id", customerId)
      .in("status", ["completed", "Completed"])
      .order("start_at", { ascending: true });

    if (tenantId) q = q.eq("tenant_id", tenantId);

    const { data, error } = await q;
    if (error || !data || !data.length) return empty;

    const appts = data as any[];
    empty.totalCompletedAppointments = appts.length;

    // Most common service
    const serviceIds = appts.map((a) => a.service_id).filter(Boolean);
    const topServiceId = mode(serviceIds);
    empty.mostCommonServiceId = topServiceId;
    if (topServiceId) {
      const svc = appts.find((a) => a.service_id === topServiceId);
      empty.mostCommonService = svc?.service_name || null;
    }

    // Average frequency (days between completed appointments)
    if (appts.length >= 2) {
      const dates = appts.map((a) => new Date(a.start_at).getTime()).filter((t) => !isNaN(t)).sort((a, b) => a - b);
      if (dates.length >= 2) {
        const gaps: number[] = [];
        for (let i = 1; i < dates.length; i++) {
          gaps.push((dates[i] - dates[i - 1]) / (1000 * 60 * 60 * 24));
        }
        empty.averageFrequencyDays = Math.round(gaps.reduce((s, g) => s + g, 0) / gaps.length);
      }
    }

    // Preferred groomer
    const groomerIds = appts.map((a) => a.groomer_id).filter(Boolean);
    const topGroomerId = mode(groomerIds);
    empty.preferredGroomerId = topGroomerId;
    if (topGroomerId) {
      const g = appts.find((a) => a.groomer_id === topGroomerId);
      empty.preferredGroomer = g?.staff_name || null;
    }

    // Average spend
    const totals = appts.map((a) => parseFloat(String(a.total || 0))).filter((t) => t > 0);
    if (totals.length) {
      empty.averageSpend = Math.round((totals.reduce((s, t) => s + t, 0) / totals.length) * 100) / 100;
    }

    // Last service
    const sorted = [...appts].sort((a, b) => new Date(b.start_at).getTime() - new Date(a.start_at).getTime());
    const last = sorted[0];
    if (last) {
      empty.lastService = last.service_name || null;
      empty.lastServiceDate = last.start_at || null;
    }

    // Recommended next service + visit date
    empty.recommendedNextService = empty.mostCommonService;
    if (empty.lastServiceDate && empty.averageFrequencyDays) {
      const next = new Date(empty.lastServiceDate);
      next.setDate(next.getDate() + empty.averageFrequencyDays);
      empty.recommendedNextVisitAt = next.toISOString();
    }

    return empty;
  } catch {
    return empty;
  }
}
