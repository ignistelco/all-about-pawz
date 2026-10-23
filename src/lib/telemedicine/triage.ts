import "server-only"
import type pg from "pg"
import {
  MASTER_TENANT,
  activeVcprFor,
  getVcprRule,
  type TelemedIdentity,
} from "@/lib/telemedicine/customer"
import {
  stateNameFor,
  type TriageCoverage,
} from "@/lib/telemedicine/triage-disposition"
import { deliverLeadQuietly } from "@/lib/telemedicine/referral-delivery"

// ============================================================================
// telemedicine/triage.ts — Telemedicine Portal §9 · PAWZSLY AI / TELE-TRIAGE
// HOME (Sunny's telemedicine tree §9, lines 83–90; original feature tree
// lines 2061–2063: "/vet/pawzsly-ai/.../tele-triage — Symptom intake,
// urgency score, triage — triage_sessions, triage_messages").
//
// §9 is the intake / urgency / routing layer of the portal — tele-triage,
// NOT telemedicine (Sunny's locked distinction, 2026-10-14). The consult
// product is §2/§19; this module is the portal HOME for what Pawzsly's
// tele-triage pipeline collects: the session queue, the session detail,
// and the routing the urgency score decides.
//
// The store is the designed triage_sessions table (live schema read
// 2026-10-14: 14 columns — id, tenant_id, client_id, pet_id,
// symptoms_text, ai_urgency, ai_recommendation, ai_model,
// escalated_to_booking, consultation_id, created_at, retrieved_doc_ids,
// red_flags, follow_up_questions; 32 real rows, urgency distribution
// INFO 19 · ROUTINE 5 · URGENT 4 · EMERGENCY 4, consultation_id NULL on
// all 32 — nothing has been handed off yet). There is NO status column:
// a session's state is derived from its own columns (intake collected →
// escalated_to_booking → consultation_id linked), never invented.
//
// HANDOFF (§2.1): triage hands off, it doesn't diagnose. The link is the
// family's own FK — triage_sessions.consultation_id →
// consultation_sessions.id — written by linkTriageSessionToConsult
// (lib/telemedicine/customer.ts) when a consult is booked from a triage
// outcome. A referral-out FROM that consult is recorded in
// telemed_referrals (session_id = the consult; §5.2) — this module only
// ever READS it, to show where the handoff chain ended. No telemed_*
// table is written here.
//
// GATED, deliberately not built: the Messages half of §9.1.2 ("Triage
// Sessions / Messages") reads triage_messages — a designed store that
// DOES NOT EXIST in the live database (same class as ai_disclosures).
// Creating it is the owner's pending ruling, so no message transcript is
// surfaced anywhere in §9; the surfaces show the collected intake, which
// is the payload that passes to the vet.
//
// Every query carries the tenant predicate in SQL; owner reads carry the
// client predicate in SQL too — nothing is listed-then-filtered.
// ============================================================================

/**
 * §9.5 disclosure (tag: pawzsly-ai-tele-triage) — VERBATIM from the
 * Pawzsly crisis-routing build (src/lib/pawzsly/context.ts,
 * TELE_TRIAGE_DISCLOSURE, branch pawzsly-crisis-routing @ 473d8e7),
 * where the same text ships in the chat. No ai_disclosures table exists
 * in the live database, so — exactly as there — this is interface copy,
 * shown on every §9 surface. The wording is Sunny's handoff framing
 * (2026-10-14): triage hands off, it doesn't diagnose.
 */
export const TELE_TRIAGE_DISCLOSURE =
  "AI tele-triage: Pawzsly collects your pet's symptoms and passes them to the veterinarian at intake — triage hands off, it doesn't diagnose. The veterinarian reviews what you shared and makes the clinical call. If your pet is struggling to breathe, has collapsed, is seizing, or may have eaten something poisonous, get to an emergency vet now."

// ---------------------------------------------------------------------------
// §10.1 crisis routing — the urgency score decides the action. This mirrors
// triageActionFor on the Pawzsly side (same normalization, same labels,
// same destinations) so no surface makes a second routing decision:
// EMERGENCY — the pipeline's top tier — offers ONLY the in-person route,
// "Find emergency vet near you" (the §19 directory in emergency mode).
// "Book a Dr" never renders at EMERGENCY. Every lower tier offers
// "Book a Dr" (the §19 book/request surface).
// ---------------------------------------------------------------------------

