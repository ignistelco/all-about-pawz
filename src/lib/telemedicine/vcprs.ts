import "server-only"
import type pg from "pg"
import {
  MASTER_TENANT,
  getVcprRule,
  type VcprRule,
} from "@/lib/telemedicine/customer"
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
export type { TelemedVetActor, VcprRule }

// ============================================================================
// telemedicine/vcprs.ts — Telemedicine §2.1's VCPR record: the
// virtual_vcprs store's FIRST writer and viewer.
//
// THE DEPENDENCY THIS CLOSES: the §19 booking gate (api/customer/
// telemedicine/consults) refuses a NEW consult in a state whose rule bars
// virtual VCPR establishment (state_vcpr_rules.virtual_vcpr_allowed =
// false — TN among them) UNLESS the pet holds an active virtual_vcprs
// record; follow-ups ride that record. Until this lib, the store had NO
// writer and NO viewer anywhere: the gate honored a record nothing in
// the product could create, so the follow-up path was unsatisfiable by
// real use. §2.1 names the act: "Intake (captures and logs VCPR per
// state)".
//
// Everything below was read from the live schema (information_schema +
// pg_constraint, 2026-10-14), not inferred:
//
//   virtual_vcprs — id, tenant_id, client_id, vet_id, pet_id,
//     state_code char(2), established_at (default now()), expires_at
//     (default now() + 1 year), establishment_session_id (nullable),
//     is_active (default true), created_at. The store's ONLY
//     constraints are its PRIMARY KEY and ONE foreign key: vet_id →
//     veterinarians(id). tenant_id, client_id, pet_id and
//     establishment_session_id are LOGICAL links with no FK — the
//     clinical family's identity pattern (the gate passes the
//     customer's crm_customers id as client_id). Both halves proven
//     behaviorally against the live table (2026-10-14): a bad vet_id
//     is refused 23503 naming virtual_vcprs_vet_id_fkey; rows land
//     with nonexistent tenant/client/pet/session values. There is NO
//     unique constraint — the duplicate discipline below is app-level,
//     and the writer's own session + ownership checks are the only
//     integrity the record has.
//
//   THE GATE'S OWN READ (customer.ts activeVcprFor — the predicate this
//   writer must satisfy, verbatim):
//       SELECT id, vet_id FROM clinical.virtual_vcprs
//        WHERE tenant_id = $1 AND client_id = $2 AND pet_id = $3
//          AND is_active = true AND expires_at > now()
//        ORDER BY established_at DESC LIMIT 1
//   "Active" IS is_active = true AND expires_at > now(). There is no
//   status column, no method column, and no vcpr_type column on this
//   store (vcpr_type is prescriptions' own first-writer vocabulary —
//   module 4's, flagged there; it does not belong here).
//
//   VALIDITY: state_vcpr_rules carries NO VCPR validity period (its
//   max_*_days are prescription day-supply caps). The store's own
//   expires_at DEFAULT — one year from establishment — is the validity
//   the schema carries, so the writer omits expires_at and the database
//   stamps it; nothing is invented here. TN's rule note ("Annual
//   in-person exams") matches that one-year shape.
//
//   METHOD: the store cannot carry how the VCPR was established, so the
//   establishing vet ATTESTS the method at write time — 'in_person' or
//   'virtual' — and it is recorded in the audit row's details (the
//   clinical record of the act), never in a column that doesn't exist.
//   The state rule is enforced against the attestation at write time:
//   a VIRTUAL establishment is refused where the state's rule bars it,
//   with the rule shown (the gate's own phrasing); an in-person
//   establishment is permitted in every state (the gate's refusal copy
//   itself presumes it: "until a VCPR is established in person").
//
//   PATHS: (a) from a COMPLETED consult on this stack — the module 4/5
//   gate for session-derived clinical records; pet/client/state are
//   COPIED from the consult record, never caller-asserted, and
//   establishment_session_id stamps the encounter. (b) a direct
//   recording — the vet records an encounter (in person, or virtual
//   where the state allows) for a named client+pet+state;
//   establishment_session_id stays NULL.
//
//   DUPLICATES: establishing again for the same (client, pet, vet)
//   while an active record stands returns that record unchanged — no
//   second row, no audit row (nothing mutated). This discipline is
//   app-level: the store carries no unique constraint to lean on. A
//   different vet's active record does not block: the gate reads any
//   active record for the pet and books the follow-up with THAT
//   record's vet.
//
//   REVOKE / EXPIRE: the store's vocabulary is is_active + expires_at.
//   Expiry is read-time (the gate's own semantics — an elapsed
//   expires_at reads as no VCPR; the viewer reports it 'expired').
//   Revocation is the one write: the establishing vet flips their own
//   record's is_active to false, with the reason carried by the audit
//   row (the store has no reason column).
//
//   Audit — EVERY mutation writes telemed_audit_log through
//   writeTelemedAudit (audit.ts — the trail's established writer, HIPAA
//   standard: actor ID-tagged): vcpr.established / vcpr.revoked, keyed
//   on the establishment session when there is one, the VCPR id in
//   details (module 5's pattern). Refusals are not mutations and write
//   no row (audit.ts's line).
// ============================================================================

