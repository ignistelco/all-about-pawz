import "server-only"
import type pg from "pg"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import {
  writeTelemedAudit,
  requestIp,
  requestUserAgent,
  patientRefForSession,
} from "@/lib/telemedicine/audit"
import {
  resolveTelemedVet,
  type TelemedVetActor,
} from "@/lib/telemedicine/prescriptions"
import { vetActionAllowed } from "@/lib/telemedicine/action-gate"

export { resolveTelemedVet }
export type { TelemedVetActor }

// ============================================================================
// telemedicine/sessions.ts — the §2 consult lifecycle's action layer:
// CLAIM (§2.3 queue routing) → START → SOAP (§2.6 case notes) → COMPLETE.
//
// Census note (2026-10-15): before this lib, NOTHING wrote
// telemed_session_assignments, NOTHING moved a session out of 'booked'
// (video.ts's own header records "booking writes 'booked'; nothing
// writes 'in_progress'"), and NOTHING wrote the SOAP columns — so the
// §6 prescription writer, which only fires on 'completed' sessions,
// could never fire, and the §2.4 video door's live window could never
// be entered by an act. This lib is those stores' first writer.
//
// Rules, all enforced in SQL (never in the shaping layer):
//   · A session is claimable only while unassigned + 'booked'; the
//     claim writes the assignment trail row in the same act
//     (assignment_type 'queue_claim', status 'accepted' — the live
//     CHECK vocabulary).
//   · Every later act requires the session to be the vet's own
//     (vet_id = the caller's roster id) — a session that isn't yours
//     is indistinguishable from one that doesn't exist.
//   · SOAP is the vet's working record while unfinalized; finalizing
//     locks it (finalized notes are the shared clinical record — the
//     §4.3/§19.6 readers' rule) and completion requires a finalized
//     SOAP, so a consult can never close without its record.
//   · Action gates (action-gate.ts): claim + start ride
//     vet.start_session; SOAP rides vet.write_case_notes; completion
//     rides vet.start_session (closing the encounter you conduct).
//   · Audit (§20.4): every act appends to telemed_audit_log with IDs
//     and counts only — SOAP text NEVER enters the trail (it is the
//     clinical record itself and lives on the session row only).
// ============================================================================

type Ctx = {
  actorId: string | null
  req?: Request | null
}

async function audit(
  client: pg.Client,
  vet: TelemedVetActor,
  ctx: Ctx,
  sessionId: string,
  action: string,
  reason: string,
  details?: Record<string, unknown>,
) {
  await writeTelemedAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: ctx.actorId,
    actorType: "vet",
    action,
    consultationSessionId: sessionId,
    patientRef: await patientRefForSession(client, MASTER_TENANT(), sessionId),
    reason,
    details: details ?? {},
    ipAddress: ctx.req ? requestIp(ctx.req) : null,
    userAgent: ctx.req ? requestUserAgent(ctx.req) : null,
  })
}

export type SessionActResult =
  | { ok: true }
  | {
      ok: false
      error:
        | "forbidden_action"
        | "session_not_found"
        | "already_claimed"
        | "not_claimable"
        | "wrong_status"
        | "soap_finalized"
        | "soap_unfinalized"
    }

/** §2.3 — claim a waiting session from the queue. */
export async function claimSession(
  client: pg.Client,
  vet: TelemedVetActor,
  ctx: Ctx,
  sessionId: string,
): Promise<SessionActResult> {
  if (!(await vetActionAllowed(client, ctx.actorId, "vet.start_session"))) {
    return { ok: false, error: "forbidden_action" }
  }
  const upd = await client.query(
    `UPDATE clinical.consultation_sessions
        SET vet_id = $3, updated_at = now()
      WHERE tenant_id = $1 AND id = $2 AND vet_id IS NULL AND status = 'booked'
      RETURNING id`,
    [MASTER_TENANT(), sessionId, vet.id],
  )
  if (!upd.rows[0]) {
    const cur = await client.query(
      `SELECT vet_id, status FROM clinical.consultation_sessions
        WHERE tenant_id = $1 AND id = $2 LIMIT 1`,
      [MASTER_TENANT(), sessionId],
    )
    const row = cur.rows[0]
    if (!row) return { ok: false, error: "session_not_found" }
    if (row.vet_id) return { ok: false, error: "already_claimed" }
    return { ok: false, error: "not_claimable" }
  }
  await client.query(
    `INSERT INTO clinical.telemed_session_assignments
       (tenant_id, session_id, from_vet_id, to_vet_id, assigned_by,
        assignment_type, status, responded_at)
     VALUES ($1, $2, NULL, $3, $4::uuid, 'queue_claim', 'accepted', now())`,
    [MASTER_TENANT(), sessionId, vet.id, ctx.actorId],
  )
  await audit(client, vet, ctx, sessionId, "session.claimed", "Vet claimed this session from the consultation queue")
  return { ok: true }
}

