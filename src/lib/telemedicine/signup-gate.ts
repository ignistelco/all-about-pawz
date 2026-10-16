import "server-only"
import type pg from "pg"
import { writeTelemedAudit } from "@/lib/telemedicine/audit"

// ===========================================================================
// telemedicine/signup-gate.ts — THE VCPR GATE AT VET SIGN-UP
// (Sunny's ruling, 2026-10-14 ~18:13 CDT).
//
// Sunny's words: "we need to put the vcpr gate if a vet try's to sign up
// with a state that bans telemedice we automatically convert them as a
// referral partner or waitlist"
//
// THE GATE: at vet sign-up (POST /api/partner-applications/vet, the
// public intake module 1's credentialing desk reads), a TELEMEDICINE
// application's recorded states are checked against state_vcpr_rules —
// the same rules table, the same virtual_vcpr_allowed column, the §19
// booking gate (customer.ts getVcprRule) and the VCPR writer enforce.
// There is no second copy of the policy anywhere in this module.
//
//   * ANY recorded state allows virtual VCPR → the normal
//     credentialing path, byte-for-byte unchanged.
//   * ALL recorded states bar it → the application is CONVERTED at
//     intake, automatically, no human step: status is stamped
//     'converted_referral', converted_at and telemedicine_waitlisted_at
//     are stamped, and the conversion is written to telemed_audit_log
//     (vet_application.converted_referral, actor system). The
//     credentialing lifecycle never advances a converted application
//     toward bookable — its recorded state names the conversion, and
//     the desk read below keeps it out of the credentialing queue.
//   * NO resolvable state recorded → the gate cannot establish barred,
//     so the application proceeds untouched. The gate converts on
//     recorded facts only, never on absence.
//
// REFERRAL PARTNER OR WAITLIST — the ruling's "or", read plainly: the
// converted vet is BOTH, as two recorded facts on the one application
// record. The referral-partner standing is primary (it is the useful
// seat today — the practice can receive pet parents now), and the
// telemedicine waitlist rides as its recorded state
// (telemedicine_waitlisted_at) for the day the state's rule changes.
// Nothing forces a false either/or.
//
// WHERE THE SEATS LIVE — decided from the recorded facts an applicant
// actually provides (firsthand census, 2026-10-14):
//   * NOT the vet_referrals directory. A directory row requires
//     region (NOT NULL, NO default), whose vocabulary is local geo
//     slugs (memphis / west_tn / east_arkansas / north_mississippi).
//     An application carries no region fact; deriving one would
//     fabricate directory data. The partner standing therefore rides
//     the application record itself, and the §5.1 network read
//     includes converted partners as their own source-named block
//     (listConvertedReferralPartners + the network route).
//   * NOT crm_waitlist. That store is the GROOMING booking waitlist:
//     customer_id is NOT NULL under a composite FK to crm_customers,
//     and a vet applicant holds no customer row at intake. The
//     telemedicine waitlist rides the application record
//     (telemedicine_waitlisted_at + the recorded state fields).
//
// THE STATE SET: the application's own recorded fields — practice
// `state` and `license_state` — normalized to codes and resolved
// against state_vcpr_rules. A recorded value that names no rule row
// contributes nothing (it is not evidence either way). zip_codes_served
// is a ZIP list, not a state record, and is not resolved into states.
//
// THE RE-CHECK SEAM: if a state's rule ever changes, the waitlisted
// converted vets for that state are findable in ONE read —
// listTelemedicineWaitlist(client, tenant, stateCode) over the
// recorded state fields. NO automatic promotion is built or claimed:
// promotion is a platform act taken when a rule changes; this module
// builds the read it will work from.
//
// CENSUS (firsthand, 2026-10-14 — foreground catalog reads + code
// reads on this lineage; every claim read, not delivered):
//   * clinical.vet_partner_applications — 17 columns at census; PK +
//     partner_type CHECK (lead_only | telemedicine) are its ONLY
//     constraints; status is free text DEFAULT 'new' (no CHECK);
//     RLS enabled. Columns converted_at + telemedicine_waitlisted_at
//     were added live under bookkeeping 20261063 (the .sql on this
//     branch is the RECORD only — schema applies in Supabase).
//   * clinical.state_vcpr_rules — 51 rows; virtual_vcpr_allowed TRUE in
//     11 (AZ CA DC FL ID NJ OH RI VA VT WA), FALSE in 40 incl. TN.
//   * clinical.vet_referrals — 69 rows (the §5.1 directory); region
//     NOT NULL with no default (see above).
//   * public.crm_waitlist — 3 rows (grooming; see above).
//   * The gate applies to partner_type 'telemedicine' ONLY. A
//     lead_only applicant never sought telemedicine — they are a
//     referral partner by their own filing (the §22 free-leads door)
//     and the gate does not touch them.
//   * The pharmacy intake is untouched (the ruling is about vets).
// ===========================================================================