export const VCPR_METHODS = ["in_person", "virtual"] as const
export type VcprMethod = (typeof VCPR_METHODS)[number]

export function isVcprMethod(v: string): v is VcprMethod {
  return (VCPR_METHODS as readonly string[]).includes(v)
}

export interface VetVcpr {
  id: string
  clientId: string
  vetId: string
  petId: string
  stateCode: string
  establishedAt: string
  expiresAt: string
  establishmentSessionId: string | null
  isActive: boolean
  createdAt: string
}

const VCPR_SELECT = `
  SELECT id, client_id::text AS client_id, vet_id::text AS vet_id,
         pet_id::text AS pet_id, state_code, established_at, expires_at,
         establishment_session_id, is_active, created_at
    FROM clinical.virtual_vcprs`

function shapeVcpr(r: any): VetVcpr {
  return {
    id: r.id,
    clientId: r.client_id,
    vetId: r.vet_id,
    petId: r.pet_id,
    stateCode: String(r.state_code || "").trim(),
    establishedAt: r.established_at,
    expiresAt: r.expires_at,
    establishmentSessionId: r.establishment_session_id ?? null,
    isActive: r.is_active === true,
    createdAt: r.created_at,
  }
}

/** One VCPR record by id (tenant predicate only — the viewer reads any
 *  vet's record for a pet; ownership-scoped reads use getOwnVcpr). */
