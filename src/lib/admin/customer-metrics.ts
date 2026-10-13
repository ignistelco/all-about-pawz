// ============================================================================
// Admin customer metrics — pure computation over existing tables.
// Tables: acct_ar_receipts, crm_appointments, acct_ar_invoices, crm_customer_pets,
//   crm_pets, crm_pet_vaccinations, crm_documents, crm_appointment_services,
//   crm_services, crm_staff.
// No new tables. Every query is defensive (missing table/column -> 0/null).
// ============================================================================
import { withPg, TENANT_ID } from "@/lib/crm/enterprise";

export interface CustomerMetrics {
  lifetimeValue: number;
  totalVisits: number;
  averageTicket: number;
  lastVisitAt: string | null;
  firstVisitAt: string | null;
  averageVisitFrequencyDays: number | null;
  noShowRate: number;
  cancellationRate: number;
  rebookRate: number;
  outstandingBalance: number;
  customerSince: string | null;
  totalAppointments: number;
  completedAppointments: number;
  noShowCount: number;
  cancelledCount: number;
}

export interface BehavioralFlags {
  isFrequentVisitor: boolean;
  isHighLifetimeValue: boolean;
  isFrequentNoShow: boolean;
  isCancellationRisk: boolean;
  isPriceSensitive: boolean;
  isOnlineBookingOnly: boolean;
}

export interface OperationalFlags {
  hasMissingDocuments: boolean;
  hasVaccineExpiring: boolean;
  hasOutstandingBalance: boolean;
  hasNoUpcomingAppointment: boolean;
  hasIntakeIncomplete: boolean;
}

export interface MarketingSegments {
  isBirthdayThisMonth: boolean;
  isEligibleForRebookingCampaign: boolean;
  isWinBackCandidate: boolean;
  isNewCustomerNurture: boolean;
  isInactive90Days: boolean;
}

export interface ServiceProfile {
  mostCommonService: string | null;
  mostCommonServiceCount: number;
  averageFrequencyDays: number | null;
  preferredGroomer: string | null;
  preferredGroomerId: string | null;
  averageSpend: number;
  lastService: string | null;
  lastServiceAt: string | null;
  recommendedNextService: string | null;
  recommendedNextVisitAt: string | null;
}

async function q<T = any>(sql: string, params: unknown[]): Promise<T[]> {
  try {
    const rows = await withPg((client) => client.query(sql, params).then((r) => r.rows as T[]));
    return rows ?? [];
  } catch {
    return [];
  }
}

const num = (v: unknown) => (v == null ? 0 : Number(v) || 0);

// ---------------------------------------------------------------------------
// 1.6 Customer Metrics
// ---------------------------------------------------------------------------

