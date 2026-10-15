import "server-only"
import type pg from "pg"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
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
export type { TelemedVetActor }

// ============================================================================
// telemedicine/quality.ts — Telemedicine §11: CLINICAL QUALITY (tree §11 —
// 11.1 Quality assurance ⚡ M11,M7 · 11.2 Peer review ⚡ M11 ·
// 11.3 Incident reporting ⚡ M11,M13 · 11.4 Clinical audits ⚡ M11,M7).
//
// CENSUS (2026-10-14, live schema read from information_schema +
// pg_constraint, code grep across src/): both designed §11 stores
// existed with ZERO readers and ZERO writers anywhere:
//
//   telemed_quality_flags — tenant_id, target_type, target_id,
//     vet_id (FK → veterinarians, ON DELETE SET NULL — the vet the flag
//     CONCERNS), flag_type (free text, NOT NULL — no CHECK), severity,
//     status, raised_by (plain uuid — the raiser), notes, resolved_at,
//     created_at, updated_at. 0 rows at census.
//     severity CHECK: info | warning | serious | critical.
//     status CHECK: open | acknowledged | resolved | dismissed —
//       the CHECK vocabulary IS the lifecycle (below).
//     target_type CHECK: vet | session | prescription | pharmacy.
//
//   telemed_incidents — tenant_id, session_id (FK →
//     consultation_sessions, SET NULL), prescription_id (FK →
//     prescriptions, SET NULL), reporter_type, reporter_vet_id (FK →
//     veterinarians, SET NULL), reporter_user_id, incident_type (free
//     text, NOT NULL), severity, description (NOT NULL), contains_phi,
//     status, reviewed_by, reviewed_at, resolution_notes, created_at,
//     updated_at. RLS: tenant-member policies on all four verbs (both
//     stores). 0 rows at census.
//     reporter_type CHECK: vet | pharmacy | customer | staff | system.
//     severity CHECK: low | medium | high | critical.
//     status CHECK: open | under_review | resolved | closed.
//
//   No clinical_audits table and no peer-review store exist in any
//   schema (the original tree names clinical_audits under /vet/admin —
//   it was never created); §11.4's audit act rides these stores' review
//   faces over the telemed_audit_log trail, and §11.2's peer review
//   rides the flag store (below). Neither gap is filled by invention.
//
// THE ACTORS (the tree + the admin data graph, quoted):
//   Data graph, "Admin writes → Telemed sees": "Clinical quality flags
//     ← M11 Admin" and "Incident reviews ← M11 Admin"; "Telemed writes
//     → Admin sees": "Incident reports → M11". The original tree puts
//     both faces at /vet/admin/clinical-quality and /vet/admin/incidents
//     under "/vet/admin (clinical ops)" with "RLS: admin role only".
//   So: quality flags are RAISED by admin (clinical ops) and SEEN by
//   the vet they concern; incidents are REPORTED by the telemed side
//   (the store's reporter_type defaults to 'vet' and this build's filer
//   is the vet) and REVIEWED by admin, whose decision stamps the
//   store's own reviewed_by / reviewed_at / resolution_notes columns.
//
//   §11.2 Peer review — the tree names the leaf (M11) and no source
//   names its decider. The flag store is §11's only review store, and
//   its raised_by column is actor-neutral, so a peer review IS a flag
//   whose flag_type is 'peer_review' and whose raiser is a vet who
//   PARTICIPATED in the reviewed consult — the session's own vet, or a
//   vet linked to the session by telemed_session_assignments (either
//   direction: a handoff's sender and receiver both participated).
//   The flag's vet_id (subject) is the session's vet. DECISIONS on
//   peer-raised flags follow the section's only stated decision line —
//   admin decides, as with admin-raised flags — but that is this
//   build's reading, not a quoted one: whether peer review is decided
//   by admin or stands as an advisory record between peers is SUNNY'S
//   open question (named in the module report, not buried here). The
//   subject vet's acknowledge act is built either way.
//
// THE LIFECYCLES (the CHECKs' vocabularies, nothing invented):
//   Flags: open → acknowledged (the subject vet's act — the store
//     carries no acknowledger column, so the actor rides the audit row)
//     → resolved | dismissed (admin's decision; resolved_at stamps BOTH
//     terminal states — it is the disposition stamp the store carries;
//     the decision's reasoning rides the audit row, the store having no
//     decision-notes column — the raiser's notes are never overwritten).
//   Incidents: open → under_review (admin takes review; reviewed_by /
//     reviewed_at stamped) → resolved (resolution_notes REQUIRED —
//     the store's own resolution field; review stamps filled if the
//     resolve is the first admin touch) → closed (admin closes the
//     record). A resolved incident is not re-openable here — the CHECK
//     names no reopened state.
//
// FACTS vs ASSERTIONS: a flag's vet_id is DERIVED from its target (a
//   vet target is its own subject; a session target takes the session's
//   vet; a prescription target takes its session's vet — prescriptions
//   carry no vet column, ownership rides the session, module 4's
//   pattern; a pharmacy target concerns no vet). An incident's session
//   and prescription links are validated against the filer's
//   participation — a vet cannot attach a consult they took no part in.
//   flag_type / incident_type are the caller's words (the stores CHECK
//   neither) except 'peer_review', which this lib stamps itself.
//
// Audit — EVERY mutation writes telemed_audit_log through
//   writeTelemedAudit (HIPAA standard: actor ID-tagged): quality_flag.
//   raised / .acknowledged / .resolved / .dismissed, incident.reported /
//   .review_started / .resolved / .closed — keyed on the record's
//   consultation session when it carries one, the record id in details
//   always. Refusals are not mutations and write no row.
// ============================================================================

