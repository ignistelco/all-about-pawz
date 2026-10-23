import "server-only"
import type pg from "pg"
import { MASTER_TENANT, searchDirectory, type DirectoryPractice } from "@/lib/telemedicine/customer"
import {
  resolveTelemedVet,
  rxSessionUser,
  type TelemedVetActor,
} from "@/lib/telemedicine/prescriptions"
import {
  writeTelemedAudit,
  requestIp,
  requestUserAgent,
} from "@/lib/telemedicine/audit"

export { resolveTelemedVet, rxSessionUser }
export type { TelemedVetActor, DirectoryPractice }

// ============================================================================
// telemedicine/referrals.ts — Telemedicine Module 5: REFERRALS (tree §5).
//
// This lib is the telemed_referrals store's FIRST writer and reader. The
// store existed with zero code references (one §19 comment names it:
// "telemed_referrals records referral-outs FROM a session"). Everything
// below was read from the live schema (information_schema + pg_constraint,
// 2026-10-14), not inferred:
//
//   telemed_referrals — tenant_id, session_id (FK → consultation_sessions),
//     vcpr_id (FK → virtual_vcprs), pet_id, client_id (logical links, no
//     FKs — the clinical family's identity pattern), referring_vet_id
//     (FK → veterinarians), practice_id (FK → vet_referrals — the public
//     practice DIRECTORY), external_practice_name, specialty, reason,
//     urgency, status, sent_at, completed_at, outcome_notes, created_at,
//     updated_at. RLS: tenant-member policies on all four verbs.
//     status CHECK: draft | sent | accepted | declined | completed |
//       cancelled — the CHECK vocabulary IS the lifecycle.
//     urgency CHECK: EMERGENCY | URGENT | ROUTINE | INFO (default
//       ROUTINE) — the platform's triage urgency vocabulary.
//
//   The target — a referral names EITHER a network practice (practice_id,
//     §5.1's referral network IS the vet_referrals directory the crisis
//     and §19 surfaces already read) OR an outside practice by name
//     (external_practice_name). Exactly one; the schema carries both
//     columns and no third shape.
//
//   The flow — a referral is the consult's disposition: the referring vet
//     authors it from their own COMPLETED consult (module 4's gate for
//     session-derived clinical records; an in-progress emergency is
//     §10.1's crisis path — the owner is sent to an ER in person — not a
//     referral record). pet/client/VCPR are COPIED from the consult
//     record, never re-asserted by the caller. The vet then SENDS it
//     (sent_at stamped; delivery to the practice is out-of-band — a
//     directory practice holds no platform account, and the schema
//     carries no receiver actor), and records the practice's response as
//     it comes back: accepted / declined, then completed with
//     outcome_notes (completed_at stamped), or cancelled while still in
//     the vet's hands (draft / sent). Terminal: declined, completed,
//     cancelled.
//
//   §5.2 Referral match (to local vet) — the patient's own state (the
//     consult's patient_state) matched against the network: active
//     practices in that state, emergency and 24-hour practices first,
//     predicates and ordering in SQL. Distance ranking is NOT built: no
//     patient-coordinate source exists on this stack (the crisis stack's
//     ZIP geocoding is not merged here) — state-local is the honest
//     match this data carries.
//
//   §5.3 Vet Care Referral Terms — the feature tree's data note points
//     referrals at a 'vet-care-referral-terms' document. No such article
//     exists in doc_articles today (searched 2026-10-14: zero referral
//     rows), so there are no terms to surface and none are fabricated
//     here; authoring belongs to the Document Center (/admin/docs).
//
//   Audit — EVERY mutation writes telemed_audit_log through
//     writeTelemedAudit (audit.ts — the trail's established writer, HIPAA
//     standard: actor ID-tagged), keyed on the referral's consultation
//     session with the referral id in details: referral.created /
//     referral.sent / referral.accepted / referral.declined /
//     referral.completed / referral.cancelled. Refusals are not
//     mutations and write no row (audit.ts's line).
// ============================================================================

export const REFERRAL_URGENCIES = ["EMERGENCY", "URGENT", "ROUTINE", "INFO"] as const
export type ReferralUrgency = (typeof REFERRAL_URGENCIES)[number]

export function isReferralUrgency(v: string): v is ReferralUrgency {
  return (REFERRAL_URGENCIES as readonly string[]).includes(v)
}

export interface VetReferral {
  id: string
  sessionId: string | null
  vcprId: string | null
  petId: string | null
  clientId: string | null
  referringVetId: string | null
  practiceId: string | null
  practiceName: string | null
  practiceCity: string | null
  practiceState: string | null
  practicePhone: string | null
  externalPracticeName: string | null
  specialty: string | null
  reason: string | null
  urgency: string
  status: string
  sentAt: string | null
  completedAt: string | null
  outcomeNotes: string | null
  createdAt: string
  updatedAt: string
}

