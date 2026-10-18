import "server-only"
import type pg from "pg"
import {
  MASTER_TENANT,
  ownedCrmPet,
  type TelemedIdentity,
} from "@/lib/telemedicine/customer"
import {
  requestIp,
  requestUserAgent,
  writeTelemedAudit,
} from "@/lib/telemedicine/audit"
import { deliverLeadQuietly } from "@/lib/telemedicine/referral-delivery"

// ===========================================================================
// telemedicine/growth.ts — Telemedicine §22 · PARTNER GROWTH
// (the track's last non-money section)
//
// The tree (§22, verbatim):
//   "22 · PARTNER GROWTH ★ [3]
//      22.1 Invite-your-pharmacy / invite-your-vet ⚡ M14 P2
//          (referral codes)
//      22.2 Founding-partner terms ⚡ M5,M14 P1
//      22.3 Vet-recommended OTC & diet catalog ⚡ M14 P2"
//
// Sunny's addendum (2026-10-14) governs over the tree where they differ:
//   * "§1.7 pharmacy onboarding, §22.1 invite-a-pharmacy, §12.5 pharmacy
//     agreement → become a single partner agreement" — the pharmacy side
//     of §22.1 is SUBSUMED by the single-partner agreement; there is no
//     multi-pharmacy invite program to build.
//   * The FREE-LEADS model (the addendum's money-model note): "Vets join
//     today because leads cost nothing" — and his standing ruling: VETS
//     STAY FREE + BUILD DIRECT. The vet-owner demand loop below is the
//     free-leads engine: owner demand in unserved areas is captured WITH
//     CONSENT and routed to practices, at no charge to anyone. The one
//     money-shaped column it touches (vet_leads.is_billable, whose
//     schema DEFAULT is true) is written FALSE on every lead this
//     module creates — the recorded fact of the free-leads model.
//
// CENSUS (firsthand, 2026-10-14 — foreground catalog reads + code reads
// on this lineage; every claim below was read, not delivered):
//
// §22.1 — the leaf is TWO mechanisms, one buildable, one gated:
//   (a) OWNER DEMAND → VET RECRUITING (BUILT, this module). The designed
//       store is clinical.vet_leads (read firsthand): owner_name /
//       owner_phone / owner_email / owner_zip, pet_name / pet_species /
//       pet_breed, urgency (NOT NULL, no CHECK — writer vocabulary),
//       symptoms_summary, ai_recommendation, consent_to_contact
//       (boolean NOT NULL, DEFAULT false) + consent_at — CONSENT IS A
//       DESIGNED COLUMN PAIR, not an afterthought — status (NOT NULL,
//       DEFAULT 'new', no CHECK), vet_referral_id (FK → vet_referrals,
//       the DIRECTORY practice a lead is routed to), sent_to_vet_at,
//       vet_response_at / vet_response_notes, follow_up_at /
//       follow_up_count, is_billable / billed_at / billed_amount_cents.
//       Constraints (pg_constraint): PK + the two FKs ONLY; tenant_id
//       carries NO FK and a literal DEFAULT of the master tenant uuid.
//       The store's one writer is POST /api/vet-leads (the public
//       tele-triage intake form): consent-gated, writes status 'new',
//       and NEVER routes — before this module, NO code anywhere read
//       vet_leads, set vet_referral_id, or stamped sent_to_vet_at.
//       The missing half was never the capture; it was the ROUTING and
//       the RECRUITING read. This module builds both, plus the
//       signed-in owner's own capture + index (the §19 identity idiom),
//       so portal demand joins the same store the public form feeds.
//   (b) PARTNER REFERRAL CODES (GATED — Sunny's schema call). The
//       leaf's own parenthetical is "(referral codes)". Firsthand:
//       NO table named for invites exists in any schema, and NO column
//       named referral_code / invite_code / referred_by exists in any
//       public table (information_schema sweep). The flows a code
//       would redeem through — POST /api/partner-applications/vet and
//       /pharmacy, backed by vet_partner_applications /
//       pharmacy_partner_applications (17 columns each, read firsthand)
//       — carry NO attribution field (the only free-text field is
//       `notes`, the application's own narrative; stamping a code into
//       it would be a hack, not attribution). tenant_memberships'
//       invite_token_hash machinery is the STAFF/portal membership
//       invite system — a different domain, not a partner-growth
//       store. A referral code needs a designed record (code, inviter,
//       invitee, state) or attribution columns on the application
//       tables: NAMED for Sunny's schema call, not invented here.
//
// §22.2 — FOUNDING-PARTNER TERMS (GATED). The terms themselves are
//   document CONTENT (Document Center authoring, Sunny/client voice —
//   the §5.3 / §12 precedent). The reader side already exists: §12's
//   Document Center reader serves the 'vet' + 'pharmacy' audiences
//   the day terms are authored. An ACCEPTANCE mechanism would need
//   the telemed acceptance store the §12 census found DOES NOT EXIST
//   (only cms_ + seller_policy_acceptances) — re-verified for this
//   section: still absent. Nothing buildable stands on existing
//   stores; gated on content + the acceptance-store schema call.
//
// §22.3 — VET-RECOMMENDED OTC & DIET CATALOG (GATED). No designed
//   record carries a vet's recommendation of a catalog product:
//   crm_product_recommendations (read firsthand) is the GROOMING
//   CRM's staff mechanism — recommended_by FKs to crm_staff, keyed to
//   crm_customers / crm_pets / crm_appointments, consumed by the
//   employee portal (/api/employee/recommendations). Telemedicine
//   vets are not crm_staff and hold no rows there; the store cannot
//   carry a vet's act without falsifying its actor. No other
//   recommendation-shaped store or column exists for vets (the
//   all-schema sweep returns LMS/ERP/seller replenishment + rebooking
//   stores — none vet-keyed, none product-recommendation-by-clinician).
//   A vet recommendation needs its own designed record (vet,
//   catalog item, pet/consult context, state): NAMED for Sunny's
//   schema call. The catalog read itself was NOT rebuilt — a browse
//   face with no recommendation record behind it would duplicate the
//   shop catalog and imply recommendations that do not exist.
//
// THE BUILT LOOP (§22.1a), on vet_leads only:
//   capture  — a signed-in owner (telemedSession identity) records a
//              demand lead: consent REQUIRED and recorded as data
//              (consent_to_contact + consent_at, the §10.3 discipline —
//              who consented is the session identity, when is the
//              stamp, to what is this lead's stated need). One OPEN
//              lead per owner: a repeat capture REFRESHES the open
//              lead (contact / zip / pet / need / consent stamp) —
//              enrich, don't duplicate (Sunny's standing lead rule).
//              urgency is written 'ROUTINE': a demand lead is not a
//              triage event; the triage vocabulary belongs to the
//              public intake. The owner's stated need rides
//              symptoms_summary — the store's only narrative column,
//              named here so the reuse is explicit, never silent.
//   routing  — at capture (and on admin demand) the lead is matched
//              to a directory practice from RECORDED facts only: same
//              state first (the owner's shop-record state), else
//              ZIP-section (first-3) match on address_zip; emergency
//              practices first, then 24-hour, then name — §5.2's
//              ordering. A match stamps vet_referral_id +
//              sent_to_vet_at and moves status 'new' → 'sent' (this
//              module's writer vocabulary, following the column's own
//              name). No match is an honest state: the lead stays
//              'new' and the recruiting queue counts it as unserved
//              demand — that count IS the recruiting signal.
//   reads    — the owner sees their own leads + the practice each was
//              routed to (their own index — no audit row, per THE
//              LINE). Admin (gate 'telemed') sees the recruiting
//              queue: every lead with its routing state, rollups by
//              status, and unrouted demand by ZIP section.
//
// Audit — capture writes telemed_audit_log demand.captured and the
// admin routing act writes demand.routed (registered in audit.ts).
// The routing at capture is part of the capture act and rides its
// row (details.routedPracticeId), not a second row.
//
// Notifications — the ROUTING above writes none, deliberately: the
// routed practice is a directory listing with no account or inbox
// (vet_referrals is referral-out data). The recruiting signal is the
// admin queue above. SEPARATELY (2026-10-17): a captured lead is now
// also DELIVERED to the state's active referral partners — the
// onboarding engine's referral path — by referral-delivery.ts, which
// does notify (vet_notifications + email to the partner, and the
// owner when a partner responds). That delivery is the partner-vet
// channel; it does not change this module's directory-routing
// decision.
// ===========================================================================

