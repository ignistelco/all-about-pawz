import type pg from "pg"

// ============================================================================
// Telemedicine §20.7 MARKETPLACE HEALTH & PARTNER ANALYTICS — an
// honest admin read of the telemed marketplace's real state.
//
// The tree (§20, verbatim): "20.7 Marketplace health & partner
// analytics ⚡ M7,M14 P2". The M7 tag seats it admin-side (the data
// graph's analytics fan-out reads the portals from Admin); the gate is
// the §11 admin idiom, requireModuleApi("telemed", "read").
//
// CENSUS (firsthand, 2026-10-14 — foreground catalog reads + live
// counts on this lineage):
//
// * What EXISTS to measure is the designed telemed data layer, and
//   it is mostly empty because the marketplace has not launched:
//   vet_referrals (the §5 directory — 69 rows, the platform's real
//   supply surface today), state_vcpr_rules (51 rows of reference
//   data), triage_sessions (32 rows from Pawzsly tele-triage), and
//   the partner-application stores (0). The clinical activity stores
//   (consultation_sessions, prescriptions, telemed_referrals,
//   telemed_insurance_claims), the bookable roster (veterinarians),
//   and the partner record (pharmacy_profiles) all stand at 0.
// * NO designed "health score", KPI definition, or analytics rollup
//   store exists for telemed (cf. the seller side, where the KPI
//   stores likewise stand undefined). A composite score computed
//   here would be an invented metric — fiction. This read therefore
//   reports COUNTS OF DESIGNED STORES ONLY, each section naming its
//   source store on the shape, zeros stated as zeros.
// * "Partner analytics" beyond these counts (per-partner funnels,
//   conversion, revenue) has no designed store and no non-money data
//   source today; revenue analytics ride the money sections (§17)
//   when they build. Named, not synthesized.
//
// Every statement is tenant-scoped except state_vcpr_rules, which is
// tenant-less reference data (its column list carries no tenant_id —
// read firsthand). Read-only: this module writes nothing and appends
// no audit row (an aggregate platform read materializes no patient's
// record — audit.ts's THE LINE).
// ============================================================================

export interface HealthCount {
  key: string
  count: number
}

export interface TelemedPlatformHealth {
  tenantId: string
  supply: {
    directory: {
      source: "vet_referrals"
      total: number
      active: number
      emergency: number
      open24hr: number
      geocoded: number
      byState: HealthCount[]
    }
    vcprPosture: {
      source: "state_vcpr_rules"
      states: number
      virtualAllowed: number
      virtualBarred: number
      controlledSubstancesAllowed: number
    }
    bookableRoster: {
      source: "veterinarians"
      total: number
      byCredentialStatus: HealthCount[]
      byStatus: HealthCount[]
    }
  }
  partners: {
    vetApplications: { source: "vet_partner_applications"; total: number; byStatus: HealthCount[] }
    pharmacyApplications: { source: "pharmacy_partner_applications"; total: number; byStatus: HealthCount[] }
    pharmacyProfiles: { source: "pharmacy_profiles"; total: number }
  }
  activity: {
    consults: { source: "consultation_sessions"; total: number; byStatus: HealthCount[] }
    prescriptions: { source: "prescriptions"; total: number; byStatus: HealthCount[]; byPharmacyStatus: HealthCount[] }
    triage: { source: "triage_sessions"; total: number; byUrgency: HealthCount[] }
    referrals: { source: "telemed_referrals"; total: number; byStatus: HealthCount[] }
    insuranceClaims: { source: "telemed_insurance_claims"; total: number; byStatus: HealthCount[] }
    supportTickets: { source: "support_tickets"; byRequesterType: HealthCount[] }
  }
}

async function groupCount(
  client: pg.Client,
  sql: string,
  params: unknown[],
): Promise<HealthCount[]> {
  const res = await client.query(sql, params)
  return res.rows.map((r: any) => ({
    key: String(r.key ?? "—"),
    count: Number(r.count) || 0,
  }))
}

async function totalOf(
  client: pg.Client,
  table: string,
  tenantId: string,
): Promise<number> {
  // `table` is one of this module's own constants — never caller input.
  const res = await client.query(
    `SELECT count(*)::int AS n FROM clinical.${table} WHERE tenant_id = $1`,
    [tenantId],
  )
  return Number(res.rows[0]?.n) || 0
}

const byStatus = (table: string) =>
  `SELECT status AS key, count(*)::int AS count FROM clinical.${table}
    WHERE tenant_id = $1 AND status IS NOT NULL
    GROUP BY status ORDER BY count DESC, status ASC`