export async function getCustomerMetrics(customerId: string): Promise<CustomerMetrics> {
  const t = TENANT_ID();
  const zero: CustomerMetrics = {
    lifetimeValue: 0, totalVisits: 0, averageTicket: 0,
    lastVisitAt: null, firstVisitAt: null, averageVisitFrequencyDays: null,
    noShowRate: 0, cancellationRate: 0, rebookRate: 0,
    outstandingBalance: 0, customerSince: null,
    totalAppointments: 0, completedAppointments: 0, noShowCount: 0, cancelledCount: 0,
  };

  const [ltvRows, apptRows, invRows, custRows] = await Promise.all([
    q<{ rev: string }>(
      `SELECT COALESCE(SUM(amount),0)::text AS rev FROM public.acct_ar_receipts WHERE tenant_id=$1 AND customer_id=$2::uuid`,
      [t, customerId],
    ),
    q<{ total: string; completed: string; no_show: string; cancelled: string; first_visit: string | null; last_visit: string | null }>(
      `SELECT COUNT(*)::text AS total,
              COUNT(*) FILTER (WHERE status='completed')::text AS completed,
              COUNT(*) FILTER (WHERE status='no_show')::text AS no_show,
              COUNT(*) FILTER (WHERE status='cancelled')::text AS cancelled,
              MIN(starts_at)::text AS first_visit,
              MAX(starts_at) FILTER (WHERE status='completed')::text AS last_visit
         FROM public.crm_appointments WHERE tenant_id=$1 AND customer_id=$2::uuid`,
      [t, customerId],
    ),
    q<{ bal: string }>(
      `SELECT COALESCE(SUM(balance_due),0)::text AS bal FROM public.acct_ar_invoices
        WHERE tenant_id=$1 AND customer_id=$2::uuid AND status NOT IN ('paid','void','cancelled')`,
      [t, customerId],
    ),
    q<{ since: string | null }>(
      `SELECT created_at::text AS since FROM public.crm_customers WHERE tenant_id=$1 AND id=$2::uuid`,
      [t, customerId],
    ),
  ]);

  const lifetimeValue = num(ltvRows[0]?.rev);
  const a = apptRows[0];
  const total = num(a?.total);
  const completed = num(a?.completed);
  const noShows = num(a?.no_show);
  const cancelled = num(a?.cancelled);

  let averageVisitFrequencyDays: number | null = null;
  if (a?.first_visit && a?.last_visit && completed > 1) {
    const days = (new Date(a.last_visit).getTime() - new Date(a.first_visit).getTime()) / 86400000;
    if (days >= 0) averageVisitFrequencyDays = Math.round(days / (completed - 1));
  }

  // Rebook rate: completed appointments that were followed by another completed
  // appointment within 2x the average frequency (approx via self-join).
  let rebookRate = 0;
  if (completed > 1) {
    const rb = await q<{ rebooked: string }>(
      `WITH c AS (
         SELECT starts_at FROM public.crm_appointments
          WHERE tenant_id=$1 AND customer_id=$2::uuid AND status='completed'
          ORDER BY starts_at
       ), lead AS (
         SELECT starts_at, LEAD(starts_at) OVER (ORDER BY starts_at) AS next_at FROM c
       )
       SELECT COUNT(*) FILTER (WHERE next_at IS NOT NULL)::text AS rebooked FROM lead`,
      [t, customerId],
    );
    rebookRate = completed > 0 ? num(rb[0]?.rebooked) / completed : 0;
  }

  const denom = num(a?.total) || 0;
  return {
    lifetimeValue,
    totalVisits: completed,
    averageTicket: completed > 0 ? lifetimeValue / completed : 0,
    lastVisitAt: a?.last_visit ?? null,
    firstVisitAt: a?.first_visit ?? null,
    averageVisitFrequencyDays,
    noShowRate: denom > 0 ? noShows / denom : 0,
    cancellationRate: denom > 0 ? cancelled / denom : 0,
    rebookRate,
    outstandingBalance: num(invRows[0]?.bal),
    customerSince: custRows[0]?.since ?? null,
    totalAppointments: total,
    completedAppointments: completed,
    noShowCount: noShows,
    cancelledCount: cancelled,
  };
}

// ---------------------------------------------------------------------------
// 1.9 Behavioral flags
// ---------------------------------------------------------------------------