const LEAD_COLS = `
  l.id, l.owner_name, l.owner_phone, l.owner_email, l.owner_zip,
  l.pet_name, l.pet_species, l.pet_breed, l.urgency, l.symptoms_summary,
  l.consent_to_contact, l.consent_at::text AS consent_at, l.status,
  l.vet_referral_id, l.sent_to_vet_at::text AS sent_to_vet_at,
  l.created_at::text AS created_at, l.updated_at::text AS updated_at,
  r.practice_name AS practice_name, r.address_city AS practice_city,
  r.address_state AS practice_state, r.phone AS practice_phone,
  COALESCE((
    SELECT json_agg(json_build_object(
             'name', COALESCE(v.display_name,
                       NULLIF(TRIM(COALESCE(v.first_name, '') || ' ' || COALESCE(v.last_name, '')), ''),
                       'Veterinarian'),
             'status', d.status,
             'respondedAt', d.responded_at::text)
           ORDER BY d.sent_at)
      FROM clinical.vet_lead_deliveries d
      JOIN clinical.veterinarians v ON v.id = d.vet_id
     WHERE d.lead_id = l.id
  ), '[]'::json) AS referred_vets`

export interface DemandLead {
  id: string
  ownerName: string | null
  ownerPhone: string | null
  ownerEmail: string | null
  ownerZip: string | null
  petName: string | null
  petSpecies: string | null
  petBreed: string | null
  urgency: string
  need: string | null
  consentToContact: boolean
  consentAt: string | null
  status: string
  routedPractice: {
    id: string
    name: string | null
    city: string | null
    state: string | null
    phone: string | null
  } | null
  /** Referral partners this lead was DELIVERED to (referral-
   *  delivery.ts) — who received it and where their response stands,
   *  so the owner can see which veterinarians got their request. */
  referredVets: { name: string; status: string; respondedAt: string | null }[]
  sentToVetAt: string | null
  createdAt: string
  updatedAt: string
}