/** The stamped status a converted application carries. */
export const CONVERTED_STATUS = "converted_referral"

export interface VcprStateFact {
  code: string
  name: string
  virtualVcprAllowed: boolean
}

export type SignupGateVerdict =
  | { disposition: "proceed"; states: VcprStateFact[] }
  | { disposition: "convert"; states: VcprStateFact[] }
  | { disposition: "no_recorded_state"; states: VcprStateFact[] }

const STATE_CODE_RE = /^[A-Z]{2}$/

function recordedStateCodes(recorded: {
  state?: string | null
  licenseState?: string | null
}): string[] {
  const out: string[] = []
  for (const raw of [recorded.state, recorded.licenseState]) {
    const code = String(raw ?? "").trim().toUpperCase()
    if (STATE_CODE_RE.test(code) && !out.includes(code)) out.push(code)
  }
  return out
}

/**
 * Resolve the application's recorded state set against the ONE rules
 * table and decide. Reads only; never writes.
 */
export async function evaluateVcprSignupGate(
  client: pg.Client,
  recorded: { state?: string | null; licenseState?: string | null },
): Promise<SignupGateVerdict> {
  const codes = recordedStateCodes(recorded)
  if (!codes.length) return { disposition: "no_recorded_state", states: [] }
  const placeholders = codes.map((_, i) => `$${i + 1}`).join(", ")
  const res = await client.query(
    `SELECT state_code, state_name, virtual_vcpr_allowed
       FROM clinical.state_vcpr_rules
      WHERE state_code IN (${placeholders})`,
    codes,
  )
  const byCode = new Map<string, VcprStateFact>(
    res.rows.map((r: any) => [
      String(r.state_code).trim().toUpperCase(),
      {
        code: String(r.state_code).trim().toUpperCase(),
        name: String(r.state_name),
        virtualVcprAllowed: r.virtual_vcpr_allowed === true,
      },
    ]),
  )
  const states = codes
    .map((c) => byCode.get(c))
    .filter((s): s is VcprStateFact => Boolean(s))
  if (!states.length) return { disposition: "no_recorded_state", states: [] }
  if (states.some((s) => s.virtualVcprAllowed)) {
    return { disposition: "proceed", states }
  }
  return { disposition: "convert", states }
}

/**
 * THE INTAKE VERDICT SINCE 2026-10-16 (Sunny's ruling): the verdict is
 * built from the vet's OWN attestation, never from the rules table.
 * state_vcpr_rules is read here for exactly one purpose — the display
 * NAME of an attested state (reference data); a state with no rules row
 * falls back to its code. Any attested state permitting virtual care →
 * proceed; a non-empty attestation permitting none → convert (the same
 * humane referral-partner + waitlist conversion, on the vet's own word).
 */
export async function verdictFromAttestation(
  client: pg.Client,
  attestations: { state: string; virtual_care_permitted: boolean }[],
): Promise<SignupGateVerdict> {
  if (!attestations.length) return { disposition: "no_recorded_state", states: [] }
  const codes = attestations.map((a) => a.state)
  const placeholders = codes.map((_, i) => `$${i + 1}`).join(", ")
  const res = await client.query(
    `SELECT state_code, state_name FROM clinical.state_vcpr_rules
      WHERE state_code IN (${placeholders})`,
    codes,
  )
  const names = new Map<string, string>(
    res.rows.map((r: any) => [
      String(r.state_code).trim().toUpperCase(),
      String(r.state_name),
    ]),
  )
  const states: VcprStateFact[] = attestations.map((a) => ({
    code: a.state,
    name: names.get(a.state) ?? a.state,
    virtualVcprAllowed: a.virtual_care_permitted,
  }))
  if (states.some((s) => s.virtualVcprAllowed)) {
    return { disposition: "proceed", states }
  }
  return { disposition: "convert", states }
}

/**
 * The conversion act: stamp the application (state-guarded — only a
 * still-'new', never-converted row converts) and write the audit row.
 * Returns true when this call performed the conversion.
 */