export async function getVcpr(
  client: pg.Client,
  vcprId: string,
): Promise<VetVcpr | null> {
  const res = await client.query(
    `${VCPR_SELECT}
      WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
    [MASTER_TENANT(), vcprId],
  )
  return res.rows[0] ? shapeVcpr(res.rows[0]) : null
}

/** One of the vet's OWN VCPR records (ownership via vet_id). */
export async function getOwnVcpr(
  client: pg.Client,
  vet: TelemedVetActor,
  vcprId: string,
): Promise<VetVcpr | null> {
  const res = await client.query(
    `${VCPR_SELECT}
      WHERE tenant_id = $1 AND id = $2::uuid AND vet_id = $3::uuid LIMIT 1`,
    [MASTER_TENANT(), vcprId, vet.id],
  )
  return res.rows[0] ? shapeVcpr(res.rows[0]) : null
}

/** The vet's own established VCPR records, newest first. */
export async function listVetVcprs(
  client: pg.Client,
  vet: TelemedVetActor,
): Promise<VetVcpr[]> {
  const res = await client.query(
    `${VCPR_SELECT}
      WHERE tenant_id = $1 AND vet_id = $2::uuid
      ORDER BY established_at DESC LIMIT 100`,
    [MASTER_TENANT(), vet.id],
  )
  return res.rows.map(shapeVcpr)
}

export type VcprStatusKind = "active" | "expired" | "inactive" | "none"

export interface VcprStatus {
  status: VcprStatusKind
  vcpr: VetVcpr | null
  rule: VcprRule | null
}

/**
 * The pre-booking read: a pet's VCPR status under the GATE's semantics.
 * The latest record for (client, pet) decides: active (is_active and
 * unexpired — exactly what the gate honors), expired (is_active but the
 * term elapsed), inactive (revoked — is_active false), or none (no
 * record was ever established). The state rule rides along so the
 * caller can show WHY (the record's state, or the asked state when no
 * record exists).
 */
export async function vcprStatusFor(
  client: pg.Client,
  input: { clientId: string; petId: string; stateCode?: string | null },
): Promise<VcprStatus> {
  const res = await client.query(
    `${VCPR_SELECT}
      WHERE tenant_id = $1 AND client_id = $2::uuid AND pet_id = $3::uuid
      ORDER BY established_at DESC LIMIT 1`,
    [MASTER_TENANT(), input.clientId, input.petId],
  )
  const vcpr = res.rows[0] ? shapeVcpr(res.rows[0]) : null
  const ruleState = vcpr?.stateCode || input.stateCode || null
  const rule = ruleState ? await getVcprRule(client, ruleState) : null
  if (!vcpr) return { status: "none", vcpr: null, rule }
  if (!vcpr.isActive) return { status: "inactive", vcpr, rule }
  if (new Date(vcpr.expiresAt).getTime() <= Date.now()) {
    return { status: "expired", vcpr, rule }
  }
  return { status: "active", vcpr, rule }
}

async function auditVcpr(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  action: "vcpr.established" | "vcpr.revoked",
  vcpr: VetVcpr,
  reason: string,
  details?: Record<string, unknown>,
): Promise<void> {
  await writeTelemedAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: actorAuthUserId,
    actorType: "vet",
    action,
    consultationSessionId: vcpr.establishmentSessionId,
    patientRef: vcpr.petId,
    reason,
    details: { vcprId: vcpr.id, vetId: vet.id, ...details },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
}

export interface EstablishVcprInput {
  /** From a completed consult: pet/client/state copy from the session. */
  sessionId?: string | null
  /** Direct recording: the encounter's parties + state, vet-attested. */
  clientId?: string | null
  petId?: string | null
  stateCode?: string | null
  /** The vet's attestation of how the VCPR was established. */
  method: VcprMethod
}

export type EstablishVcprResult =
  | { ok: true; vcpr: VetVcpr; alreadyEstablished: boolean }
  | {
      ok: false
      error:
        | "consult_not_found"
        | "consult_not_completed"
        | "state_rule_missing"
        | "virtual_not_allowed"
      status?: string
      rule?: VcprRule
    }

/**
 * Establish a VCPR record (§2.1's capture + log). From a completed
 * consult (the vet's own) or as a direct recording; the state rule is
 * read at write time and enforced against the attested method; an
 * already-active record for the same vet+pet is returned unchanged.
 * expires_at is the store's own one-year default — never set here.
 */
export async function establishVcpr(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  input: EstablishVcprInput,
): Promise<EstablishVcprResult> {
  let clientId: string | null = null
  let petId: string | null = null
  let stateCode: string | null = null
  let sessionId: string | null = null

  if (input.sessionId) {
    const sRes = await client.query(
      `SELECT id, pet_id::text AS pet_id, client_id::text AS client_id,
              patient_state, status
         FROM clinical.consultation_sessions
        WHERE tenant_id = $1 AND id = $2::uuid AND vet_id = $3::uuid LIMIT 1`,
      [MASTER_TENANT(), input.sessionId, vet.id],
    )
    const session = sRes.rows[0]
    if (!session) return { ok: false, error: "consult_not_found" }
    if (session.status !== "completed") {
      return {
        ok: false,
        error: "consult_not_completed",
        status: session.status,
      }
    }
    clientId = session.client_id ?? null
    petId = session.pet_id ?? null
    stateCode = String(session.patient_state || "").trim().toUpperCase()
    sessionId = session.id
  } else {
    clientId = input.clientId ?? null
    petId = input.petId ?? null
    stateCode = String(input.stateCode || "").trim().toUpperCase()
  }
  if (!clientId || !petId || !stateCode) {
    return { ok: false, error: "consult_not_found" }
  }

  const rule = await getVcprRule(client, stateCode)
  if (!rule) return { ok: false, error: "state_rule_missing" }
  if (input.method === "virtual" && !rule.virtualVcprAllowed) {
    return { ok: false, error: "virtual_not_allowed", rule }
  }

  // An active record for this same vet + pet already stands — the
  // establishment is already true; return it unchanged (no second
  // row, no audit row: nothing mutated).
  const exRes = await client.query(
    `SELECT id FROM clinical.virtual_vcprs
      WHERE tenant_id = $1 AND client_id = $2::uuid AND pet_id = $3::uuid
        AND vet_id = $4::uuid AND is_active = true AND expires_at > now()
      ORDER BY established_at DESC LIMIT 1`,
    [MASTER_TENANT(), clientId, petId, vet.id],
  )
  const existingId = exRes.rows[0]?.id
  if (existingId) {
    const existing = await getVcpr(client, existingId)
    if (existing) return { ok: true, vcpr: existing, alreadyEstablished: true }
  }

  const ins = await client.query(
    `INSERT INTO clinical.virtual_vcprs
       (tenant_id, client_id, vet_id, pet_id, state_code,
        establishment_session_id)
     VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5, $6::uuid)
     RETURNING id`,
    [MASTER_TENANT(), clientId, vet.id, petId, stateCode, sessionId],
  )
  const vcprId = ins.rows[0]?.id
  if (!vcprId) return { ok: false, error: "consult_not_found" }
  const vcpr = await getVcpr(client, vcprId)
  if (!vcpr) return { ok: false, error: "consult_not_found" }
  await auditVcpr(
    client,
    vet,
    actorAuthUserId,
    req,
    "vcpr.established",
    vcpr,
    `VCPR established by ${vet.displayName} (${input.method === "in_person" ? "in person" : "virtual"}) under the ${rule.stateName} rule`,
    { method: input.method, stateCode },
  )
  return { ok: true, vcpr, alreadyEstablished: false }
}

export type RevokeVcprResult =
  | { ok: true; vcpr: VetVcpr; alreadyInactive: boolean }
  | { ok: false; error: "vcpr_not_found" }

/**
 * Revoke one of the vet's OWN VCPR records: is_active flips to false —
 * the store's one revocation word. The gate stops honoring the record
 * immediately (its predicate requires is_active = true). The reason
 * rides the audit row; the store carries no reason column.
 */
export async function revokeVcpr(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  input: { vcprId: string; reason?: string | null },
): Promise<RevokeVcprResult> {
  const vcpr = await getOwnVcpr(client, vet, input.vcprId)
  if (!vcpr) return { ok: false, error: "vcpr_not_found" }
  if (!vcpr.isActive) return { ok: true, vcpr, alreadyInactive: true }
  await client.query(
    `UPDATE clinical.virtual_vcprs SET is_active = false
      WHERE tenant_id = $1 AND id = $2::uuid AND vet_id = $3::uuid
        AND is_active = true`,
    [MASTER_TENANT(), vcpr.id, vet.id],
  )
  const after = await getOwnVcpr(client, vet, vcpr.id)
  if (!after) return { ok: false, error: "vcpr_not_found" }
  const reason =
    (input.reason && input.reason.trim()) ||
    `VCPR revoked by ${vet.displayName}`
  await auditVcpr(client, vet, actorAuthUserId, req, "vcpr.revoked", after, reason, {
    stateCode: after.stateCode,
  })
  return { ok: true, vcpr: after, alreadyInactive: false }
}
