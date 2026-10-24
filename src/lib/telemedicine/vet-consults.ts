import "server-only"
import type pg from "pg"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import {
  moveConsultToShift,
  releaseShiftForConsult,
} from "@/lib/telemedicine/customer"
import {
  writeTelemedAudit,
  requestIp,
  requestUserAgent,
  patientRefForSession,
} from "@/lib/telemedicine/audit"
import type { TelemedVetActor } from "@/lib/telemedicine/prescriptions"

// ============================================================================
// telemedicine/vet-consults.ts — the VET side of booked-consult acts
// (2026-10-24): confirm, reschedule, cancel. The customer PATCH already
// had cancel/reschedule; the vet had claim/start/complete/soap only, so
// a booked consult could never be confirmed, moved, or cancelled by
// the vet holding it.
//
// Gates, mirroring the customer PATCH exactly:
//   · the session must be the caller's OWN (vet_id = roster id, in SQL);
//   · terminal states (completed / in_progress / cancelled / no_show /
//     failed) refuse every act, as does a finalized SOAP;
//   · confirm is only for status 'booked' and stamps
//     confirmed_by_vet_at (migration 20261174) — the status vocabulary
//     has no "confirmed" state, so confirm is a timestamped act, not
//     a status change; it does not move the consult out of 'booked';
//   · reschedule re-runs the slot rule (moveConsultToShift): the new
//     time must sit inside the vet's declared windows and must not
//     double-book; a confirmed consult stays confirmed across a move;
//   · cancel sets status 'cancelled' + cancellation_reason and frees
//     the consult's availability window for rebooking.
// Every act writes one telemed_audit_log row.
// ============================================================================

export const VET_TERMINAL = new Set([
  "completed",
  "in_progress",
  "cancelled",
  "no_show",
  "failed",
])

export interface OwnConsult {
  id: string
  vetId: string
  patientState: string
  scheduledAt: string | null
  status: string
  soapFinalizedAt: string | null
  confirmedByVetAt: string | null
}

export async function getOwnConsult(
  client: pg.Client,
  vet: TelemedVetActor,
  sessionId: string,
): Promise<OwnConsult | null> {
  const res = await client.query(
    `SELECT id, vet_id, patient_state, scheduled_at, status,
            soap_finalized_at, confirmed_by_vet_at
       FROM clinical.consultation_sessions
      WHERE tenant_id = $1 AND id = $2::uuid AND vet_id = $3::uuid LIMIT 1`,
    [MASTER_TENANT(), sessionId, vet.id],
  )
  const r = res.rows[0]
  if (!r) return null
  return {
    id: String(r.id),
    vetId: String(r.vet_id),
    patientState: String(r.patient_state || "").trim(),
    scheduledAt: r.scheduled_at ?? null,
    status: r.status,
    soapFinalizedAt: r.soap_finalized_at ?? null,
    confirmedByVetAt: r.confirmed_by_vet_at ?? null,
  }
}

export type VetConsultActResult =
  | { ok: true; consult: OwnConsult }
  | {
      ok: false
      error:
        | "session_not_found"
        | "terminal"
        | "wrong_status"
        | "shift_not_found"
        | "shift_booked"
        | "double_booked"
      message: string
    }

async function audit(
  client: pg.Client,
  vet: TelemedVetActor,
  actorId: string | null,
  req: Request | null,
  sessionId: string,
  action: string,
  details?: Record<string, unknown>,
) {
  await writeTelemedAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId,
    actorType: "vet",
    action,
    consultationSessionId: sessionId,
    patientRef: await patientRefForSession(client, MASTER_TENANT(), sessionId),
    details: details ?? {},
    ipAddress: req ? requestIp(req) : null,
    userAgent: req ? requestUserAgent(req) : null,
  })
}

function blocked(c: OwnConsult): string | null {
  if (VET_TERMINAL.has(c.status) || c.soapFinalizedAt) {
    return "This consult can no longer be changed — it has already happened or been closed."
  }
  return null
}

export async function confirmConsult(
  client: pg.Client,
  vet: TelemedVetActor,
  actorId: string | null,
  req: Request | null,
  sessionId: string,
): Promise<VetConsultActResult> {
  const c = await getOwnConsult(client, vet, sessionId)
  if (!c) return { ok: false, error: "session_not_found", message: "That consult isn't on your schedule." }
  const why = blocked(c)
  if (why) return { ok: false, error: "terminal", message: why }
  if (c.status !== "booked") {
    return { ok: false, error: "wrong_status", message: "Only a booked consult can be confirmed." }
  }
  await client.query(
    `UPDATE clinical.consultation_sessions
        SET confirmed_by_vet_at = now(), updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid AND vet_id = $3::uuid`,
    [MASTER_TENANT(), sessionId, vet.id],
  )
  await audit(client, vet, actorId, req, sessionId, "consult.confirmed_by_vet")
  const refreshed = await getOwnConsult(client, vet, sessionId)
  return refreshed
    ? { ok: true, consult: refreshed }
    : { ok: false, error: "session_not_found", message: "That consult isn't on your schedule." }
}

export async function rescheduleConsult(
  client: pg.Client,
  vet: TelemedVetActor,
  actorId: string | null,
  req: Request | null,
  sessionId: string,
  newScheduledAt: string,
): Promise<VetConsultActResult> {
  const c = await getOwnConsult(client, vet, sessionId)
  if (!c) return { ok: false, error: "session_not_found", message: "That consult isn't on your schedule." }
  const why = blocked(c)
  if (why) return { ok: false, error: "terminal", message: why }
  if (c.status !== "booked") {
    return { ok: false, error: "wrong_status", message: "Only a booked consult can be rescheduled." }
  }
  const moved = await moveConsultToShift(client, {
    consultId: sessionId,
    vetId: vet.id,
    patientState: c.patientState,
    newScheduledAt,
  })
  if (!moved.ok) {
    return { ok: false, error: moved.error, message: moved.message }
  }
  await client.query(
    `UPDATE clinical.consultation_sessions
        SET scheduled_at = $4::timestamptz, updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid AND vet_id = $3::uuid`,
    [MASTER_TENANT(), sessionId, vet.id, newScheduledAt],
  )
  await audit(client, vet, actorId, req, sessionId, "consult.rescheduled_by_vet", {
    from: c.scheduledAt,
    to: newScheduledAt,
  })
  const refreshed = await getOwnConsult(client, vet, sessionId)
  return refreshed
    ? { ok: true, consult: refreshed }
    : { ok: false, error: "session_not_found", message: "That consult isn't on your schedule." }
}

export async function cancelConsult(
  client: pg.Client,
  vet: TelemedVetActor,
  actorId: string | null,
  req: Request | null,
  sessionId: string,
  reason: string | null,
): Promise<VetConsultActResult> {
  const c = await getOwnConsult(client, vet, sessionId)
  if (!c) return { ok: false, error: "session_not_found", message: "That consult isn't on your schedule." }
  const why = blocked(c)
  if (why) return { ok: false, error: "terminal", message: why }
  await client.query(
    `UPDATE clinical.consultation_sessions
        SET status = 'cancelled',
            cancellation_reason = $4, updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid AND vet_id = $3::uuid`,
    [MASTER_TENANT(), sessionId, vet.id, reason],
  )
  await releaseShiftForConsult(client, sessionId)
  await audit(client, vet, actorId, req, sessionId, "consult.cancelled_by_vet")
  const refreshed = await getOwnConsult(client, vet, sessionId)
  return refreshed
    ? { ok: true, consult: refreshed }
    : { ok: false, error: "session_not_found", message: "That consult isn't on your schedule." }
}