export type TriageAction =
  | { kind: "emergency"; label: string; href: string }
  | { kind: "book"; label: string; href: string }

/** The §19 vet directory in emergency mode: emergency / 24hr practices first, nearest first. */
export const EMERGENCY_VET_HREF =
  "/customer/health/telemedicine/directory?intent=emergency"

/** The §19 book/request surface — "Book a doctor. Or request a doc." */
export const BOOK_DOCTOR_HREF = "/customer/health/telemedicine/book"

export function triageActionFor(urgency: string | null | undefined): TriageAction {
  const tier = String(urgency ?? "").trim().toUpperCase()
  if (tier === "EMERGENCY") {
    return {
      kind: "emergency",
      label: "Find emergency vet near you",
      href: EMERGENCY_VET_HREF,
    }
  }
  return { kind: "book", label: "Book a Dr", href: BOOK_DOCTOR_HREF }
}

/**
 * The action a specific session offers. The book action carries the
 * session id (?triage=<id>) — the §19 book page consumes exactly that
 * parameter and files it with the consult, which is what links the
 * session (the §2.1 handoff). The emergency action never carries it: an
 * emergency routes in person, not into a booking.
 */
export function triageActionForSession(session: {
  id: string
  aiUrgency: string | null
}): TriageAction {
  const action = triageActionFor(session.aiUrgency)
  if (action.kind === "book") {
    return { ...action, href: `${BOOK_DOCTOR_HREF}?triage=${session.id}` }
  }
  return action
}

/** The pipeline's urgency tiers, highest first — queue order and filters. */
export const TRIAGE_URGENCY_TIERS = ["EMERGENCY", "URGENT", "ROUTINE", "INFO"] as const

// ---------------------------------------------------------------------------
// Coverage — the disposition model's location fact (architecture
// document §2: the disposition is "chosen by the safety gate first, then
// location and species"). The covered set is DATA, read here from the
// same store the §19 booking gate enforces: clinical.state_vcpr_rules.
// A state is covered when its rule allows virtual VCPR establishment
// (virtual_vcpr_allowed — true in exactly 11 jurisdictions at the
// 2026-10-23 live read: AZ, CA, DC, FL, ID, NJ, OH, RI, VA, VT, WA —
// the document's "11 states"), or when this client+pet already holds
// an active virtual_vcprs record (the gate's follow-up rule: follow-
// ups ride the record into states whose rule bars NEW establishment).
// No state supplied, or no rule row for it, is "unknown" — never
// dressed as covered (resolveDisposition in triage-disposition.ts
// decides what each case means; this reader only reports the fact).
// ---------------------------------------------------------------------------

export async function getTriageCoverage(
  client: pg.Client,
  args: {
    stateCode: string | null
    identity?: TelemedIdentity | null
    crmPetId?: string | null
  },
): Promise<TriageCoverage> {
  const code = args.stateCode ? args.stateCode.toUpperCase() : null
  if (!code) return { kind: "unknown" }
  const rule = await getVcprRule(client, code)
  if (!rule) return { kind: "unknown" }
  const stateName = rule.stateName || stateNameFor(code) || code
  if (rule.virtualVcprAllowed) {
    return {
      kind: "covered",
      stateCode: code,
      stateName,
      via: "virtual_vcpr_allowed",
    }
  }
  if (args.identity && args.crmPetId) {
    const vcpr = await activeVcprFor(client, args.identity, args.crmPetId)
    if (vcpr) {
      return {
        kind: "covered",
        stateCode: code,
        stateName,
        via: "active_vcpr",
      }
    }
  }
  return { kind: "outside", stateCode: code, stateName }
}

/**
 * Where a session sits in the §2.1 handoff chain, derived from its own
 * columns (+ the referral-out read on the linked consult):
 *   intake          — collected; no escalation recorded, no consult linked
 *   escalated       — the pipeline escalated it (escalated_to_booking)
 *                     but no consult carries the link yet
 *   linked_consult  — consultation_id set: the intake rides that consult
 *   referral_routed — the linked consult was referred out to a local
 *                     practice (telemed_referrals, §5.2 — read-only here)
 */
export type TriageHandoffState =
  | "intake"
  | "escalated"
  | "linked_consult"
  | "referral_routed"

export interface TriageSessionSummary {
  id: string
  petId: string | null
  petName: string | null
  symptomsText: string
  aiUrgency: string | null
  redFlags: string[]
  escalatedToBooking: boolean
  consultationId: string | null
  handoff: TriageHandoffState
  createdAt: string
  action: TriageAction
}