export async function convertVetApplication(
  client: pg.Client,
  input: {
    tenantId: string
    applicationId: string
    verdict: Extract<SignupGateVerdict, { disposition: "convert" }>
    ipAddress?: string | null
    userAgent?: string | null
    /** The recorded basis for the conversion — the attestation-driven
     *  intake (2026-10-16) passes its own; the default preserves the
     *  2026-10-14 table-gate wording for any legacy caller. */
    basis?: string
  },
): Promise<boolean> {
  const res = await client.query(
    `UPDATE clinical.vet_partner_applications
        SET status = $3,
            converted_at = now(),
            telemedicine_waitlisted_at = now()
      WHERE tenant_id = $1::uuid AND id = $2::uuid
        AND status = 'new' AND converted_at IS NULL
      RETURNING id`,
    [input.tenantId, input.applicationId, CONVERTED_STATUS],
  )
  if (!res.rows[0]) return false
  await writeTelemedAudit(client, {
    tenantId: input.tenantId,
    actorType: "system",
    action: "vet_application.converted_referral",
    details: {
      applicationId: input.applicationId,
      standing: "referral_partner",
      telemedicineWaitlisted: true,
      states: input.verdict.states.map((s) => ({
        code: s.code,
        name: s.name,
        virtualVcprAllowed: s.virtualVcprAllowed,
      })),
      basis:
        input.basis ??
        "Every state recorded on the application bars virtual VCPR in state_vcpr_rules; Sunny's sign-up gate ruling (2026-10-14) converts the application at intake.",
    },
    ipAddress: input.ipAddress ?? null,
    userAgent: input.userAgent ?? null,
  })
  return true
}

/**
 * The applicant-facing conversion notice — plain operational copy, in
 * Sunny's register. The barred state NAMES come from the rules table,
 * never from the caller's raw input.
 */