function mapLead(r: Record<string, any>): DemandLead {
  return {
    id: r.id,
    ownerName: r.owner_name ?? null,
    ownerPhone: r.owner_phone ?? null,
    ownerEmail: r.owner_email ?? null,
    ownerZip: r.owner_zip ?? null,
    petName: r.pet_name ?? null,
    petSpecies: r.pet_species ?? null,
    petBreed: r.pet_breed ?? null,
    urgency: r.urgency,
    need: r.symptoms_summary ?? null,
    consentToContact: r.consent_to_contact === true,
    consentAt: r.consent_at ?? null,
    status: r.status,
    routedPractice: r.vet_referral_id
      ? {
          id: r.vet_referral_id,
          name: r.practice_name ?? null,
          city: r.practice_city ?? null,
          state: r.practice_state ?? null,
          phone: r.practice_phone ?? null,
        }
      : null,
    referredVets: (Array.isArray(r.referred_vets) ? r.referred_vets : []).map((v: any) => ({
      name: String(v?.name || "Veterinarian"),
      status: String(v?.status || "sent"),
      respondedAt: v?.respondedAt ? String(v.respondedAt) : null,
    })),
    sentToVetAt: r.sent_to_vet_at ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

async function getLead(
  client: pg.Client,
  tenant: string,
  leadId: string,
): Promise<DemandLead | null> {
  const res = await client.query(
    `SELECT ${LEAD_COLS}
       FROM clinical.vet_leads l
       LEFT JOIN clinical.vet_referrals r ON r.id = l.vet_referral_id
      WHERE l.tenant_id = $1 AND l.id = $2::uuid
      LIMIT 1`,
    [tenant, leadId],
  )
  return res.rows[0] ? mapLead(res.rows[0]) : null
}

interface PracticeMatch {
  id: string
  practiceName: string | null
  city: string | null
  state: string | null
}

/**
 * Match a lead to ONE directory practice from recorded facts only:
 * same-state practices first (the owner's shop-record state), else a
 * ZIP-section (first 3 digits) match; emergency first, then 24-hour,
 * then name (§5.2's ordering). No candidate → null (unserved demand).
 */
async function matchPractice(
  client: pg.Client,
  tenant: string,
  state: string | null,
  zip: string | null,
): Promise<PracticeMatch | null> {
  const zip3 = zip && zip.trim().length >= 3 ? zip.trim().slice(0, 3) : null
  const st = state && state.trim() ? state.trim() : null
  if (!st && !zip3) return null
  const res = await client.query(
    `SELECT id, practice_name, address_city, address_state
       FROM clinical.vet_referrals
      WHERE tenant_id = $1 AND is_active = true
        AND (
          ($2::text IS NOT NULL AND upper(address_state) = upper($2))
          OR ($3::text IS NOT NULL AND substr(address_zip, 1, 3) = $3)
        )
      ORDER BY
        CASE WHEN $2::text IS NOT NULL
              AND upper(address_state) = upper($2) THEN 0 ELSE 1 END,
        is_emergency DESC, is_24hr DESC, practice_name ASC
      LIMIT 1`,
    [tenant, st, zip3],
  )
  const r = res.rows[0]
  if (!r) return null
  return {
    id: r.id,
    practiceName: r.practice_name ?? null,
    city: r.address_city ?? null,
    state: r.address_state ?? null,
  }
}

/** Route (or re-route) one open lead; returns the outcome + the lead. */
async function routeLead(
  client: pg.Client,
  tenant: string,
  lead: DemandLead,
  state: string | null,
): Promise<{ routed: boolean; reason?: string; lead: DemandLead }> {
  if (lead.status !== "new" && lead.status !== "sent") {
    return { routed: false, reason: "lead_not_open", lead }
  }
  const match = await matchPractice(client, tenant, state, lead.ownerZip)
  if (!match) return { routed: false, reason: "no_practice_match", lead }
  await client.query(
    `UPDATE clinical.vet_leads
        SET vet_referral_id = $3::uuid, sent_to_vet_at = now(),
            status = 'sent', updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid AND status IN ('new', 'sent')`,
    [tenant, lead.id, match.id],
  )
  const after = await getLead(client, tenant, lead.id)
  return { routed: true, lead: after ?? lead }
}

export interface DemandCaptureInput {
  consent: boolean
  ownerName: string
  phone?: string | null
  zip?: string | null
  petName?: string | null
  petSpecies?: string | null
  petBreed?: string | null
  need: string
  /** A crm_pets.id the caller claims — verified owned before it links. */
  crmPetId?: string | null
}

export type DemandCaptureResult =
  | { ok: true; created: boolean; routed: boolean; lead: DemandLead }
  | { ok: false; code: string; error: string }

/**
 * The owner's consented demand capture. Consent is a hard gate and is
 * recorded as data (consent_to_contact + consent_at); one OPEN lead
 * per owner (a repeat capture refreshes it); the lead is routed at
 * capture when a directory practice matches.
 */
export async function captureDemandLead(
  client: pg.Client,
  identity: TelemedIdentity,
  actorId: string | null,
  req: Request,
  input: DemandCaptureInput,
): Promise<DemandCaptureResult> {
  if (input.consent !== true) {
    return {
      ok: false,
      code: "CONSENT_REQUIRED",
      error: "Consent to be contacted is required to record a demand request.",
    }
  }
  const ownerName = String(input.ownerName || "").trim()
  if (!ownerName) {
    return { ok: false, code: "NAME_REQUIRED", error: "Your name is required." }
  }
  const need = String(input.need || "").trim()
  if (!need) {
    return {
      ok: false,
      code: "NEED_REQUIRED",
      error: "Tell us what you need a veterinarian for.",
    }
  }
  const tenant = MASTER_TENANT()
  const email = identity.email.toLowerCase()

  // A claimed pet must be the owner's own crm_pets record (§19's
  // ownership discipline); it stamps the audit patient_ref and, when
  // the form sent no pet name, the lead's pet name.
  let petRef: string | null = null
  let petName = input.petName?.trim() || null
  if (input.crmPetId) {
    const owned = await ownedCrmPet(client, identity, input.crmPetId)
    if (!owned) {
      return {
        ok: false,
        code: "PET_NOT_FOUND",
        error: "That pet isn't on your record.",
      }
    }
    petRef = owned.id
    if (!petName) petName = owned.name
  }

  const fields = {
    ownerName,
    phone: input.phone?.trim() || null,
    zip: input.zip?.trim() || null,
    petName,
    petSpecies: input.petSpecies?.trim() || null,
    petBreed: input.petBreed?.trim() || null,
    need,
  }

  const open = await client.query(
    `SELECT id FROM clinical.vet_leads
      WHERE tenant_id = $1 AND lower(owner_email) = $2
        AND status IN ('new', 'sent')
      ORDER BY created_at DESC
      LIMIT 1`,
    [tenant, email],
  )

  let created = false
  let lead: DemandLead | null = null
  if (open.rows[0]?.id) {
    const upd = await client.query(
      `UPDATE clinical.vet_leads
          SET owner_name = $3, owner_phone = $4, owner_zip = $5,
              pet_name = $6, pet_species = $7, pet_breed = $8,
              symptoms_summary = $9, consent_to_contact = true,
              consent_at = now(), updated_at = now()
        WHERE tenant_id = $1 AND id = $2::uuid
        RETURNING id`,
      [
        tenant,
        open.rows[0].id,
        fields.ownerName,
        fields.phone,
        fields.zip,
        fields.petName,
        fields.petSpecies,
        fields.petBreed,
        fields.need,
      ],
    )
    lead = upd.rows[0] ? await getLead(client, tenant, upd.rows[0].id) : null
  } else {
    const ins = await client.query(
      `INSERT INTO clinical.vet_leads
         (tenant_id, owner_name, owner_phone, owner_email, owner_zip,
          pet_name, pet_species, pet_breed, urgency, symptoms_summary,
          consent_to_contact, consent_at, status, is_billable)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ROUTINE', $9,
               true, now(), 'new', false)
       RETURNING id`,
      [
        tenant,
        fields.ownerName,
        fields.phone,
        email,
        fields.zip,
        fields.petName,
        fields.petSpecies,
        fields.petBreed,
        fields.need,
      ],
    )
    created = true
    lead = ins.rows[0] ? await getLead(client, tenant, ins.rows[0].id) : null
  }
  if (!lead) {
    return {
      ok: false,
      code: "WRITE_FAILED",
      error: "The request could not be recorded right now.",
    }
  }

  // Route at capture when the lead is still unrouted; a refreshed lead
  // that is already routed keeps its practice.
  let routed = lead.routedPractice !== null
  if (lead.status === "new") {
    const out = await routeLead(client, tenant, lead, identity.shopState)
    lead = out.lead
    routed = out.routed || routed
  }

  await writeTelemedAudit(client, {
    tenantId: tenant,
    actorId,
    actorType: "pet_owner",
    action: "demand.captured",
    patientRef: petRef,
    reason: created
      ? "pet owner recorded a consented demand lead (§22.1 free-leads)"
      : "pet owner refreshed their open demand lead (§22.1 free-leads)",
    details: {
      leadId: lead.id,
      created,
      routed,
      routedPracticeId: lead.routedPractice?.id ?? null,
    },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })

  // Deliver to the state's ACTIVE referral partners (the engine's
  // referral path — referral-delivery.ts). The owner's recorded shop
  // state is the hint; the delivery is fail-soft and never un-captures.
  await deliverLeadQuietly(client, lead.id, {
    hintState: identity.shopState,
    actorId,
    actorType: "pet_owner",
    req,
  })

  return { ok: true, created, routed, lead }
}

/** The owner's own demand leads (their index — not audited, per THE LINE). */
export async function listMyDemandLeads(
  client: pg.Client,
  identity: TelemedIdentity,
): Promise<DemandLead[]> {
  const tenant = MASTER_TENANT()
  const res = await client.query(
    `SELECT ${LEAD_COLS}
       FROM clinical.vet_leads l
       LEFT JOIN clinical.vet_referrals r ON r.id = l.vet_referral_id
      WHERE l.tenant_id = $1 AND lower(l.owner_email) = $2
      ORDER BY l.created_at DESC
      LIMIT 50`,
    [tenant, identity.email.toLowerCase()],
  )
  return res.rows.map(mapLead)
}

export interface DemandQueue {
  leads: DemandLead[]
  byStatus: { status: string; count: number }[]
  unroutedByZip3: { zip3: string; count: number }[]
  totals: { leads: number; unrouted: number }
}

/** The admin recruiting queue: demand + routing state + area rollups. */
export async function listDemandQueue(
  client: pg.Client,
  tenant: string,
): Promise<DemandQueue> {
  const leadsRes = await client.query(
    `SELECT ${LEAD_COLS}
       FROM clinical.vet_leads l
       LEFT JOIN clinical.vet_referrals r ON r.id = l.vet_referral_id
      WHERE l.tenant_id = $1
      ORDER BY l.created_at DESC
      LIMIT 200`,
    [tenant],
  )
  const statusRes = await client.query(
    `SELECT status, count(*)::int AS n FROM clinical.vet_leads
      WHERE tenant_id = $1 GROUP BY status ORDER BY status`,
    [tenant],
  )
  const zipRes = await client.query(
    `SELECT substr(owner_zip, 1, 3) AS zip3, count(*)::int AS n
       FROM clinical.vet_leads
      WHERE tenant_id = $1 AND status = 'new' AND vet_referral_id IS NULL
        AND owner_zip IS NOT NULL AND length(owner_zip) >= 3
      GROUP BY substr(owner_zip, 1, 3)
      ORDER BY n DESC, zip3 ASC`,
    [tenant],
  )
  const byStatus = statusRes.rows.map((r: any) => ({
    status: String(r.status),
    count: Number(r.n),
  }))
  const total = byStatus.reduce((s, r) => s + r.count, 0)
  const unrouted = byStatus
    .filter((r) => r.status === "new")
    .reduce((s, r) => s + r.count, 0)
  return {
    leads: leadsRes.rows.map(mapLead),
    byStatus,
    unroutedByZip3: zipRes.rows.map((r: any) => ({
      zip3: String(r.zip3),
      count: Number(r.n),
    })),
    totals: { leads: total, unrouted },
  }
}

export type DemandRouteResult =
  | { found: false }
  | {
      found: true
      routed: boolean
      reason?: string
      lead: DemandLead
    }

/**
 * The admin recruiting act: route (or re-route) one open lead from its
 * recorded ZIP (the admin holds no owner state — the match runs on the
 * ZIP-section signal). Audited as demand.routed when a routing lands.
 */
export async function adminRouteDemandLead(
  client: pg.Client,
  tenant: string,
  leadId: string,
  actorId: string | null,
  req: Request,
): Promise<DemandRouteResult> {
  const lead = await getLead(client, tenant, leadId)
  if (!lead) return { found: false }
  const out = await routeLead(client, tenant, lead, null)
  if (out.routed) {
    await writeTelemedAudit(client, {
      tenantId: tenant,
      actorId,
      actorType: "admin",
      action: "demand.routed",
      reason: "admin routed a demand lead to a directory practice (§22.1 recruiting)",
      details: {
        leadId: lead.id,
        routedPracticeId: out.lead.routedPractice?.id ?? null,
        routedPracticeName: out.lead.routedPractice?.name ?? null,
      },
      ipAddress: requestIp(req),
      userAgent: requestUserAgent(req),
    })
  }
  // The admin act also delivers to the state's referral partners —
  // routing to a directory practice and delivering to a partner vet
  // are separate channels; a lead can travel both.
  await deliverLeadQuietly(client, leadId, { actorId, actorType: "admin", req })
  return { found: true, routed: out.routed, reason: out.reason, lead: out.lead }
}