export interface TriageReferral {
  id: string
  practiceName: string | null
  specialty: string | null
  status: string
  sentAt: string | null
}

export interface TriageSessionDetail extends TriageSessionSummary {
  aiRecommendation: string | null
  aiModel: string | null
  followUpQuestions: string[]
  retrievedDocIds: string[]
  clientId: string | null
  linkedConsult: {
    id: string
    status: string
    vetName: string | null
    petName: string | null
  } | null
  referral: TriageReferral | null
}

const TRIAGE_SELECT = `
  SELECT t.id, t.client_id, t.pet_id, t.symptoms_text, t.ai_urgency,
         t.ai_recommendation, t.ai_model, t.escalated_to_booking,
         t.consultation_id, t.created_at, t.retrieved_doc_ids,
         t.red_flags, t.follow_up_questions,
         p.name AS pet_name,
         cs.status AS consult_status,
         COALESCE(v.display_name, NULLIF(TRIM(COALESCE(v.first_name,'') || ' ' || COALESCE(v.last_name,'')), '')) AS consult_vet_name,
         cp.name AS consult_pet_name,
         rf.id AS referral_id, rf.external_practice_name AS referral_practice,
         rf.specialty AS referral_specialty, rf.status AS referral_status,
         rf.sent_at AS referral_sent_at
    FROM clinical.triage_sessions t
    LEFT JOIN public.crm_pets p
      ON p.id = t.pet_id AND p.tenant_id = t.tenant_id
    LEFT JOIN clinical.consultation_sessions cs
      ON cs.id = t.consultation_id AND cs.tenant_id = t.tenant_id
    LEFT JOIN clinical.veterinarians v ON v.id = cs.vet_id
    LEFT JOIN public.crm_pets cp
      ON cp.id = cs.pet_id AND cp.tenant_id = cs.tenant_id
    LEFT JOIN LATERAL (
      SELECT r.id, r.external_practice_name, r.specialty, r.status, r.sent_at
        FROM clinical.telemed_referrals r
       WHERE r.session_id = t.consultation_id AND r.tenant_id = t.tenant_id
       ORDER BY r.created_at DESC
       LIMIT 1
    ) rf ON true`

function handoffOf(r: any): TriageHandoffState {
  if (r.consultation_id) return r.referral_id ? "referral_routed" : "linked_consult"
  if (r.escalated_to_booking) return "escalated"
  return "intake"
}

function shapeSummary(r: any): TriageSessionSummary {
  const base = {
    id: r.id,
    petId: r.pet_id ?? null,
    petName: r.pet_name ?? null,
    symptomsText: r.symptoms_text,
    aiUrgency: r.ai_urgency ?? null,
    redFlags: Array.isArray(r.red_flags) ? r.red_flags.map(String) : [],
    escalatedToBooking: Boolean(r.escalated_to_booking),
    consultationId: r.consultation_id ?? null,
    handoff: handoffOf(r),
    createdAt: r.created_at,
  }
  return { ...base, action: triageActionForSession(base) }
}

function shapeDetail(r: any): TriageSessionDetail {
  return {
    ...shapeSummary(r),
    aiRecommendation: r.ai_recommendation ?? null,
    aiModel: r.ai_model ?? null,
    followUpQuestions: Array.isArray(r.follow_up_questions)
      ? r.follow_up_questions.map(String)
      : [],
    retrievedDocIds: Array.isArray(r.retrieved_doc_ids)
      ? r.retrieved_doc_ids.map(String)
      : [],
    clientId: r.client_id ?? null,
    linkedConsult: r.consultation_id
      ? {
          id: r.consultation_id,
          status: r.consult_status ?? "unknown",
          vetName: r.consult_vet_name ?? null,
          petName: r.consult_pet_name ?? null,
        }
      : null,
    referral: r.referral_id
      ? {
          id: r.referral_id,
          practiceName: r.referral_practice ?? null,
          specialty: r.referral_specialty ?? null,
          status: r.referral_status,
          sentAt: r.referral_sent_at ?? null,
        }
      : null,
  }
}

const QUEUE_ORDER = `
  ORDER BY CASE UPPER(COALESCE(t.ai_urgency, ''))
             WHEN 'EMERGENCY' THEN 0 WHEN 'URGENT' THEN 1
             WHEN 'ROUTINE' THEN 2 WHEN 'INFO' THEN 3 ELSE 4 END,
           t.created_at DESC`

