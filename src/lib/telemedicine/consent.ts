import "server-only"
import type pg from "pg"
import {
  MASTER_TENANT,
  type TelemedIdentity,
} from "@/lib/telemedicine/customer"
import type { TelemedVetActor } from "@/lib/telemedicine/prescriptions"
import {
  writeTelemedAudit,
  requestIp,
  requestUserAgent,
} from "@/lib/telemedicine/audit"

// ============================================================================
// telemedicine/consent.ts — Telemedicine §10.3: "Client consent
// (includes VCPR log)" — the consent LOG (read face) + the recording-
// consent writer. §10.2 (after-hours coverage) is NOT here: no
// coverage store exists in any schema and no text defines its
// semantics — see the module report; that leaf waits on Sunny's
// schema call, and it is not this file's to invent.
//
// CENSUS (live schema + code, 2026-10-14) — what §10.3 already was
// before this lib, and what was missing:
//
//   CAPTURE IS WIRED at booking. The §19 booking page carries the
//   consent checkbox ("I consent to a telemedicine consult for my
//   pet…"); POST /api/customer/telemedicine/consults refuses unless
//   the body carries consent === true; bookConsult stamps the record:
//   consultation_sessions.consent_telemedicine = true and
//   consent_at = now(). The consent RECORD therefore exists — as
//   designed fields on the session row.
//
//   THE LOG HAD NO READER. Nothing anywhere read consent_telemedicine,
//   consent_at, or consent_recording back: CONSULT_SELECT did not even
//   surface them, so neither the client who gave the consent nor the
//   vet who acts under it could see the record. The admin data graph
//   names this surface — "Owner consent records → M5, M11" (both read)
//   — and it did not exist. This lib is that read.
//
//   consent_recording HAD NO WRITER. The field is on the store
//   (boolean, default false) and no flow ever set it. The writer
//   below is its first: the client records (or withdraws) recording
//   consent for their OWN consult while it is upcoming or live
//   (status booked / in_progress — the store's CHECK vocabulary).
//   A closed consult's consent record is history and is not
//   rewritten; the refusal is honest about why.
//
//   THE VCPR LOG RIDES THE SAME READ. The leaf's own words —
//   "(includes VCPR log)". The VCPR a consent rode on is the
//   session's vcpr_id → virtual_vcprs row (§2.1's store; its vet-side
//   viewer is vcprs.ts). Each log entry carries that record when one
//   is stamped, so the consent and the VCPR it relied on read as one
//   entry — the coordination view §10 names.
//
//   THE GRAPH'S NAMED STORE WAS NEVER CREATED. The admin data graph's
//   H3 row names a `customer_consents` table; information_schema
//   (all schemas, 2026-10-14) holds no such table — the only consent
//   stores in the database are the LMS family's (lms.consent_records
//   et al., a different domain) and these session fields. The fields
//   above are the consent store as built; this lib builds on them
//   and does not invent the graph's table.
//
//   Audit — the one mutation (recording consent) writes
//   telemed_audit_log through writeTelemedAudit (audit.ts — HIPAA
//   standard, actor ID-tagged): consent.recording_granted /
//   consent.recording_revoked, keyed on the session. An unchanged
//   value is not a mutation: no write, no audit row (vcprs.ts's
//   duplicate discipline). The log READS are the owner's / the vet's
//   own scoped indexes — not logged, per audit.ts's line (lightweight
//   self-indexes are not disclosures).
// ============================================================================

export interface ConsentVcpr {
  id: string
  stateCode: string
  establishedAt: string
  expiresAt: string
  isActive: boolean
  vetId: string
}

export interface ConsentLogEntry {
  sessionId: string
  petId: string
  petName: string | null
  vetId: string | null
  vetName: string | null
  patientState: string
  sessionStatus: string
  consentTelemedicine: boolean
  consentRecording: boolean
  consentAt: string | null
  sessionCreatedAt: string
  vcpr: ConsentVcpr | null
}

const CONSENT_SELECT = `
  SELECT s.id, s.pet_id, s.vet_id, s.patient_state, s.status,
         s.consent_telemedicine, s.consent_recording, s.consent_at,
         s.created_at,
         COALESCE(v.display_name, NULLIF(TRIM(COALESCE(v.first_name,'') || ' ' || COALESCE(v.last_name,'')), '')) AS vet_name,
         p.name AS pet_name,
         vc.id AS vcpr_id, vc.state_code AS vcpr_state_code,
         vc.established_at AS vcpr_established_at,
         vc.expires_at AS vcpr_expires_at,
         vc.is_active AS vcpr_is_active, vc.vet_id AS vcpr_vet_id
    FROM clinical.consultation_sessions s
    LEFT JOIN clinical.veterinarians v ON v.id = s.vet_id
    LEFT JOIN public.crm_pets p ON p.id = s.pet_id
    LEFT JOIN clinical.virtual_vcprs vc ON vc.id = s.vcpr_id`