export const FLAG_SEVERITIES = ["info", "warning", "serious", "critical"] as const
export type FlagSeverity = (typeof FLAG_SEVERITIES)[number]

export const FLAG_TARGET_TYPES = [
  "vet",
  "session",
  "prescription",
  "pharmacy",
] as const
export type FlagTargetType = (typeof FLAG_TARGET_TYPES)[number]

export const INCIDENT_SEVERITIES = ["low", "medium", "high", "critical"] as const
export type IncidentSeverity = (typeof INCIDENT_SEVERITIES)[number]

export function isFlagSeverity(v: string): v is FlagSeverity {
  return (FLAG_SEVERITIES as readonly string[]).includes(v)
}
export function isFlagTargetType(v: string): v is FlagTargetType {
  return (FLAG_TARGET_TYPES as readonly string[]).includes(v)
}
export function isIncidentSeverity(v: string): v is IncidentSeverity {
  return (INCIDENT_SEVERITIES as readonly string[]).includes(v)
}

// ---------------------------------------------------------------------------
// Quality flags
// ---------------------------------------------------------------------------

export interface QualityFlag {
  id: string
  targetType: string
  targetId: string
  vetId: string | null
  flagType: string
  severity: string
  status: string
  raisedBy: string | null
  notes: string | null
  resolvedAt: string | null
  createdAt: string
  updatedAt: string
}

const QUALITY_FLAG_SELECT = `
  SELECT id, target_type, target_id::text AS target_id,
         vet_id::text AS vet_id, flag_type, severity, status,
         raised_by::text AS raised_by, notes, resolved_at,
         created_at, updated_at
    FROM clinical.telemed_quality_flags`