export interface TriageQueueCounts {
  total: number
  byUrgency: Record<string, number>
  unlinked: number
  emergencies: number
}

/**
 * The §9.1.2 session queue — every triage session in the tenant, highest
 * urgency first. Staff/vet face: the caller is gated at the route (portal
 * scopes admin / employee / vet); tenant scoping lives here, in SQL.
 */
export async function listTriageQueue(
  client: pg.Client,
  filters: { urgency?: string | null } = {},
): Promise<{ sessions: TriageSessionSummary[]; counts: TriageQueueCounts }> {
  const tenant = MASTER_TENANT()
  const params: any[] = [tenant]
  let urgencyClause = ""
  if (filters.urgency) {
    params.push(filters.urgency.toUpperCase())
    urgencyClause = ` AND UPPER(COALESCE(t.ai_urgency, '')) = $${params.length}`
  }
  const res = await client.query(
    `${TRIAGE_SELECT}
      WHERE t.tenant_id = $1${urgencyClause}
      ${QUEUE_ORDER}
      LIMIT 200`,
    params,
  )
  const cnt = await client.query(
    `SELECT COALESCE(UPPER(ai_urgency), 'UNKNOWN') AS tier, COUNT(*)::int AS n,
            COUNT(*) FILTER (WHERE consultation_id IS NULL)::int AS unlinked
       FROM clinical.triage_sessions
      WHERE tenant_id = $1
      GROUP BY COALESCE(UPPER(ai_urgency), 'UNKNOWN')`,
    [tenant],
  )
  const counts: TriageQueueCounts = {
    total: 0,
    byUrgency: {},
    unlinked: 0,
    emergencies: 0,
  }
  for (const row of cnt.rows) {
    counts.total += row.n
    counts.byUrgency[row.tier] = row.n
    counts.unlinked += row.unlinked
    if (row.tier === "EMERGENCY") counts.emergencies = row.n
  }
  return { sessions: res.rows.map(shapeSummary), counts }
}

/** One session for the staff/vet face (tenant predicate in SQL). */
export async function getTriageSession(
  client: pg.Client,
  sessionId: string,
): Promise<TriageSessionDetail | null> {
  const res = await client.query(
    `${TRIAGE_SELECT} WHERE t.tenant_id = $1 AND t.id = $2 LIMIT 1`,
    [MASTER_TENANT(), sessionId],
  )
  return res.rows[0] ? shapeDetail(res.rows[0]) : null
}

/**
 * The owner's own triage sessions (tenant + client predicates in SQL).
 * triage_sessions.client_id lives in the family's uuid identity space —
 * the same crm_customers.id the consult records carry (§19 identity).
 * Sessions the pipeline collected without an identity (all 32 live rows
 * today) belong to no owner and appear only on the staff queue.
 */
export async function listMyTriageSessions(
  client: pg.Client,
  identity: TelemedIdentity,
): Promise<TriageSessionSummary[]> {
  if (!identity.crmCustomerId) return []
  const res = await client.query(
    `${TRIAGE_SELECT}
      WHERE t.tenant_id = $1 AND t.client_id = $2
      ${QUEUE_ORDER}`,
    [MASTER_TENANT(), identity.crmCustomerId],
  )
  return res.rows.map(shapeSummary)
}

/** One of the owner's own sessions (ownership enforced in SQL). */
export async function getMyTriageSession(
  client: pg.Client,
  identity: TelemedIdentity,
  sessionId: string,
): Promise<TriageSessionDetail | null> {
  if (!identity.crmCustomerId) return null
  const res = await client.query(
    `${TRIAGE_SELECT}
      WHERE t.tenant_id = $1 AND t.client_id = $2 AND t.id = $3 LIMIT 1`,
    [MASTER_TENANT(), identity.crmCustomerId, sessionId],
  )
  return res.rows[0] ? shapeDetail(res.rows[0]) : null
}