/** §2.4 — start a booked session that is yours (booked → in_progress). */
export async function startSession(
  client: pg.Client,
  vet: TelemedVetActor,
  ctx: Ctx,
  sessionId: string,
): Promise<SessionActResult> {
  if (!(await vetActionAllowed(client, ctx.actorId, "vet.start_session"))) {
    return { ok: false, error: "forbidden_action" }
  }
  const upd = await client.query(
    `UPDATE clinical.consultation_sessions
        SET status = 'in_progress', started_at = now(), updated_at = now()
      WHERE tenant_id = $1 AND id = $2 AND vet_id = $3 AND status = 'booked'
      RETURNING id`,
    [MASTER_TENANT(), sessionId, vet.id],
  )
  if (!upd.rows[0]) return wrongState(client, vet.id, sessionId)
  await audit(client, vet, ctx, sessionId, "session.started", "Vet started this consultation")
  return { ok: true }
}

async function wrongState(
  client: pg.Client,
  vetId: string,
  sessionId: string,
): Promise<SessionActResult> {
  const cur = await client.query(
    `SELECT id FROM clinical.consultation_sessions
      WHERE tenant_id = $1 AND id = $2 AND vet_id = $3 LIMIT 1`,
    [MASTER_TENANT(), sessionId, vetId],
  )
  return cur.rows[0]
    ? { ok: false, error: "wrong_status" }
    : { ok: false, error: "session_not_found" }
}

export interface SoapFields {
  subjective?: string
  objective?: string
  assessment?: string
  plan?: string
}

export interface SoapRead {
  subjective: string | null
  objective: string | null
  assessment: string | null
  plan: string | null
  finalizedAt: string | null
  status: string
}

/** The session's SOAP as its own vet sees it (working or finalized). */
export async function getOwnSoap(
  client: pg.Client,
  vet: TelemedVetActor,
  sessionId: string,
): Promise<SoapRead | null> {
  const res = await client.query(
    `SELECT soap_note_subjective, soap_note_objective, soap_note_assessment,
            soap_note_plan, soap_finalized_at, status
       FROM clinical.consultation_sessions
      WHERE tenant_id = $1 AND id = $2 AND vet_id = $3 LIMIT 1`,
    [MASTER_TENANT(), sessionId, vet.id],
  )
  const r = res.rows[0]
  if (!r) return null
  return {
    subjective: r.soap_note_subjective ?? null,
    objective: r.soap_note_objective ?? null,
    assessment: r.soap_note_assessment ?? null,
    plan: r.soap_note_plan ?? null,
    finalizedAt: r.soap_finalized_at ?? null,
    status: r.status,
  }
}

const SOAP_COLUMNS: Record<keyof SoapFields, string> = {
  subjective: "soap_note_subjective",
  objective: "soap_note_objective",
  assessment: "soap_note_assessment",
  plan: "soap_note_plan",
}

/**
 * §2.6 — save the SOAP working notes (and optionally finalize them).
 * Only the provided sections are written. A finalized record is
 * locked: further saves refuse with soap_finalized.
 */