export function conversionNotice(verdict: {
  states: VcprStateFact[]
}): { title: string; body: string } {
  const names = verdict.states.map((s) => s.name)
  const joined =
    names.length <= 1
      ? names[0] ?? "your state"
      : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
  const verb = names.length <= 1 ? "doesn't" : "don't"
  return {
    title: "You're in — as a referral partner",
    body:
      `${joined} ${verb} allow telemedicine visits, so we can't start ` +
      `telemedicine credentialing on this application. Instead, you've ` +
      `joined as a referral partner — pet parents in your area can be ` +
      `sent your way — and you're on the waitlist for telemedicine in ` +
      `${joined}. If the rules change, we'll reach out.`,
  }
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export interface VetApplicationRecord {
  id: string
  practiceName: string
  contactName: string
  email: string
  phone: string | null
  address: string | null
  city: string | null
  state: string | null
  zip: string | null
  zipCodesServed: string | null
  licenseNumber: string | null
  licenseState: string | null
  partnerType: string
  status: string
  notes: string | null
  convertedAt: string | null
  telemedicineWaitlistedAt: string | null
  createdAt: string
  /** The vet's VCPR attestation (2026-10-16 ruling; migration 20261080).
   *  Null on pre-attestation and lead_only filings. */
  vcprAttestations: { state: string; virtual_care_permitted: boolean }[] | null
  vcprAttestationVersion: string | null
  vcprAttestedAt: string | null
  vcprAttestedByName: string | null
}

const APPLICATION_SELECT = `
  SELECT id, practice_name, contact_name, email, phone, address, city,
         state, zip, zip_codes_served, license_number, license_state,
         partner_type, status, notes, converted_at,
         telemedicine_waitlisted_at, created_at,
         vcpr_attestations, vcpr_attestation_version, vcpr_attested_at,
         vcpr_attested_by_name
    FROM clinical.vet_partner_applications`

function rowToApplication(r: any): VetApplicationRecord {
  return {
    id: r.id,
    practiceName: r.practice_name,
    contactName: r.contact_name,
    email: r.email,
    phone: r.phone ?? null,
    address: r.address ?? null,
    city: r.city ?? null,
    state: r.state ?? null,
    zip: r.zip ?? null,
    zipCodesServed: r.zip_codes_served ?? null,
    licenseNumber: r.license_number ?? null,
    licenseState: r.license_state ?? null,
    partnerType: r.partner_type,
    status: r.status,
    notes: r.notes ?? null,
    convertedAt: r.converted_at ?? null,
    telemedicineWaitlistedAt: r.telemedicine_waitlisted_at ?? null,
    createdAt: r.created_at,
    vcprAttestations: Array.isArray(r.vcpr_attestations)
      ? r.vcpr_attestations
      : null,
    vcprAttestationVersion: r.vcpr_attestation_version ?? null,
    vcprAttestedAt: r.vcpr_attested_at ?? null,
    vcprAttestedByName: r.vcpr_attested_by_name ?? null,
  }
}

export interface ConvertedReferralPartner extends VetApplicationRecord {
  /** The store this partner stands in — named, never implied to be
   *  the vet_referrals directory. */
  source: "vet_partner_applications"
  standing: "converted_referral_partner"
}

/**
 * §5.1's includable read: the converted referral partners standing on
 * their application records. Their own shape (no directory fields are
 * invented for them — no region, no emergency/24hr facts).
 */
export async function listConvertedReferralPartners(
  client: pg.Client,
  tenantId: string,
  filters: { state?: string; q?: string } = {},
): Promise<ConvertedReferralPartner[]> {
  const clauses = [`tenant_id = $1::uuid`, `converted_at IS NOT NULL`]
  const params: unknown[] = [tenantId]
  if (filters.state) {
    params.push(filters.state.trim().toUpperCase())
    clauses.push(
      `(upper(coalesce(state, '')) = $${params.length} OR upper(coalesce(license_state, '')) = $${params.length})`,
    )
  }
  if (filters.q) {
    params.push(`%${filters.q}%`)
    clauses.push(
      `(practice_name ILIKE $${params.length} OR coalesce(city, '') ILIKE $${params.length})`,
    )
  }
  const res = await client.query(
    `${APPLICATION_SELECT}
      WHERE ${clauses.join(" AND ")}
      ORDER BY practice_name ASC
      LIMIT 200`,
    params,
  )
  return res.rows.map((r: any) => ({
    ...rowToApplication(r),
    source: "vet_partner_applications" as const,
    standing: "converted_referral_partner" as const,
  }))
}

/**
 * The re-check seam: telemedicine-waitlisted converted vets, findable
 * BY STATE (practice state or license state) the day a rule changes.
 * No promotion act is attached to this read.
 */
export async function listTelemedicineWaitlist(
  client: pg.Client,
  tenantId: string,
  stateCode?: string,
): Promise<VetApplicationRecord[]> {
  const clauses = [
    `tenant_id = $1::uuid`,
    `telemedicine_waitlisted_at IS NOT NULL`,
  ]
  const params: unknown[] = [tenantId]
  if (stateCode) {
    params.push(stateCode.trim().toUpperCase())
    clauses.push(
      `(upper(coalesce(state, '')) = $${params.length} OR upper(coalesce(license_state, '')) = $${params.length})`,
    )
  }
  const res = await client.query(
    `${APPLICATION_SELECT}
      WHERE ${clauses.join(" AND ")}
      ORDER BY telemedicine_waitlisted_at ASC
      LIMIT 200`,
    params,
  )
  return res.rows.map(rowToApplication)
}

export interface SignupGateDesk {
  /** Telemedicine applications NOT converted — the credentialing
   *  queue. A converted application never appears here. */
  credentialingQueue: VetApplicationRecord[]
  /** Converted referral partners (standing on their applications). */
  referralPartners: ConvertedReferralPartner[]
  /** The telemedicine waitlist (converted, waitlisted). */
  telemedicineWaitlist: VetApplicationRecord[]
  counts: {
    credentialingQueue: number
    convertedReferralPartners: number
    telemedicineWaitlist: number
    leadOnly: number
  }
}

/**
 * The admin face's read (/api/admin/telemed/signup-gate): the three
 * populations the sign-up gate produces, kept distinct — converted
 * applicants are read as referral partners + waitlist, never as
 * pending telemedicine credentials.
 */
export async function readSignupGateDesk(
  client: pg.Client,
  tenantId: string,
  waitlistState?: string,
): Promise<SignupGateDesk> {
  const [queueRes, countsRes, referralPartners, telemedicineWaitlist] =
    await Promise.all([
      client.query(
        `${APPLICATION_SELECT}
          WHERE tenant_id = $1::uuid AND partner_type = 'telemedicine'
            AND converted_at IS NULL AND status <> 'draft'
          ORDER BY created_at DESC
          LIMIT 200`,
        [tenantId],
      ),
      client.query(
        `SELECT
           count(*) FILTER (WHERE partner_type = 'telemedicine' AND converted_at IS NULL)::int AS queue_n,
           count(*) FILTER (WHERE converted_at IS NOT NULL)::int AS converted_n,
           count(*) FILTER (WHERE telemedicine_waitlisted_at IS NOT NULL)::int AS waitlist_n,
           count(*) FILTER (WHERE partner_type = 'lead_only')::int AS lead_only_n
          FROM clinical.vet_partner_applications
          WHERE tenant_id = $1::uuid`,
        [tenantId],
      ),
      listConvertedReferralPartners(client, tenantId),
      listTelemedicineWaitlist(client, tenantId, waitlistState),
    ])
  const c = countsRes.rows[0] ?? {}
  return {
    credentialingQueue: queueRes.rows.map(rowToApplication),
    referralPartners,
    telemedicineWaitlist,
    counts: {
      credentialingQueue: Number(c.queue_n ?? 0),
      convertedReferralPartners: Number(c.converted_n ?? 0),
      telemedicineWaitlist: Number(c.waitlist_n ?? 0),
      leadOnly: Number(c.lead_only_n ?? 0),
    },
  }
}