// ---------------------------------------------------------------------------
// Vet-lead creation from a triage session — the designed path (§9 hands
// off; clinical.vet_leads is the store partner vets work from, and its
// triage_session_id column is the family's own link). Until now the
// only writer was the standalone intake form (POST /api/vet-leads) and
// no triage session ever produced a lead. This writer runs the same
// store under the same rules:
//   - Consent is a hard gate, recorded as data (consent_to_contact +
//     consent_at) — no consent, no lead, exactly like every other
//     vet_leads writer.
//   - The lead inherits the session's own facts: urgency tier,
//     symptoms, AI recommendation, and — when the session carries
//     identity — the owner's contact and the pet's name/species/breed
//     from the CRM records. Caller-supplied contact fields win (a guest
//     session has no identity to inherit).
//   - One lead per session: a second call returns the existing lead
//     rather than duplicating the intake.
// Trust basis: the session id is the unguessable uuid of the
// session-token model (see linkTriageSessionToConsult).
// ---------------------------------------------------------------------------

export interface CreateTriageLeadInput {
  sessionId: string
  consent: boolean
  ownerName?: string | null
  ownerEmail?: string | null
  ownerPhone?: string | null
  ownerZip?: string | null
}

export type CreateTriageLeadResult =
  | { ok: true; id: string; existing: boolean }
  | {
      ok: false
      code: "CONSENT_REQUIRED" | "SESSION_NOT_FOUND" | "CONTACT_REQUIRED"
    }

const LEAD_URGENCIES = new Set(["EMERGENCY", "URGENT", "ROUTINE", "INFO"])

export async function createVetLeadForTriageSession(
  client: pg.Client,
  input: CreateTriageLeadInput,
): Promise<CreateTriageLeadResult> {
  if (input.consent !== true) return { ok: false, code: "CONSENT_REQUIRED" }
  const tenant = MASTER_TENANT()

  const existing = await client.query(
    `SELECT id FROM clinical.vet_leads
      WHERE tenant_id = $1 AND triage_session_id = $2
      ORDER BY created_at ASC LIMIT 1`,
    [tenant, input.sessionId],
  )
  if (existing.rows[0]?.id) {
    return { ok: true, id: String(existing.rows[0].id), existing: true }
  }

  const ses = await client.query(
    `SELECT t.id, t.symptoms_text, t.ai_urgency, t.ai_recommendation,
            t.client_id, t.pet_id,
            NULLIF(TRIM(COALESCE(c.first_name, '') || ' ' || COALESCE(c.last_name, '')), '') AS owner_name,
            c.email AS owner_email,
            COALESCE(c.mobile_phone, c.phone) AS owner_phone,
            p.name AS pet_name, p.species AS pet_species, p.breed AS pet_breed
       FROM clinical.triage_sessions t
       LEFT JOIN public.crm_customers c
         ON c.id = t.client_id AND c.tenant_id = t.tenant_id
       LEFT JOIN public.crm_pets p
         ON p.id = t.pet_id AND p.tenant_id = t.tenant_id
      WHERE t.tenant_id = $1 AND t.id = $2 LIMIT 1`,
    [tenant, input.sessionId],
  )
  const s = ses.rows[0]
  if (!s) return { ok: false, code: "SESSION_NOT_FOUND" }

  const ownerName = input.ownerName || s.owner_name || null
  const ownerEmail = input.ownerEmail || s.owner_email || null
  const ownerPhone = input.ownerPhone || s.owner_phone || null
  if (!ownerName || (!ownerEmail && !ownerPhone)) {
    return { ok: false, code: "CONTACT_REQUIRED" }
  }
  const urgency = LEAD_URGENCIES.has(String(s.ai_urgency || "").toUpperCase())
    ? String(s.ai_urgency).toUpperCase()
    : "ROUTINE"

  const ins = await client.query(
    `INSERT INTO clinical.vet_leads
       (tenant_id, triage_session_id, owner_name, owner_phone, owner_email,
        owner_zip, pet_name, pet_species, pet_breed, urgency,
        symptoms_summary, ai_recommendation, consent_to_contact, consent_at,
        status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, true, now(), 'new')
     RETURNING id`,
    [
      tenant,
      s.id,
      ownerName,
      ownerPhone,
      ownerEmail,
      input.ownerZip || null,
      s.pet_name || null,
      s.pet_species || null,
      s.pet_breed || null,
      urgency,
      String(s.symptoms_text || "").slice(0, 2000),
      s.ai_recommendation || null,
    ],
  )
  const newLeadId = String(ins.rows[0].id)
  // Deliver to the state's ACTIVE referral partners (referral-
  // delivery.ts) — fail-soft: delivery never un-writes the lead.
  await deliverLeadQuietly(client, newLeadId, { actorType: "system" })
  return { ok: true, id: newLeadId, existing: false }
}