const VET_REFERRAL_SELECT = `
  SELECT r.id, r.session_id, r.vcpr_id, r.pet_id::text AS pet_id,
         r.client_id::text AS client_id, r.referring_vet_id, r.practice_id,
         p.practice_name, p.address_city, p.address_state, p.phone,
         r.external_practice_name, r.specialty, r.reason, r.urgency,
         r.status, r.sent_at, r.completed_at, r.outcome_notes,
         r.created_at, r.updated_at
    FROM clinical.telemed_referrals r
    LEFT JOIN clinical.vet_referrals p ON p.id = r.practice_id`

function shapeVetReferral(r: any): VetReferral {
  return {
    id: r.id,
    sessionId: r.session_id ?? null,
    vcprId: r.vcpr_id ?? null,
    petId: r.pet_id ?? null,
    clientId: r.client_id ?? null,
    referringVetId: r.referring_vet_id ?? null,
    practiceId: r.practice_id ?? null,
    practiceName: r.practice_name ?? null,
    practiceCity: r.address_city ?? null,
    practiceState: r.address_state ? String(r.address_state).trim() : null,
    practicePhone: r.phone ?? null,
    externalPracticeName: r.external_practice_name ?? null,
    specialty: r.specialty ?? null,
    reason: r.reason ?? null,
    urgency: r.urgency,
    status: r.status,
    sentAt: r.sent_at ?? null,
    completedAt: r.completed_at ?? null,
    outcomeNotes: r.outcome_notes ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** The name a referral targets — directory practice or the external name. */
function targetName(ref: VetReferral): string {
  return ref.practiceName || ref.externalPracticeName || "practice"
}

async function auditReferral(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  action: string,
  ref: VetReferral,
  reason: string,
): Promise<void> {
  await writeTelemedAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: actorAuthUserId,
    actorType: "vet",
    action,
    consultationSessionId: ref.sessionId,
    patientRef: ref.petId,
    reason,
    details: {
      referralId: ref.id,
      status: ref.status,
      target: targetName(ref),
      urgency: ref.urgency,
      specialty: ref.specialty,
    },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
}

export interface CreateReferralInput {
  sessionId: string
  practiceId?: string | null
  externalPracticeName?: string | null
  specialty?: string | null
  reason: string
  urgency?: ReferralUrgency
}

export type CreateReferralResult =
  | { ok: true; referral: VetReferral }
  | {
      ok: false
      error:
        | "consult_not_found"
        | "consult_not_completed"
        | "practice_not_found"
      status?: string
    }

/**
 * Author a referral-out from a COMPLETED consult (§5's writer). The
 * consult must be the vet's own and completed — the referral is the
 * finished encounter's disposition. Identity facts (pet, client, VCPR)
 * are copied from the consult record. The target is exactly one of a
 * network practice (validated active in this tenant's directory) or an
 * external practice name.
 */
export async function createReferral(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  input: CreateReferralInput,
): Promise<CreateReferralResult> {
  const sRes = await client.query(
    `SELECT id, pet_id::text AS pet_id, client_id::text AS client_id,
            vcpr_id, status
       FROM clinical.consultation_sessions
      WHERE tenant_id = $1 AND id = $2::uuid AND vet_id = $3::uuid LIMIT 1`,
    [MASTER_TENANT(), input.sessionId, vet.id],
  )
  const session = sRes.rows[0]
  if (!session) return { ok: false, error: "consult_not_found" }
  if (session.status !== "completed") {
    return { ok: false, error: "consult_not_completed", status: session.status }
  }
  let practiceId: string | null = null
  let externalPracticeName: string | null = null
  if (input.practiceId) {
    const pRes = await client.query(
      `SELECT id FROM clinical.vet_referrals
        WHERE tenant_id = $1 AND id = $2::uuid AND is_active = true LIMIT 1`,
      [MASTER_TENANT(), input.practiceId],
    )
    if (!pRes.rows[0]) return { ok: false, error: "practice_not_found" }
    practiceId = input.practiceId
  } else {
    externalPracticeName = String(input.externalPracticeName || "").trim()
  }
  const ins = await client.query(
    `INSERT INTO clinical.telemed_referrals
       (tenant_id, session_id, vcpr_id, pet_id, client_id, referring_vet_id,
        practice_id, external_practice_name, specialty, reason, urgency,
        status)
     VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid,
             $7::uuid, $8, $9, $10, $11, 'draft')
     RETURNING id`,
    [
      MASTER_TENANT(),
      input.sessionId,
      session.vcpr_id ?? null,
      session.pet_id ?? null,
      session.client_id ?? null,
      vet.id,
      practiceId,
      externalPracticeName,
      input.specialty ?? null,
      input.reason,
      input.urgency ?? "ROUTINE",
    ],
  )
  const refId = ins.rows[0]?.id
  if (!refId) return { ok: false, error: "consult_not_found" }
  const referral = await getVetReferral(client, vet, refId)
  if (!referral) return { ok: false, error: "consult_not_found" }
  await auditReferral(
    client,
    vet,
    actorAuthUserId,
    req,
    "referral.created",
    referral,
    `referral to ${targetName(referral)} authored by ${vet.displayName} from completed consult ${input.sessionId}`,
  )
  return { ok: true, referral }
}

/** One of the vet's own referrals (ownership via referring_vet_id). */
export async function getVetReferral(
  client: pg.Client,
  vet: TelemedVetActor,
  referralId: string,
): Promise<VetReferral | null> {
  const res = await client.query(
    `${VET_REFERRAL_SELECT}
      WHERE r.tenant_id = $1 AND r.id = $2::uuid AND r.referring_vet_id = $3::uuid
      LIMIT 1`,
    [MASTER_TENANT(), referralId, vet.id],
  )
  return res.rows[0] ? shapeVetReferral(res.rows[0]) : null
}

/** The vet's authored referrals, newest first (optionally one consult's). */
export async function listVetReferrals(
  client: pg.Client,
  vet: TelemedVetActor,
  sessionId?: string | null,
): Promise<VetReferral[]> {
  const params: unknown[] = [MASTER_TENANT(), vet.id]
  let sql = `${VET_REFERRAL_SELECT}
      WHERE r.tenant_id = $1 AND r.referring_vet_id = $2::uuid`
  if (sessionId) {
    params.push(sessionId)
    sql += ` AND r.session_id = $3::uuid`
  }
  sql += ` ORDER BY r.created_at DESC LIMIT 100`
  const res = await client.query(sql, params)
  return res.rows.map(shapeVetReferral)
}

export type ReferralTransitionResult =
  | { ok: true; referral: VetReferral }
  | { ok: false; error: "not_found" | "bad_state"; status?: string }

/** Send a draft referral to its practice (draft → sent, sent_at stamped). */
export async function sendReferral(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  referralId: string,
): Promise<ReferralTransitionResult> {
  const current = await getVetReferral(client, vet, referralId)
  if (!current) return { ok: false, error: "not_found" }
  if (current.status !== "draft") {
    return { ok: false, error: "bad_state", status: current.status }
  }
  await client.query(
    `UPDATE clinical.telemed_referrals
        SET status = 'sent', sent_at = now(), updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid AND referring_vet_id = $3::uuid`,
    [MASTER_TENANT(), referralId, vet.id],
  )
  const referral = await getVetReferral(client, vet, referralId)
  if (!referral) return { ok: false, error: "not_found" }
  await auditReferral(
    client,
    vet,
    actorAuthUserId,
    req,
    "referral.sent",
    referral,
    `referral sent to ${targetName(referral)} by ${vet.displayName}`,
  )
  return { ok: true, referral }
}

export type AdvanceReferralAction = "accept" | "decline" | "complete"

/**
 * Record the practice's response and the referral's completion, as the
 * referring vet learns of them (the schema's only actor — directory
 * practices hold no accounts): sent → accepted / declined (declined is
 * terminal), accepted → completed (completed_at stamped, outcome notes
 * recorded).
 */
export async function advanceReferral(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  referralId: string,
  action: AdvanceReferralAction,
  outcomeNotes?: string | null,
): Promise<ReferralTransitionResult> {
  const current = await getVetReferral(client, vet, referralId)
  if (!current) return { ok: false, error: "not_found" }
  const notes = outcomeNotes?.trim() ? outcomeNotes.trim() : null
  if (action === "accept") {
    if (current.status !== "sent") {
      return { ok: false, error: "bad_state", status: current.status }
    }
    await client.query(
      `UPDATE clinical.telemed_referrals
          SET status = 'accepted', updated_at = now()
        WHERE tenant_id = $1 AND id = $2::uuid AND referring_vet_id = $3::uuid`,
      [MASTER_TENANT(), referralId, vet.id],
    )
  } else if (action === "decline") {
    if (current.status !== "sent") {
      return { ok: false, error: "bad_state", status: current.status }
    }
    await client.query(
      `UPDATE clinical.telemed_referrals
          SET status = 'declined', outcome_notes = COALESCE($4, outcome_notes),
              updated_at = now()
        WHERE tenant_id = $1 AND id = $2::uuid AND referring_vet_id = $3::uuid`,
      [MASTER_TENANT(), referralId, vet.id, notes],
    )
  } else {
    if (current.status !== "accepted") {
      return { ok: false, error: "bad_state", status: current.status }
    }
    await client.query(
      `UPDATE clinical.telemed_referrals
          SET status = 'completed', completed_at = now(),
              outcome_notes = COALESCE($4, outcome_notes), updated_at = now()
        WHERE tenant_id = $1 AND id = $2::uuid AND referring_vet_id = $3::uuid`,
      [MASTER_TENANT(), referralId, vet.id, notes],
    )
  }
  const referral = await getVetReferral(client, vet, referralId)
  if (!referral) return { ok: false, error: "not_found" }
  const auditAction =
    action === "accept"
      ? "referral.accepted"
      : action === "decline"
        ? "referral.declined"
        : "referral.completed"
  await auditReferral(
    client,
    vet,
    actorAuthUserId,
    req,
    auditAction,
    referral,
    `referral to ${targetName(referral)} ${auditAction.slice("referral.".length)} — recorded by ${vet.displayName}`,
  )
  return { ok: true, referral }
}

/** Cancel a referral still in the vet's hands (draft / sent → cancelled). */
export async function cancelReferral(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  referralId: string,
): Promise<ReferralTransitionResult> {
  const current = await getVetReferral(client, vet, referralId)
  if (!current) return { ok: false, error: "not_found" }
  if (current.status !== "draft" && current.status !== "sent") {
    return { ok: false, error: "bad_state", status: current.status }
  }
  await client.query(
    `UPDATE clinical.telemed_referrals
        SET status = 'cancelled', updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid AND referring_vet_id = $3::uuid`,
    [MASTER_TENANT(), referralId, vet.id],
  )
  const referral = await getVetReferral(client, vet, referralId)
  if (!referral) return { ok: false, error: "not_found" }
  await auditReferral(
    client,
    vet,
    actorAuthUserId,
    req,
    "referral.cancelled",
    referral,
    `referral to ${targetName(referral)} cancelled by ${vet.displayName}`,
  )
  return { ok: true, referral }
}

/**
 * §5.1 — the referral network: the tenant's active directory practices
 * (vet_referrals) — the same read the §19 directory surface runs; a
 * referral targets one of these practices or an external name.
 */
export async function listReferralNetwork(
  client: pg.Client,
  filters: { q?: string; state?: string; region?: string; emergency?: boolean },
): Promise<DirectoryPractice[]> {
  return searchDirectory(client, filters)
}

export interface ReferralMatch {
  patientState: string
  practices: DirectoryPractice[]
}

/**
 * §5.2 — referral match (to local vet): the network practices local to
 * the patient on one of the vet's own consults — the consult's
 * patient_state matched against practice addresses, emergency and
 * 24-hour practices first. Predicates and ordering in SQL.
 */
export async function matchLocalPractices(
  client: pg.Client,
  vet: TelemedVetActor,
  sessionId: string,
): Promise<ReferralMatch | null> {
  const sRes = await client.query(
    `SELECT patient_state FROM clinical.consultation_sessions
      WHERE tenant_id = $1 AND id = $2::uuid AND vet_id = $3::uuid LIMIT 1`,
    [MASTER_TENANT(), sessionId, vet.id],
  )
  const session = sRes.rows[0]
  if (!session) return null
  const patientState = String(session.patient_state || "").trim().toUpperCase()
  if (!patientState) return { patientState, practices: [] }
  const res = await client.query(
    `SELECT id, practice_name, address_city, address_state, address_zip,
            region, phone, website, is_emergency, is_24hr, specialties,
            hours_summary
       FROM clinical.vet_referrals
      WHERE tenant_id = $1 AND is_active = true AND address_state = $2
        AND COALESCE(TRIM(practice_name), '') <> ''
        AND COALESCE(TRIM(website), '') <> ''
        AND phone IS NOT NULL AND length(phone) >= 10
      ORDER BY is_emergency DESC, is_24hr DESC, practice_name ASC
      LIMIT 200`,
    [MASTER_TENANT(), patientState],
  )
  return {
    patientState,
    practices: res.rows.map((r: any) => ({
      id: r.id,
      practiceName: r.practice_name,
      city: r.address_city,
      state: r.address_state,
      zip: r.address_zip ?? null,
      region: r.region,
      phone: r.phone ?? null,
      website: r.website ?? null,
      isEmergency: r.is_emergency,
      is24hr: r.is_24hr,
      specialties: Array.isArray(r.specialties) ? r.specialties : [],
      hoursSummary: r.hours_summary ?? null,
      distanceMiles: null,
    })),
  }
}