function shapeQualityFlag(r: any): QualityFlag {
  return {
    id: r.id,
    targetType: r.target_type,
    targetId: r.target_id,
    vetId: r.vet_id ?? null,
    flagType: r.flag_type,
    severity: r.severity,
    status: r.status,
    raisedBy: r.raised_by ?? null,
    notes: r.notes ?? null,
    resolvedAt: r.resolved_at ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** The consultation session a flag's audit row keys on, when it has one. */
async function flagAuditSession(
  client: pg.Client,
  tenantId: string,
  flag: QualityFlag,
): Promise<string | null> {
  if (flag.targetType === "session") return flag.targetId
  if (flag.targetType === "prescription") {
    const res = await client.query(
      `SELECT session_id::text AS session_id FROM clinical.prescriptions
        WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
      [tenantId, flag.targetId],
    )
    return res.rows[0]?.session_id ?? null
  }
  return null
}

async function auditFlag(
  client: pg.Client,
  tenantId: string,
  actorId: string | null,
  actorType: "admin" | "vet",
  req: Request,
  action: string,
  flag: QualityFlag,
  reason: string,
): Promise<void> {
  await writeTelemedAudit(client, {
    tenantId,
    actorId,
    actorType,
    action,
    consultationSessionId: await flagAuditSession(client, tenantId, flag),
    patientRef: null,
    reason,
    details: {
      flagId: flag.id,
      targetType: flag.targetType,
      targetId: flag.targetId,
      vetId: flag.vetId,
      flagType: flag.flagType,
      severity: flag.severity,
      status: flag.status,
    },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
}

async function getQualityFlag(
  client: pg.Client,
  tenantId: string,
  flagId: string,
): Promise<QualityFlag | null> {
  const res = await client.query(
    `${QUALITY_FLAG_SELECT}
      WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
    [tenantId, flagId],
  )
  return res.rows[0] ? shapeQualityFlag(res.rows[0]) : null
}

export interface RaiseQualityFlagInput {
  targetType: FlagTargetType
  targetId: string
  flagType: string
  severity: FlagSeverity
  notes?: string | null
}

export type RaiseQualityFlagResult =
  | { ok: true; flag: QualityFlag }
  | { ok: false; error: "target_not_found" }

/**
 * Resolve a flag target inside the tenant and derive the vet the flag
 * concerns. Returns null when the target does not exist.
 */
async function deriveFlagTarget(
  client: pg.Client,
  tenantId: string,
  targetType: FlagTargetType,
  targetId: string,
): Promise<{ vetId: string | null } | null> {
  if (targetType === "vet") {
    const res = await client.query(
      `SELECT id FROM clinical.veterinarians
        WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
      [tenantId, targetId],
    )
    return res.rows[0] ? { vetId: targetId } : null
  }
  if (targetType === "session") {
    const res = await client.query(
      `SELECT vet_id::text AS vet_id FROM clinical.consultation_sessions
        WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
      [tenantId, targetId],
    )
    return res.rows[0] ? { vetId: res.rows[0].vet_id ?? null } : null
  }
  if (targetType === "prescription") {
    const res = await client.query(
      `SELECT s.vet_id::text AS vet_id
         FROM clinical.prescriptions p
         LEFT JOIN clinical.consultation_sessions s
           ON s.id = p.session_id AND s.tenant_id = p.tenant_id
        WHERE p.tenant_id = $1 AND p.id = $2::uuid LIMIT 1`,
      [tenantId, targetId],
    )
    return res.rows[0] ? { vetId: res.rows[0].vet_id ?? null } : null
  }
  const res = await client.query(
    `SELECT id FROM clinical.pharmacy_profiles
      WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
    [tenantId, targetId],
  )
  return res.rows[0] ? { vetId: null } : null
}

async function insertQualityFlag(
  client: pg.Client,
  tenantId: string,
  vetId: string | null,
  raisedBy: string | null,
  input: RaiseQualityFlagInput,
): Promise<QualityFlag | null> {
  const ins = await client.query(
    `INSERT INTO clinical.telemed_quality_flags
       (tenant_id, target_type, target_id, vet_id, flag_type, severity,
        status, raised_by, notes)
     VALUES ($1, $2, $3::uuid, $4::uuid, $5, $6, 'open', $7::uuid, $8)
     RETURNING id`,
    [
      tenantId,
      input.targetType,
      input.targetId,
      vetId,
      input.flagType,
      input.severity,
      raisedBy,
      input.notes ?? null,
    ],
  )
  const flagId = ins.rows[0]?.id
  if (!flagId) return null
  return getQualityFlag(client, tenantId, flagId)
}

/**
 * §11.1 — admin (clinical ops) raises a quality flag (the data graph's
 * "Clinical quality flags ← M11 Admin"). The subject vet is derived
 * from the target, never asserted by the caller.
 */
export async function raiseQualityFlag(
  client: pg.Client,
  tenantId: string,
  actorAuthUserId: string | null,
  req: Request,
  input: RaiseQualityFlagInput,
): Promise<RaiseQualityFlagResult> {
  const target = await deriveFlagTarget(
    client,
    tenantId,
    input.targetType,
    input.targetId,
  )
  if (!target) return { ok: false, error: "target_not_found" }
  const flag = await insertQualityFlag(
    client,
    tenantId,
    target.vetId,
    actorAuthUserId,
    input,
  )
  if (!flag) return { ok: false, error: "target_not_found" }
  await auditFlag(
    client,
    tenantId,
    actorAuthUserId,
    "admin",
    req,
    "quality_flag.raised",
    flag,
    `quality flag (${flag.flagType}, ${flag.severity}) raised by clinical ops on ${flag.targetType} ${flag.targetId}`,
  )
  return { ok: true, flag }
}

export interface RaisePeerReviewInput {
  sessionId: string
  severity: FlagSeverity
  notes: string
}

export type RaisePeerReviewResult =
  | { ok: true; flag: QualityFlag }
  | { ok: false; error: "session_not_found" | "not_participant" }

/**
 * Did this vet take part in this consult? The session's own vet, or a
 * vet linked by a telemed_session_assignments row in either direction
 * (a handoff's sender and receiver both participated). Assignment
 * status is not filtered — the store's status vocabulary was not read
 * as a participation gate, and no state is invented here.
 */
async function vetParticipatedInSession(
  client: pg.Client,
  tenantId: string,
  sessionId: string,
  vetId: string,
): Promise<{ participated: boolean; sessionVetId: string | null }> {
  const res = await client.query(
    `SELECT s.vet_id::text AS vet_id,
            (s.vet_id = $3::uuid
             OR EXISTS (SELECT 1 FROM clinical.telemed_session_assignments a
                         WHERE a.tenant_id = $1 AND a.session_id = s.id
                           AND (a.from_vet_id = $3::uuid
                                OR a.to_vet_id = $3::uuid))) AS participated
       FROM clinical.consultation_sessions s
      WHERE s.tenant_id = $1 AND s.id = $2::uuid LIMIT 1`,
    [tenantId, sessionId, vetId],
  )
  const row = res.rows[0]
  if (!row) return { participated: false, sessionVetId: null }
  return {
    participated: row.participated === true,
    sessionVetId: row.vet_id ?? null,
  }
}

/**
 * §11.2 — a peer review: a quality flag with flag_type 'peer_review',
 * raised by a vet who participated in the consult, on the consult's
 * vet. Filing only: the decision follows the admin line (see header —
 * the decision-rights question is named there for Sunny).
 */
export async function raisePeerReviewFlag(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  input: RaisePeerReviewInput,
): Promise<RaisePeerReviewResult> {
  const tenantId = MASTER_TENANT()
  const part = await vetParticipatedInSession(
    client,
    tenantId,
    input.sessionId,
    vet.id,
  )
  if (part.sessionVetId === null && !part.participated) {
    // Distinguish "no such session" from "not your consult to review":
    const exists = await client.query(
      `SELECT 1 FROM clinical.consultation_sessions
        WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
      [tenantId, input.sessionId],
    )
    if (!exists.rows[0]) return { ok: false, error: "session_not_found" }
  }
  if (!part.participated) return { ok: false, error: "not_participant" }
  const flag = await insertQualityFlag(client, tenantId, part.sessionVetId, actorAuthUserId, {
    targetType: "session",
    targetId: input.sessionId,
    flagType: "peer_review",
    severity: input.severity,
    notes: input.notes,
  })
  if (!flag) return { ok: false, error: "session_not_found" }
  await auditFlag(
    client,
    tenantId,
    actorAuthUserId,
    "vet",
    req,
    "quality_flag.raised",
    flag,
    `peer review (${flag.severity}) filed by ${vet.displayName} on consult ${input.sessionId}`,
  )
  return { ok: true, flag }
}

/** The flags that concern this vet — the "Telemed sees" side of §11.1. */
export async function listVetQualityFlags(
  client: pg.Client,
  vet: TelemedVetActor,
): Promise<QualityFlag[]> {
  const res = await client.query(
    `${QUALITY_FLAG_SELECT}
      WHERE tenant_id = $1 AND vet_id = $2::uuid
      ORDER BY created_at DESC LIMIT 100`,
    [MASTER_TENANT(), vet.id],
  )
  return res.rows.map(shapeQualityFlag)
}

/** Every flag in the tenant — the clinical-ops review queue (§11.1/§11.4). */
export async function listAdminQualityFlags(
  client: pg.Client,
  tenantId: string,
): Promise<QualityFlag[]> {
  const res = await client.query(
    `${QUALITY_FLAG_SELECT}
      WHERE tenant_id = $1
      ORDER BY created_at DESC LIMIT 200`,
    [tenantId],
  )
  return res.rows.map(shapeQualityFlag)
}

export type FlagTransitionResult =
  | { ok: true; flag: QualityFlag }
  | { ok: false; error: "not_found" | "bad_state"; status?: string }

/**
 * The subject vet acknowledges a flag raised on them (open →
 * acknowledged). A flag on another vet matches nothing.
 */
export async function acknowledgeQualityFlag(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  flagId: string,
): Promise<FlagTransitionResult> {
  const tenantId = MASTER_TENANT()
  const current = await getQualityFlag(client, tenantId, flagId)
  if (!current || current.vetId !== vet.id) {
    return { ok: false, error: "not_found" }
  }
  if (current.status !== "open") {
    return { ok: false, error: "bad_state", status: current.status }
  }
  const upd = await client.query(
    `UPDATE clinical.telemed_quality_flags
        SET status = 'acknowledged', updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid AND vet_id = $3::uuid
        AND status = 'open'
      RETURNING id`,
    [tenantId, flagId, vet.id],
  )
  if (!upd.rows[0]) {
    const now = await getQualityFlag(client, tenantId, flagId)
    return { ok: false, error: "bad_state", status: now?.status }
  }
  const flag = await getQualityFlag(client, tenantId, flagId)
  if (!flag) return { ok: false, error: "not_found" }
  await auditFlag(
    client,
    tenantId,
    actorAuthUserId,
    "vet",
    req,
    "quality_flag.acknowledged",
    flag,
    `quality flag acknowledged by ${vet.displayName}`,
  )
  return { ok: true, flag }
}

export type DecideQualityFlagAction = "resolve" | "dismiss"

/**
 * Admin decides a flag (open | acknowledged → resolved | dismissed),
 * stamping resolved_at — the store's disposition stamp for both
 * terminal states. Status-guarded: re-deciding a decided flag matches
 * zero rows and changes nothing.
 */
export async function decideQualityFlag(
  client: pg.Client,
  tenantId: string,
  actorAuthUserId: string | null,
  req: Request,
  flagId: string,
  action: DecideQualityFlagAction,
  decisionNote?: string | null,
): Promise<FlagTransitionResult> {
  const current = await getQualityFlag(client, tenantId, flagId)
  if (!current) return { ok: false, error: "not_found" }
  if (current.status !== "open" && current.status !== "acknowledged") {
    return { ok: false, error: "bad_state", status: current.status }
  }
  const nextStatus = action === "resolve" ? "resolved" : "dismissed"
  const upd = await client.query(
    `UPDATE clinical.telemed_quality_flags
        SET status = $3, resolved_at = now(), updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid
        AND status IN ('open', 'acknowledged')
      RETURNING id`,
    [tenantId, flagId, nextStatus],
  )
  if (!upd.rows[0]) {
    const now = await getQualityFlag(client, tenantId, flagId)
    return { ok: false, error: "bad_state", status: now?.status }
  }
  const flag = await getQualityFlag(client, tenantId, flagId)
  if (!flag) return { ok: false, error: "not_found" }
  await auditFlag(
    client,
    tenantId,
    actorAuthUserId,
    "admin",
    req,
    action === "resolve" ? "quality_flag.resolved" : "quality_flag.dismissed",
    flag,
    `quality flag ${nextStatus} by clinical ops${decisionNote ? `: ${decisionNote}` : ""}`,
  )
  return { ok: true, flag }
}

// ---------------------------------------------------------------------------
// Incidents
// ---------------------------------------------------------------------------

export interface TelemedIncident {
  id: string
  sessionId: string | null
  prescriptionId: string | null
  reporterType: string
  reporterVetId: string | null
  reporterUserId: string | null
  incidentType: string
  severity: string
  description: string
  containsPhi: boolean
  status: string
  reviewedBy: string | null
  reviewedAt: string | null
  resolutionNotes: string | null
  createdAt: string
  updatedAt: string
}

const INCIDENT_SELECT = `
  SELECT id, session_id::text AS session_id,
         prescription_id::text AS prescription_id, reporter_type,
         reporter_vet_id::text AS reporter_vet_id,
         reporter_user_id::text AS reporter_user_id, incident_type,
         severity, description, contains_phi, status,
         reviewed_by::text AS reviewed_by, reviewed_at, resolution_notes,
         created_at, updated_at
    FROM clinical.telemed_incidents`

function shapeIncident(r: any): TelemedIncident {
  return {
    id: r.id,
    sessionId: r.session_id ?? null,
    prescriptionId: r.prescription_id ?? null,
    reporterType: r.reporter_type,
    reporterVetId: r.reporter_vet_id ?? null,
    reporterUserId: r.reporter_user_id ?? null,
    incidentType: r.incident_type,
    severity: r.severity,
    description: r.description,
    containsPhi: r.contains_phi === true,
    status: r.status,
    reviewedBy: r.reviewed_by ?? null,
    reviewedAt: r.reviewed_at ?? null,
    resolutionNotes: r.resolution_notes ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

async function auditIncident(
  client: pg.Client,
  tenantId: string,
  actorId: string | null,
  actorType: "admin" | "vet",
  req: Request,
  action: string,
  incident: TelemedIncident,
  reason: string,
): Promise<void> {
  await writeTelemedAudit(client, {
    tenantId,
    actorId,
    actorType,
    action,
    consultationSessionId: incident.sessionId,
    patientRef: null,
    reason,
    details: {
      incidentId: incident.id,
      incidentType: incident.incidentType,
      severity: incident.severity,
      status: incident.status,
      prescriptionId: incident.prescriptionId,
      containsPhi: incident.containsPhi,
    },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
}

async function getIncident(
  client: pg.Client,
  tenantId: string,
  incidentId: string,
): Promise<TelemedIncident | null> {
  const res = await client.query(
    `${INCIDENT_SELECT}
      WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
    [tenantId, incidentId],
  )
  return res.rows[0] ? shapeIncident(res.rows[0]) : null
}

export interface ReportIncidentInput {
  incidentType: string
  severity: IncidentSeverity
  description: string
  containsPhi: boolean
  sessionId?: string | null
  prescriptionId?: string | null
}

export type ReportIncidentResult =
  | { ok: true; incident: TelemedIncident }
  | {
      ok: false
      error:
        | "session_not_found"
        | "not_participant"
        | "prescription_not_found"
        | "prescription_session_mismatch"
    }

/**
 * §11.3 — a vet reports an incident (the data graph's "Incident
 * reports → M11": telemed writes, admin sees). Born 'open'. The
 * session / prescription links, when given, must be records the
 * reporting vet participated in — a vet cannot hang an incident on a
 * consult they took no part in. An incident with no session is a
 * general clinical report and carries no link.
 */
export async function reportIncident(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  input: ReportIncidentInput,
): Promise<ReportIncidentResult> {
  const tenantId = MASTER_TENANT()
  let sessionId = input.sessionId ?? null
  const prescriptionId = input.prescriptionId ?? null
  if (prescriptionId) {
    const rxRes = await client.query(
      `SELECT session_id::text AS session_id FROM clinical.prescriptions
        WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
      [tenantId, prescriptionId],
    )
    const rx = rxRes.rows[0]
    if (!rx) return { ok: false, error: "prescription_not_found" }
    if (sessionId && rx.session_id && rx.session_id !== sessionId) {
      return { ok: false, error: "prescription_session_mismatch" }
    }
    if (!sessionId) sessionId = rx.session_id ?? null
  }
  if (sessionId) {
    const part = await vetParticipatedInSession(
      client,
      tenantId,
      sessionId,
      vet.id,
    )
    if (part.sessionVetId === null && !part.participated) {
      const exists = await client.query(
        `SELECT 1 FROM clinical.consultation_sessions
          WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
        [tenantId, sessionId],
      )
      if (!exists.rows[0]) return { ok: false, error: "session_not_found" }
    }
    if (!part.participated) return { ok: false, error: "not_participant" }
  }
  const ins = await client.query(
    `INSERT INTO clinical.telemed_incidents
       (tenant_id, session_id, prescription_id, reporter_type,
        reporter_vet_id, reporter_user_id, incident_type, severity,
        description, contains_phi, status)
     VALUES ($1, $2::uuid, $3::uuid, 'vet', $4::uuid, $5::uuid, $6, $7,
             $8, $9, 'open')
     RETURNING id`,
    [
      tenantId,
      sessionId,
      prescriptionId,
      vet.id,
      actorAuthUserId,
      input.incidentType,
      input.severity,
      input.description,
      input.containsPhi,
    ],
  )
  const incidentId = ins.rows[0]?.id
  if (!incidentId) return { ok: false, error: "session_not_found" }
  const incident = await getIncident(client, tenantId, incidentId)
  if (!incident) return { ok: false, error: "session_not_found" }
  await auditIncident(
    client,
    tenantId,
    actorAuthUserId,
    "vet",
    req,
    "incident.reported",
    incident,
    `incident (${incident.incidentType}, ${incident.severity}) reported by ${vet.displayName}`,
  )
  return { ok: true, incident }
}

/** The vet's own filed incident reports. */
export async function listVetIncidents(
  client: pg.Client,
  vet: TelemedVetActor,
): Promise<TelemedIncident[]> {
  const res = await client.query(
    `${INCIDENT_SELECT}
      WHERE tenant_id = $1 AND reporter_vet_id = $2::uuid
      ORDER BY created_at DESC LIMIT 100`,
    [MASTER_TENANT(), vet.id],
  )
  return res.rows.map(shapeIncident)
}

/** Every incident in the tenant — the clinical-ops review queue (§11.3). */
export async function listAdminIncidents(
  client: pg.Client,
  tenantId: string,
): Promise<TelemedIncident[]> {
  const res = await client.query(
    `${INCIDENT_SELECT}
      WHERE tenant_id = $1
      ORDER BY created_at DESC LIMIT 200`,
    [tenantId],
  )
  return res.rows.map(shapeIncident)
}

export type AdvanceIncidentAction = "review" | "resolve" | "close"

export type AdvanceIncidentResult =
  | { ok: true; incident: TelemedIncident }
  | {
      ok: false
      error: "not_found" | "bad_state" | "resolution_required"
      status?: string
    }

/**
 * Admin works an incident (the data graph's "Incident reviews ← M11
 * Admin"): review takes an open incident under review (reviewed_by /
 * reviewed_at stamped); resolve records the outcome — resolution_notes
 * required, the store's own resolution field — from open or
 * under_review, filling the review stamps when the resolve is the
 * first admin touch; close seals a resolved incident. Status-guarded
 * throughout: re-advancing a moved incident changes zero rows.
 */
export async function advanceIncident(
  client: pg.Client,
  tenantId: string,
  actorAuthUserId: string | null,
  req: Request,
  incidentId: string,
  action: AdvanceIncidentAction,
  resolutionNotes?: string | null,
): Promise<AdvanceIncidentResult> {
  const current = await getIncident(client, tenantId, incidentId)
  if (!current) return { ok: false, error: "not_found" }
  let upd: { rows: unknown[] } | null = null
  if (action === "review") {
    if (current.status !== "open") {
      return { ok: false, error: "bad_state", status: current.status }
    }
    upd = await client.query(
      `UPDATE clinical.telemed_incidents
          SET status = 'under_review', reviewed_by = $3::uuid,
              reviewed_at = now(), updated_at = now()
        WHERE tenant_id = $1 AND id = $2::uuid AND status = 'open'
        RETURNING id`,
      [tenantId, incidentId, actorAuthUserId],
    )
  } else if (action === "resolve") {
    if (current.status !== "open" && current.status !== "under_review") {
      return { ok: false, error: "bad_state", status: current.status }
    }
    const notes = resolutionNotes?.trim() ? resolutionNotes.trim() : null
    if (!notes) return { ok: false, error: "resolution_required" }
    upd = await client.query(
      `UPDATE clinical.telemed_incidents
          SET status = 'resolved', resolution_notes = $4,
              reviewed_by = COALESCE(reviewed_by, $3::uuid),
              reviewed_at = COALESCE(reviewed_at, now()),
              updated_at = now()
        WHERE tenant_id = $1 AND id = $2::uuid
          AND status IN ('open', 'under_review')
        RETURNING id`,
      [tenantId, incidentId, actorAuthUserId, notes],
    )
  } else {
    if (current.status !== "resolved") {
      return { ok: false, error: "bad_state", status: current.status }
    }
    upd = await client.query(
      `UPDATE clinical.telemed_incidents
          SET status = 'closed', updated_at = now()
        WHERE tenant_id = $1 AND id = $2::uuid AND status = 'resolved'
        RETURNING id`,
      [tenantId, incidentId],
    )
  }
  if (!upd || upd.rows.length === 0) {
    const now = await getIncident(client, tenantId, incidentId)
    return { ok: false, error: "bad_state", status: now?.status }
  }
  const incident = await getIncident(client, tenantId, incidentId)
  if (!incident) return { ok: false, error: "not_found" }
  const auditAction =
    action === "review"
      ? "incident.review_started"
      : action === "resolve"
        ? "incident.resolved"
        : "incident.closed"
  await auditIncident(
    client,
    tenantId,
    actorAuthUserId,
    "admin",
    req,
    auditAction,
    incident,
    `incident ${auditAction.slice("incident.".length).replace("_", " ")} by clinical ops`,
  )
  return { ok: true, incident }
}
