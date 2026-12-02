import "server-only"
import { pgExec } from "@/lib/pg"

// ---------------------------------------------------------------------------
// vet/audit.ts — the vet-application audit trail, moved from the deleted
// lib/telemedicine/audit.ts (2026-12-02: telemedicine removed, vet
// directory kept). Only the pieces the vet conversion still needs: the
// audit writer for clinical.telemed_audit_log. The request header helpers
// (requestIp / requestUserAgent) live in @/lib/admin/actor.
// ---------------------------------------------------------------------------

type PgClientLike = {
  query: (text: string, params?: unknown[]) => Promise<unknown>
}

export type TelemedActorType =
  | "pet_owner"
  | "vet"
  | "pharmacy"
  | "admin"
  | "system"
  | "zoom_webhook"

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const asUuid = (v?: string | null): string | null =>
  v && UUID_RE.test(v) ? v : null

export interface TelemedAuditInput {
  tenantId: string
  /** The actor's auth user id, when the session carries one. */
  actorId?: string | null
  actorType: TelemedActorType
  action: string
  /** THE record id the action touched — consultation_sessions.id. */
  consultationSessionId?: string | null
  /** The patient the record concerns — crm_pets.id, as text. */
  patientRef?: string | null
  reason?: string | null
  /** Event facts (share recipient, book/request mode, message id…). */
  details?: Record<string, unknown> | null
  ipAddress?: string | null
  userAgent?: string | null
}

/**
 * Append one row to telemed_audit_log (consult / record events). Pass the
 * withPg client when the caller is inside a withPg callback; pass null to
 * write via pgExec. Never throws.
 */
export async function writeTelemedAudit(
  client: PgClientLike | null,
  input: TelemedAuditInput,
): Promise<void> {
  try {
    const sql = `INSERT INTO clinical.telemed_audit_log
        (tenant_id, actor_id, actor_type, action, consultation_session_id,
         patient_ref, reason, details, ip_address, user_agent)
      VALUES ($1::uuid, $2::uuid, $3, $4, $5::uuid, $6, $7, $8::jsonb, $9, $10)`
    const params: unknown[] = [
      input.tenantId,
      asUuid(input.actorId),
      input.actorType,
      input.action,
      asUuid(input.consultationSessionId),
      input.patientRef ?? null,
      input.reason ?? null,
      input.details ? JSON.stringify(input.details) : "{}",
      input.ipAddress ?? null,
      input.userAgent ?? null,
    ]
    if (client) await client.query(sql, params)
    else await pgExec(sql, params)
  } catch (e) {
    console.error("[telemed-audit] write failed (non-fatal):", e, input)
  }
}