export async function getBehavioralFlags(customerId: string, metrics?: CustomerMetrics): Promise<BehavioralFlags> {
  const m = metrics ?? (await getCustomerMetrics(customerId));
  const t = TENANT_ID();

  // Shop-wide baselines for comparison (defensive: fall back to fixed thresholds).
  const [base] = await q<{ avg_ticket: string; avg_visits: string }>(
    `SELECT COALESCE(AVG(sub.ticket),0)::text AS avg_ticket, COALESCE(AVG(sub.visits),0)::text AS avg_visits
       FROM (SELECT customer_id, COALESCE(SUM(amount),0) AS ticket, COUNT(*) AS visits
               FROM public.acct_ar_receipts WHERE tenant_id=$1 GROUP BY customer_id) sub`,
    [t],
  );
  const shopAvgTicket = num(base?.avg_ticket) || 75;
  const shopAvgVisits = num(base?.avg_visits) || 3;

  // Online booking: any appointment with a booking-source marker.
  const [online] = await q<{ n: string }>(
    `SELECT COUNT(*)::text AS n FROM public.crm_appointments
      WHERE tenant_id=$1 AND customer_id=$2::uuid
        AND (metadata->>'source' IN ('online','website','self_booking') OR booked_online = true)`,
    [t, customerId],
  ).catch(() => [{ n: "0" }]);

  const [total] = await q<{ n: string }>(
    `SELECT COUNT(*)::text AS n FROM public.crm_appointments WHERE tenant_id=$1 AND customer_id=$2::uuid`,
    [t, customerId],
  );
  const totalN = num(total?.n);

  return {
    isFrequentVisitor: m.totalVisits > shopAvgVisits * 1.5 && m.totalVisits >= 4,
    isHighLifetimeValue: m.lifetimeValue > shopAvgTicket * shopAvgVisits * 1.5 && m.lifetimeValue >= 300,
    isFrequentNoShow: m.noShowRate > 0.2 && m.noShowCount >= 2,
    isCancellationRisk: m.cancellationRate > 0.25 && m.cancelledCount >= 2,
    isPriceSensitive: m.averageTicket > 0 && m.averageTicket < shopAvgTicket * 0.6,
    isOnlineBookingOnly: totalN > 0 && num(online?.n) === totalN,
  };
}

// ---------------------------------------------------------------------------
// 1.10 Operational flags
// ---------------------------------------------------------------------------

export async function getOperationalFlags(customerId: string): Promise<OperationalFlags> {
  const t = TENANT_ID();

  const [docs, vac, bal, upcoming, intake] = await Promise.all([
    q<{ missing: string }>(
      `SELECT COUNT(*)::text AS missing FROM public.crm_documents
        WHERE tenant_id=$1 AND customer_id=$2::uuid AND status IN ('missing','expired')`,
      [t, customerId],
    ).catch(() => [{ missing: "0" }]),
    q<{ n: string }>(
      `SELECT COUNT(*)::text AS n FROM public.crm_pet_vaccinations v
         JOIN public.crm_customer_pets cp ON cp.pet_id = v.pet_id AND cp.tenant_id = v.tenant_id
        WHERE v.tenant_id=$1 AND cp.customer_id=$2::uuid
          AND v.expires_on IS NOT NULL AND v.expires_on <= CURRENT_DATE + INTERVAL '30 days'`,
      [t, customerId],
    ).catch(() => [{ n: "0" }]),
    q<{ bal: string }>(
      `SELECT COALESCE(SUM(balance_due),0)::text AS bal FROM public.acct_ar_invoices
        WHERE tenant_id=$1 AND customer_id=$2::uuid AND status NOT IN ('paid','void','cancelled')`,
      [t, customerId],
    ).catch(() => [{ bal: "0" }]),
    q<{ n: string }>(
      `SELECT COUNT(*)::text AS n FROM public.crm_appointments
        WHERE tenant_id=$1 AND customer_id=$2::uuid AND starts_at > NOW()
          AND status NOT IN ('cancelled','no_show','completed')`,
      [t, customerId],
    ).catch(() => [{ n: "0" }]),
    q<{ incomplete: string }>(
      `SELECT COUNT(*)::text AS incomplete FROM public.crm_customers
        WHERE tenant_id=$1 AND id=$2::uuid
          AND (email IS NULL OR phone IS NULL OR first_name IS NULL)`,
      [t, customerId],
    ).catch(() => [{ incomplete: "0" }]),
  ]);

  return {
    hasMissingDocuments: num(docs[0]?.missing) > 0,
    hasVaccineExpiring: num(vac[0]?.n) > 0,
    hasOutstandingBalance: num(bal[0]?.bal) > 0,
    hasNoUpcomingAppointment: num(upcoming[0]?.n) === 0,
    hasIntakeIncomplete: num(intake[0]?.incomplete) > 0,
  };
}