export async function getTelemedPlatformHealth(
  client: pg.Client,
  tenantId: string,
): Promise<TelemedPlatformHealth> {
  const dir = await client.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE is_active)::int AS active,
            count(*) FILTER (WHERE is_active AND is_emergency)::int AS emergency,
            count(*) FILTER (WHERE is_active AND is_24hr)::int AS open_24hr,
            count(*) FILTER (WHERE is_active AND latitude IS NOT NULL AND longitude IS NOT NULL)::int AS geocoded
       FROM clinical.vet_referrals WHERE tenant_id = $1`,
    [tenantId],
  )
  const dirRow = dir.rows[0] || {}
  const directoryByState = await groupCount(
    client,
    `SELECT address_state AS key, count(*)::int AS count
       FROM clinical.vet_referrals
      WHERE tenant_id = $1 AND is_active AND address_state IS NOT NULL
      GROUP BY address_state ORDER BY count DESC, address_state ASC`,
    [tenantId],
  )

  const vcpr = await client.query(
    `SELECT count(*)::int AS states,
            count(*) FILTER (WHERE virtual_vcpr_allowed)::int AS virtual_allowed,
            count(*) FILTER (WHERE allows_controlled_substances)::int AS controlled_allowed
       FROM clinical.state_vcpr_rules`,
  )
  const vcprRow = vcpr.rows[0] || {}
  const vcprStates = Number(vcprRow.states) || 0
  const vcprAllowed = Number(vcprRow.virtual_allowed) || 0

  const [
    rosterByCredential,
    rosterByStatus,
    vetAppsByStatus,
    pharmAppsByStatus,
    consultsByStatus,
    rxByStatus,
    rxByPharmacyStatus,
    triageByUrgency,
    referralsByStatus,
    claimsByStatus,
    ticketsByRequester,
    rosterTotal,
    vetAppsTotal,
    pharmAppsTotal,
    pharmProfilesTotal,
    consultsTotal,
    rxTotal,
    triageTotal,
    referralsTotal,
    claimsTotal,
  ] = await Promise.all([
    groupCount(
      client,
      `SELECT credential_status AS key, count(*)::int AS count FROM clinical.veterinarians
        WHERE tenant_id = $1 AND credential_status IS NOT NULL
        GROUP BY credential_status ORDER BY count DESC, credential_status ASC`,
      [tenantId],
    ),
    groupCount(client, byStatus("veterinarians"), [tenantId]),
    groupCount(client, byStatus("vet_partner_applications"), [tenantId]),
    groupCount(client, byStatus("pharmacy_partner_applications"), [tenantId]),
    groupCount(client, byStatus("consultation_sessions"), [tenantId]),
    groupCount(client, byStatus("prescriptions"), [tenantId]),
    groupCount(
      client,
      `SELECT pharmacy_status AS key, count(*)::int AS count FROM clinical.prescriptions
        WHERE tenant_id = $1 AND pharmacy_status IS NOT NULL
        GROUP BY pharmacy_status ORDER BY count DESC, pharmacy_status ASC`,
      [tenantId],
    ),
    groupCount(
      client,
      `SELECT ai_urgency AS key, count(*)::int AS count FROM clinical.triage_sessions
        WHERE tenant_id = $1 AND ai_urgency IS NOT NULL
        GROUP BY ai_urgency ORDER BY count DESC, ai_urgency ASC`,
      [tenantId],
    ),
    groupCount(client, byStatus("telemed_referrals"), [tenantId]),
    groupCount(client, byStatus("telemed_insurance_claims"), [tenantId]),
    groupCount(
      client,
      `SELECT requester_type AS key, count(*)::int AS count FROM public.support_tickets
        WHERE tenant_id = $1 AND requester_type IN ('vet', 'pharmacy')
        GROUP BY requester_type ORDER BY count DESC, requester_type ASC`,
      [tenantId],
    ),
    totalOf(client, "veterinarians", tenantId),
    totalOf(client, "vet_partner_applications", tenantId),
    totalOf(client, "pharmacy_partner_applications", tenantId),
    totalOf(client, "pharmacy_profiles", tenantId),
    totalOf(client, "consultation_sessions", tenantId),
    totalOf(client, "prescriptions", tenantId),
    totalOf(client, "triage_sessions", tenantId),
    totalOf(client, "telemed_referrals", tenantId),
    totalOf(client, "telemed_insurance_claims", tenantId),
  ])

  return {
    tenantId,
    supply: {
      directory: {
        source: "vet_referrals",
        total: Number(dirRow.total) || 0,
        active: Number(dirRow.active) || 0,
        emergency: Number(dirRow.emergency) || 0,
        open24hr: Number(dirRow.open_24hr) || 0,
        geocoded: Number(dirRow.geocoded) || 0,
        byState: directoryByState,
      },
      vcprPosture: {
        source: "state_vcpr_rules",
        states: vcprStates,
        virtualAllowed: vcprAllowed,
        virtualBarred: vcprStates - vcprAllowed,
        controlledSubstancesAllowed: Number(vcprRow.controlled_allowed) || 0,
      },
      bookableRoster: {
        source: "veterinarians",
        total: rosterTotal,
        byCredentialStatus: rosterByCredential,
        byStatus: rosterByStatus,
      },
    },
    partners: {
      vetApplications: {
        source: "vet_partner_applications",
        total: vetAppsTotal,
        byStatus: vetAppsByStatus,
      },
      pharmacyApplications: {
        source: "pharmacy_partner_applications",
        total: pharmAppsTotal,
        byStatus: pharmAppsByStatus,
      },
      pharmacyProfiles: { source: "pharmacy_profiles", total: pharmProfilesTotal },
    },
    activity: {
      consults: { source: "consultation_sessions", total: consultsTotal, byStatus: consultsByStatus },
      prescriptions: {
        source: "prescriptions",
        total: rxTotal,
        byStatus: rxByStatus,
        byPharmacyStatus: rxByPharmacyStatus,
      },
      triage: { source: "triage_sessions", total: triageTotal, byUrgency: triageByUrgency },
      referrals: { source: "telemed_referrals", total: referralsTotal, byStatus: referralsByStatus },
      insuranceClaims: {
        source: "telemed_insurance_claims",
        total: claimsTotal,
        byStatus: claimsByStatus,
      },
      supportTickets: { source: "support_tickets", byRequesterType: ticketsByRequester },
    },
  }
}