function shapeConsentEntry(r: any): ConsentLogEntry {
  return {
    sessionId: r.id,
    petId: r.pet_id,
    petName: r.pet_name ?? null,
    vetId: r.vet_id ?? null,
    vetName: r.vet_name ?? null,
    patientState: String(r.patient_state || "").trim(),
    sessionStatus: r.status,
    consentTelemedicine: r.consent_telemedicine === true,
    consentRecording: r.consent_recording === true,
    consentAt: r.consent_at ?? null,
    sessionCreatedAt: r.created_at,
    vcpr: r.vcpr_id
      ? {
          id: r.vcpr_id,
          stateCode: String(r.vcpr_state_code || "").trim(),
          establishedAt: r.vcpr_established_at,
          expiresAt: r.vcpr_expires_at,
          isActive: r.vcpr_is_active === true,
          vetId: r.vcpr_vet_id,
        }
      : null,
  }
}

/** The client's own consent log — every consult they consented to,
 *  with the VCPR record the consent rode on (tenant + client
 *  predicates in SQL). Sessions without a consent stamp (consent_at
 *  NULL — none can be produced by the booking flow, which requires
 *  consent) are not consent records and are not listed. */
export async function listClientConsentLog(
  client: pg.Client,
  identity: TelemedIdentity,
): Promise<ConsentLogEntry[]> {
  if (!identity.crmCustomerId) return []
  const res = await client.query(
    `${CONSENT_SELECT}
      WHERE s.tenant_id = $1 AND s.client_id = $2 AND s.consent_at IS NOT NULL
      ORDER BY s.consent_at DESC LIMIT 100`,
    [MASTER_TENANT(), identity.crmCustomerId],
  )
  return res.rows.map(shapeConsentEntry)
}

/** The vet's consent log — the consent records for consults with
 *  THIS vet (tenant + vet predicates in SQL). The vet acts under
 *  these consents; this is their read of the same records. */
export async function listVetConsentLog(
  client: pg.Client,
  vet: TelemedVetActor,
): Promise<ConsentLogEntry[]> {
  const res = await client.query(
    `${CONSENT_SELECT}
      WHERE s.tenant_id = $1 AND s.vet_id = $2::uuid AND s.consent_at IS NOT NULL
      ORDER BY s.consent_at DESC LIMIT 100`,
    [MASTER_TENANT(), vet.id],
  )
  return res.rows.map(shapeConsentEntry)
}

/** One of the client's own consent-log entries by session id
 *  (ownership enforced in SQL); null when it isn't theirs. */
export async function getClientConsentEntry(
  client: pg.Client,
  identity: TelemedIdentity,
  sessionId: string,
): Promise<ConsentLogEntry | null> {
  if (!identity.crmCustomerId) return null
  const res = await client.query(
    `${CONSENT_SELECT}
      WHERE s.tenant_id = $1 AND s.client_id = $2 AND s.id = $3 LIMIT 1`,
    [MASTER_TENANT(), identity.crmCustomerId, sessionId],
  )
  return res.rows[0] ? shapeConsentEntry(res.rows[0]) : null
}

export type SetRecordingConsentResult =
  | { ok: true; entry: ConsentLogEntry; changed: boolean }
  | {
      ok: false
      error: "consult_not_found" | "consult_closed"
      status?: string
    }

/**
 * Record (or withdraw) the client's recording consent for their own
 * consult — consent_recording's first writer. Only while the consult
 * is upcoming or live (booked / in_progress): a closed consult's
 * consent record stands as history. Stamping the value the record
 * already carries changes nothing — the entry is returned unchanged
 * and no audit row is written. A real change is audited
 * (consent.recording_granted / consent.recording_revoked).
 */
export async function setRecordingConsent(
  client: pg.Client,
  identity: TelemedIdentity,
  actorAuthUserId: string | null,
  req: Request,
  sessionId: string,
  granted: boolean,
): Promise<SetRecordingConsentResult> {
  if (!identity.crmCustomerId) return { ok: false, error: "consult_not_found" }
  const cur = await client.query(
    `SELECT id, pet_id, status, consent_recording
       FROM clinical.consultation_sessions
      WHERE tenant_id = $1 AND client_id = $2 AND id = $3 LIMIT 1`,
    [MASTER_TENANT(), identity.crmCustomerId, sessionId],
  )
  const row = cur.rows[0]
  if (!row) return { ok: false, error: "consult_not_found" }
  if (row.status !== "booked" && row.status !== "in_progress") {
    return { ok: false, error: "consult_closed", status: row.status }
  }
  if ((row.consent_recording === true) === granted) {
    const entry = await getClientConsentEntry(client, identity, sessionId)
    if (!entry) return { ok: false, error: "consult_not_found" }
    return { ok: true, entry, changed: false }
  }
  const upd = await client.query(
    `UPDATE clinical.consultation_sessions
        SET consent_recording = $4, updated_at = now()
      WHERE tenant_id = $1 AND client_id = $2 AND id = $3
        AND status IN ('booked', 'in_progress')
      RETURNING id`,
    [MASTER_TENANT(), identity.crmCustomerId, sessionId, granted],
  )
  if (!upd.rows[0]) return { ok: false, error: "consult_closed", status: row.status }
  await writeTelemedAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: actorAuthUserId,
    actorType: "pet_owner",
    action: granted ? "consent.recording_granted" : "consent.recording_revoked",
    consultationSessionId: sessionId,
    patientRef: row.pet_id,
    reason: granted
      ? "Client granted consent to record this consult"
      : "Client withdrew consent to record this consult",
    details: { consentRecording: granted },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  const entry = await getClientConsentEntry(client, identity, sessionId)
  if (!entry) return { ok: false, error: "consult_not_found" }
  return { ok: true, entry, changed: true }
}