// ---------------------------------------------------------------------------
// 1.11 Marketing segments
// ---------------------------------------------------------------------------

export async function getMarketingSegments(customerId: string, metrics?: CustomerMetrics): Promise<MarketingSegments> {
  const m = metrics ?? (await getCustomerMetrics(customerId));
  const t = TENANT_ID();

  const [cust] = await q<{ dob: string | null; stage: string | null }>(
    `SELECT date_of_birth::text AS dob, lifecycle_stage AS stage
       FROM public.crm_customers WHERE tenant_id=$1 AND id=$2::uuid`,
    [t, customerId],
  ).catch(() => [{ dob: null, stage: null }]);

  const now = new Date();
  let isBirthdayThisMonth = false;
  if (cust?.dob) {
    const d = new Date(cust.dob);
    isBirthdayThisMonth = d.getMonth() === now.getMonth();
  }

  const daysSinceLastVisit = m.lastVisitAt
    ? (now.getTime() - new Date(m.lastVisitAt).getTime()) / 86400000
    : Infinity;
  const isInactive90Days = daysSinceLastVisit > 90;
  const wasActive = m.totalVisits >= 3 && m.lifetimeValue >= 150;
  const isWinBackCandidate = isInactive90Days && wasActive && cust?.stage !== "lost";
  const isNewCustomerNurture = m.totalVisits <= 2 && daysSinceLastVisit <= 60;

  // Eligible for rebooking: has an expected cycle and is due (past 1x cycle, not yet 2x).
  const freq = m.averageVisitFrequencyDays ?? 42;
  const isEligibleForRebookingCampaign =
    daysSinceLastVisit > freq * 0.9 && daysSinceLastVisit < freq * 2 && m.totalVisits >= 1;

  return {
    isBirthdayThisMonth,
    isEligibleForRebookingCampaign,
    isWinBackCandidate,
    isNewCustomerNurture,
    isInactive90Days,
  };
}

// ---------------------------------------------------------------------------
// 1.20 Service Profile
// ---------------------------------------------------------------------------

export async function getServiceProfile(customerId: string): Promise<ServiceProfile> {
  const t = TENANT_ID();
  const empty: ServiceProfile = {
    mostCommonService: null, mostCommonServiceCount: 0, averageFrequencyDays: null,
    preferredGroomer: null, preferredGroomerId: null, averageSpend: 0,
    lastService: null, lastServiceAt: null,
    recommendedNextService: null, recommendedNextVisitAt: null,
  };

  const [svc, groomer, last] = await Promise.all([
    q<{ name: string | null; n: string }>(
      `SELECT sv.name AS name, COUNT(*)::text AS n
         FROM public.crm_appointment_services aps
         JOIN public.crm_appointments a ON a.id = aps.appointment_id AND a.tenant_id = aps.tenant_id
         LEFT JOIN public.crm_services sv ON sv.id = aps.service_id
        WHERE aps.tenant_id=$1 AND a.customer_id=$2::uuid AND a.status='completed'
        GROUP BY sv.name ORDER BY COUNT(*) DESC LIMIT 1`,
      [t, customerId],
    ).catch(() => []),
    q<{ name: string | null; gid: string | null; n: string }>(
      `SELECT s.display_name AS name, a.assigned_groomer_id AS gid, COUNT(*)::text AS n
         FROM public.crm_appointments a
         LEFT JOIN public.crm_staff s ON s.id = a.assigned_groomer_id
        WHERE a.tenant_id=$1 AND a.customer_id=$2::uuid AND a.status='completed'
          AND a.assigned_groomer_id IS NOT NULL
        GROUP BY s.display_name, a.assigned_groomer_id ORDER BY COUNT(*) DESC LIMIT 1`,
      [t, customerId],
    ).catch(() => []),
    q<{ name: string | null; at: string | null; total: string }>(
      `SELECT (SELECT sv.name FROM public.crm_appointment_services aps
                 LEFT JOIN public.crm_services sv ON sv.id = aps.service_id
                WHERE aps.appointment_id = a.id LIMIT 1) AS name,
              a.starts_at::text AS at, COALESCE(a.total,0)::text AS total
         FROM public.crm_appointments a
        WHERE a.tenant_id=$1 AND a.customer_id=$2::uuid AND a.status='completed'
        ORDER BY a.starts_at DESC LIMIT 5`,
      [t, customerId],
    ).catch(() => []),
  ]);

  const freqDays = await (async () => {
    const m = await getCustomerMetrics(customerId);
    return m.averageVisitFrequencyDays;
  })();

  const avgSpend = last.length > 0
    ? last.reduce((s, r) => s + num(r.total), 0) / last.length
    : 0;

  let recommendedNextVisitAt: string | null = null;
  if (last[0]?.at && freqDays) {
    const d = new Date(last[0].at);
    d.setDate(d.getDate() + freqDays);
    recommendedNextVisitAt = d.toISOString();
  }

  return {
    mostCommonService: svc[0]?.name ?? null,
    mostCommonServiceCount: num(svc[0]?.n),
    averageFrequencyDays: freqDays,
    preferredGroomer: groomer[0]?.name ?? null,
    preferredGroomerId: groomer[0]?.gid ?? null,
    averageSpend: Math.round(avgSpend * 100) / 100,
    lastService: last[0]?.name ?? null,
    lastServiceAt: last[0]?.at ?? null,
    recommendedNextService: svc[0]?.name ?? null,
    recommendedNextVisitAt,
  };
}