export async function saveSoap(
  client: pg.Client,
  vet: TelemedVetActor,
  ctx: Ctx,
  sessionId: string,
  fields: SoapFields,
  finalize: boolean,
): Promise<SessionActResult> {
  if (!(await vetActionAllowed(client, ctx.actorId, "vet.write_case_notes"))) {
    return { ok: false, error: "forbidden_action" }
  }
  const sets: string[] = []
  const params: unknown[] = [MASTER_TENANT(), sessionId, vet.id]
  const written: string[] = []
  ;(Object.keys(SOAP_COLUMNS) as (keyof SoapFields)[]).forEach((key) => {
    const value = fields[key]
    if (typeof value === "string") {
      params.push(value)
      sets.push(`${SOAP_COLUMNS[key]} = $${params.length}`)
      written.push(key)
    }
  })
  if (finalize) sets.push("soap_finalized_at = now()")
  if (sets.length === 0) return { ok: false, error: "wrong_status" }
  sets.push("updated_at = now()")
  const upd = await client.query(
    `UPDATE clinical.consultation_sessions
        SET ${sets.join(", ")}
      WHERE tenant_id = $1 AND id = $2 AND vet_id = $3
        AND status IN ('booked', 'in_progress')
        AND soap_finalized_at IS NULL
      RETURNING id`,
    params,
  )
  if (!upd.rows[0]) {
    const cur = await client.query(
      `SELECT soap_finalized_at, status FROM clinical.consultation_sessions
        WHERE tenant_id = $1 AND id = $2 AND vet_id = $3 LIMIT 1`,
      [MASTER_TENANT(), sessionId, vet.id],
    )
    const row = cur.rows[0]
    if (!row) return { ok: false, error: "session_not_found" }
    if (row.soap_finalized_at) return { ok: false, error: "soap_finalized" }
    return { ok: false, error: "wrong_status" }
  }
  await audit(
    client,
    vet,
    ctx,
    sessionId,
    finalize ? "session.soap_finalized" : "session.soap_saved",
    finalize
      ? "Vet finalized the SOAP record for this consultation"
      : "Vet saved SOAP working notes for this consultation",
    { sections: written },
  )
  return { ok: true }
}

/**
 * §2 — complete the consult (in_progress → completed). Requires the
 * finalized SOAP: the clinical record closes before the consult does.
 * Stamps ended_at + duration from the recorded start.
 */
export async function completeSession(
  client: pg.Client,
  vet: TelemedVetActor,
  ctx: Ctx,
  sessionId: string,
): Promise<SessionActResult> {
  if (!(await vetActionAllowed(client, ctx.actorId, "vet.start_session"))) {
    return { ok: false, error: "forbidden_action" }
  }
  const upd = await client.query(
    `UPDATE clinical.consultation_sessions
        SET status = 'completed', ended_at = now(),
            duration_minutes = GREATEST(1, ROUND(EXTRACT(EPOCH FROM (now() - started_at)) / 60)::int),
            updated_at = now()
      WHERE tenant_id = $1 AND id = $2 AND vet_id = $3
        AND status = 'in_progress' AND soap_finalized_at IS NOT NULL
      RETURNING duration_minutes`,
    [MASTER_TENANT(), sessionId, vet.id],
  )
  if (!upd.rows[0]) {
    const cur = await client.query(
      `SELECT status, soap_finalized_at FROM clinical.consultation_sessions
        WHERE tenant_id = $1 AND id = $2 AND vet_id = $3 LIMIT 1`,
      [MASTER_TENANT(), sessionId, vet.id],
    )
    const row = cur.rows[0]
    if (!row) return { ok: false, error: "session_not_found" }
    if (row.status === "in_progress" && !row.soap_finalized_at) {
      return { ok: false, error: "soap_unfinalized" }
    }
    return { ok: false, error: "wrong_status" }
  }
  await audit(client, vet, ctx, sessionId, "session.completed", "Vet completed this consultation", {
    durationMinutes: upd.rows[0].duration_minutes ?? null,
  })
  return { ok: true }
}

/**
 * §3 — respond to a triage lead (vet.review_lead: review + respond is
 * the lead-only grant; it confers no session or prescribing rights).
 * The response is the vet's own words to the case — stored on the
 * lead, never in the audit trail (IDs only there).
 */
export async function respondToLead(
  client: pg.Client,
  vet: TelemedVetActor,
  ctx: Ctx,
  leadId: string,
  notes: string,
): Promise<{ ok: true } | { ok: false; error: "forbidden_action" | "lead_not_found" }> {
  void vet
  if (!(await vetActionAllowed(client, ctx.actorId, "vet.review_lead"))) {
    return { ok: false, error: "forbidden_action" }
  }
  const upd = await client.query(
    `UPDATE clinical.vet_leads
        SET vet_response_notes = $3, vet_response_at = now(),
            status = 'responded', updated_at = now()
      WHERE tenant_id = $1 AND id = $2
      RETURNING id`,
    [MASTER_TENANT(), leadId, notes],
  )
  if (!upd.rows[0]) return { ok: false, error: "lead_not_found" }
  await writeTelemedAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: ctx.actorId,
    actorType: "vet",
    action: "lead.responded",
    consultationSessionId: null,
    patientRef: null,
    reason: "Vet responded to a triage lead",
    details: { leadId },
    ipAddress: ctx.req ? requestIp(ctx.req) : null,
    userAgent: ctx.req ? requestUserAgent(ctx.req) : null,
  })
  return { ok: true }
}