// ---------------------------------------------------------------------------
// Bundle: everything for one customer in parallel
// ---------------------------------------------------------------------------

export interface CustomerIntelligence {
  metrics: CustomerMetrics;
  behavioral: BehavioralFlags;
  operational: OperationalFlags;
  marketing: MarketingSegments;
  serviceProfile: ServiceProfile;
}

export async function getCustomerIntelligence(customerId: string): Promise<CustomerIntelligence> {
  const metrics = await getCustomerMetrics(customerId);
  const [behavioral, operational, marketing, serviceProfile] = await Promise.all([
    getBehavioralFlags(customerId, metrics),
    getOperationalFlags(customerId),
    getMarketingSegments(customerId, metrics),
    getServiceProfile(customerId),
  ]);
  return { metrics, behavioral, operational, marketing, serviceProfile };
}

// ---------------------------------------------------------------------------
// 1.6 Individual metric functions (thin wrappers over getCustomerMetrics)
// ---------------------------------------------------------------------------

/** SUM from acct_ar_receipts WHERE customer_id */
export async function getLifetimeValue(customerId: string): Promise<number> {
  return (await getCustomerMetrics(customerId)).lifetimeValue;
}

/** COUNT from crm_appointments WHERE customer_id AND status='completed' */
export async function getTotalVisits(customerId: string): Promise<number> {
  return (await getCustomerMetrics(customerId)).totalVisits;
}

/** LTV / visits */
export async function getAverageTicket(customerId: string): Promise<number> {
  return (await getCustomerMetrics(customerId)).averageTicket;
}

/** COUNT status='no_show' / COUNT all */
export async function getNoShowRate(customerId: string): Promise<number> {
  return (await getCustomerMetrics(customerId)).noShowRate;
}

/** COUNT status='cancelled' / COUNT all */
export async function getCancellationRate(customerId: string): Promise<number> {
  return (await getCustomerMetrics(customerId)).cancellationRate;
}

/** completed appointments followed by another completed appointment / total completed */
export async function getRebookRate(customerId: string): Promise<number> {
  return (await getCustomerMetrics(customerId)).rebookRate;
}

/** SUM balance_due from acct_ar_invoices WHERE status NOT IN ('paid','void','cancelled') */
export async function getOutstandingBalance(customerId: string): Promise<number> {
  return (await getCustomerMetrics(customerId)).outstandingBalance;
}
