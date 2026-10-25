import "server-only"
import { randomUUID } from "node:crypto"
import type pg from "pg"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { supabaseConfig, supabaseReady } from "@/lib/repo"
import {
  hashRegisterPin,
  verifyRegisterPin,
} from "@/lib/enterprise/register-pin"
import {
  writeTelemedAudit,
  requestIp,
  requestUserAgent,
  type TelemedActorType,
} from "@/lib/telemedicine/audit"
import {
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"
import { telemedSession } from "@/lib/telemedicine/session"
import {
  generateTotpSecret,
  otpauthUri,
  verifyTotp,
  newUnlockToken,
  hashUnlockToken,
} from "@/lib/telemedicine/cabinet-crypto"

// ============================================================================
// telemedicine/cabinet.ts — THE FILE CABINET (Sunny's rulings, 2026-10-14
// ~19:10–19:14 CDT): telemedicine's document store behind its own gate.
//
// The consult's documents live in OUR storage — Zoom is transport, never
// the doc store ("if zoom is not storing the docs and we're storing the
// docs, we need that extra level of security"). The gate, exactly as
// ruled, in order:
//   1. A SEPARATE PRIVILEGE — "another privilege with another access
//      password. Being in the getting access to the portal is not access
//      to files." platform_module_permissions cannot seat this grant —
//      its subject FK is (tenant_id, staff_id) → crm_staff (firsthand,
//      pg_constraint) and the cabinet's audiences (veterinarians,
//      crm_customers) are not staff — so telemed_cabinet_grants mirrors
//      that table's shape (module_code 'telemed_cabinet', access_level
//      read|write|full, granted_by/at) keyed to the telemed actor.
//   2. A 4-DIGIT PIN on every open — per-user, scrypt-hashed with the
//      codebase's register-pin helpers (never plaintext, never
//      returned), attempt-counted with lockout (below).
//   3. AN AUTHENTICATOR (TOTP, RFC 6238) on the high-risk acts ONLY —
//      his pick: (a) the first unlock from a device the user has never
//      completed an unlock from, (b) any download/export. Daily opens
//      on a known device never demand it.
//
// NUMBERS (implemented here, stated on the faces):
//   · PIN failures: lockout after 5 consecutive failures, 15 minutes.
//   · Cabinet unlock life: 30 minutes (server-side record; re-lock or
//     expiry closes the cabinet; the PIN is demanded again).
//   · New-device challenge life: 5 minutes, single-use.
//   · Signed URLs: 900 seconds (the B3 attachments precedent).
//   · File cap: 10 MB per file (the platform's documents precedent).
//   · TOTP: SHA-1, 30s step, 6 digits, ±1 step window, replay-guarded
//     by the last accepted step.
//
// STORES (migration 20261069, live; the .sql is the record):
// telemed_cabinet_grants / _credentials / _devices / _unlocks /
// _challenges / _files + the PRIVATE bucket `telemed-files` (objects
// served only through these routes' short-lived signed URLs).
// crm_documents is NOT this store (CRM customer documents + e-signature
// workflow; no consult link, no scan state — firsthand census).
//
// AUDIT: every gate event lands in telemed_audit_log through
// writeTelemedAudit (HIPAA standard — actor ID-tagged): cabinet.granted,
// cabinet.grant_revoked, cabinet.pin_set, cabinet.pin_failed,
// cabinet.pin_locked_out, cabinet.totp_enrolled,
// cabinet.totp_challenge_failed, cabinet.unlocked, cabinet.locked,
// cabinet.uploaded, cabinet.viewed, cabinet.downloaded,
// cabinet.admin_reset. Details carry IDs ONLY — never a PIN, a hash, a
// TOTP secret, a code, or a signed URL.
//
// PARTY ISOLATION IN SQL: a party reads/uploads/downloads only files of
// consults they are a party to (vet: consultation_sessions.vet_id =
// the vet's roster id; owner: client_id = the owner's crm_customers
// id), tenant-scoped on every predicate. Anything outside reads as
// nonexistent (404), never as forbidden-but-present.
// ============================================================================

export const CABINET_MODULE_CODE = "telemed_cabinet"
export const CABINET_BUCKET = "telemed-files"
export const CABINET_PIN_MAX_FAILED_ATTEMPTS = 5
export const CABINET_PIN_LOCKOUT_MINUTES = 15
export const CABINET_UNLOCK_TTL_MINUTES = 30
export const CABINET_CHALLENGE_TTL_MINUTES = 5
export const CABINET_SIGNED_URL_SECONDS = 900
export const CABINET_MAX_FILE_BYTES = 10 * 1024 * 1024

// ---------------------------------------------------------------------------
// Actors.
// ---------------------------------------------------------------------------

export interface CabinetActor {
  tenantId: string
  authUserId: string
  actorType: "vet" | "pet_owner"
  /** veterinarians.id (vet) or crm_customers.id (pet owner). */
  actorId: string
  email: string
  displayName: string
  /** M3 capability set for this actor (roles.ts). Vets hold the vet
   *  set; pet owners hold the customer set. Additive only — no
   *  existing CabinetActor consumer reads this field yet, and adding
   *  it changes no resolution outcome. */
  capabilities: string[]
}

export type ActorResolution =
  | { kind: "ok"; actor: CabinetActor }
  | { kind: "no_session" }
  | { kind: "not_participant" }
  | { kind: "unavailable" }

/** Vet audience: pawz-auth session → veterinarians.user_id roster row.
 *  M3: the resolved vet carries the vet capability set, and resolution
 *  refuses (not_participant) when the vet lacks commitment.inspect —
 *  which no roster vet does, since the vet set includes it by
 *  construction. The rxSessionUser identity step itself is unchanged;
 *  the capability check is the one new leg, and it cannot newly deny
 *  a roster vet. */
export async function resolveCabinetVet(): Promise<ActorResolution> {
  const user = await rxSessionUser()
  if (!user) return { kind: "no_session" }
  if (!user.authUserId) return { kind: "not_participant" }
  const found = await withPg(async (client) => ({
    vet: await resolveTelemedVet(client, user.authUserId),
  }))
  if (!found) return { kind: "unavailable" }
  const vet = found.vet
  if (!vet) return { kind: "not_participant" }
  const { capabilitiesForRole } = await import("@/lib/capabilities/roles")
  const capabilities = [...capabilitiesForRole("vet")]
  if (!capabilities.includes("commitment.inspect")) return { kind: "not_participant" }
  return {
    kind: "ok",
    actor: {
      tenantId: TENANT_ID(),
      authUserId: user.authUserId,
      actorType: "vet",
      actorId: vet.id,
      email: user.email ?? "",
      displayName: vet.displayName,
      capabilities,
    },
  }
}

/** Pet-owner audience: pawz-auth session → telemed identity (CRM row). */
export async function resolveCabinetOwner(): Promise<ActorResolution> {
  const { user, identity } = await telemedSession()
  if (!user) return { kind: "no_session" }
  if (!identity || !identity.crmCustomerId || !user.authUserId) {
    return { kind: "not_participant" }
  }
  // M3: pet owners hold the customer capability set (same additive
  // annotation as the vet leg above).
  const { capabilitiesForRole } = await import("@/lib/capabilities/roles")
  return {
    kind: "ok",
    actor: {
      tenantId: TENANT_ID(),
      authUserId: user.authUserId,
      actorType: "pet_owner",
      actorId: identity.crmCustomerId,
      email: identity.email,
      displayName: identity.email,
      capabilities: [...capabilitiesForRole("customer")],
    },
  }
}

// ---------------------------------------------------------------------------
// Audit (IDs only in details — see the header's hard gate).
// ---------------------------------------------------------------------------

async function cabinetAudit(
  client: pg.Client | null,
  input: {
    tenantId: string
    actorId: string | null
    actorType: TelemedActorType
    action: string
    sessionId?: string | null
    patientRef?: string | null
    details?: Record<string, unknown>
    req?: Request | null
  },
): Promise<void> {
  await writeTelemedAudit(client, {
    tenantId: input.tenantId,
    actorId: input.actorId,
    actorType: input.actorType,
    action: input.action,
    consultationSessionId: input.sessionId ?? null,
    patientRef: input.patientRef ?? null,
    details: input.details ?? {},
    ipAddress: input.req ? requestIp(input.req) : null,
    userAgent: input.req ? requestUserAgent(input.req) : null,
  })
}

// ---------------------------------------------------------------------------
// The privilege (telemed_cabinet_grants).
// ---------------------------------------------------------------------------

export type CabinetAccessLevel = "read" | "write" | "full"
const LEVEL_RANK: Record<CabinetAccessLevel, number> = {
  read: 1,
  write: 2,
  full: 3,
}
export const levelAtLeast = (
  level: CabinetAccessLevel,
  required: CabinetAccessLevel,
): boolean => LEVEL_RANK[level] >= LEVEL_RANK[required]

export interface CabinetGrant {
  accessLevel: CabinetAccessLevel
  grantedAt: string | null
  grantedByEmail: string | null
}

export async function getCabinetGrant(
  client: pg.Client,
  tenantId: string,
  authUserId: string,
): Promise<CabinetGrant | null> {
  const res = await client.query(
    `SELECT access_level, granted_at, granted_by_email
       FROM clinical.telemed_cabinet_grants
      WHERE tenant_id = $1 AND auth_user_id = $2::uuid LIMIT 1`,
    [tenantId, authUserId],
  )
  const r = res.rows[0]
  if (!r) return null
  return {
    accessLevel: r.access_level as CabinetAccessLevel,
    grantedAt: r.granted_at ? new Date(r.granted_at).toISOString() : null,
    grantedByEmail: r.granted_by_email ?? null,
  }
}

// ---------------------------------------------------------------------------
// Credentials (PIN hash + attempts/lockout + TOTP enrollment state).
// ---------------------------------------------------------------------------

interface CredentialsRow {
  pin_hash: string | null
  pin_updated_at: string | null
  failed_attempts: number
  locked_until: string | null
  totp_pending_secret: string | null
  totp_secret: string | null
  totp_enrolled_at: string | null
  last_totp_step: number | null
}

async function getCredentialsRow(
  client: pg.Client,
  tenantId: string,
  authUserId: string,
): Promise<CredentialsRow | null> {
  const res = await client.query(
    `SELECT pin_hash, pin_updated_at, failed_attempts, locked_until,
            totp_pending_secret, totp_secret, totp_enrolled_at, last_totp_step
       FROM clinical.telemed_cabinet_credentials
      WHERE tenant_id = $1 AND auth_user_id = $2::uuid LIMIT 1`,
    [tenantId, authUserId],
  )
  return (res.rows[0] as CredentialsRow) ?? null
}

async function ensureCredentialsRow(
  client: pg.Client,
  actor: CabinetActor,
): Promise<CredentialsRow> {
  await client.query(
    `INSERT INTO clinical.telemed_cabinet_credentials
       (tenant_id, auth_user_id, actor_type, actor_id)
     VALUES ($1, $2::uuid, $3, $4::uuid)
     ON CONFLICT (tenant_id, auth_user_id) DO NOTHING`,
    [actor.tenantId, actor.authUserId, actor.actorType, actor.actorId],
  )
  const row = await getCredentialsRow(client, actor.tenantId, actor.authUserId)
  if (!row) throw new Error("cabinet_credentials_unavailable")
  return row
}

export interface CabinetGateState {
  pinSet: boolean
  totpEnrolled: boolean
  pinLockedUntil: string | null
}

export function gateStateFromRow(row: CredentialsRow | null): CabinetGateState {
  const lockedUntil =
    row?.locked_until && new Date(row.locked_until).getTime() > Date.now()
      ? new Date(row.locked_until).toISOString()
      : null
  return {
    pinSet: Boolean(row?.pin_hash),
    totpEnrolled: Boolean(row?.totp_enrolled_at && row?.totp_secret),
    pinLockedUntil: lockedUntil,
  }
}

export async function getCabinetGateState(
  client: pg.Client,
  actor: CabinetActor,
): Promise<CabinetGateState> {
  return gateStateFromRow(
    await getCredentialsRow(client, actor.tenantId, actor.authUserId),
  )
}

// ---------------------------------------------------------------------------
// PIN: set/change + the failure path (attempt counting + lockout).
// ---------------------------------------------------------------------------

const CABINET_PIN_PATTERN = /^[0-9]{4}$/

export type SetPinResult =
  | { ok: true; changed: boolean }
  | {
      ok: false
      error:
        | "invalid_pin_format"
        | "current_pin_required"
        | "incorrect_current_pin"
        | "pin_locked_out"
      pinLockedUntil?: string | null
    }

/** Record a failed PIN presentation; engages the lockout at the cap. */
async function registerPinFailure(
  client: pg.Client,
  actor: CabinetActor,
  row: CredentialsRow,
  req?: Request | null,
): Promise<{ failedAttempts: number; lockedUntil: string | null }> {
  const attempts = (row.failed_attempts ?? 0) + 1
  const locks = attempts >= CABINET_PIN_MAX_FAILED_ATTEMPTS
  const res = await client.query(
    `UPDATE clinical.telemed_cabinet_credentials
        SET failed_attempts = $3,
            locked_until = CASE WHEN $4
              THEN now() + ($5 || ' minutes')::interval ELSE locked_until END,
            updated_at = now()
      WHERE tenant_id = $1 AND auth_user_id = $2::uuid
      RETURNING failed_attempts, locked_until`,
    [
      actor.tenantId,
      actor.authUserId,
      attempts,
      locks,
      String(CABINET_PIN_LOCKOUT_MINUTES),
    ],
  )
  const updated = res.rows[0]
  await cabinetAudit(client, {
    tenantId: actor.tenantId,
    actorId: actor.authUserId,
    actorType: actor.actorType,
    action: "cabinet.pin_failed",
    details: { attempts },
    req,
  })
  if (locks) {
    await cabinetAudit(client, {
      tenantId: actor.tenantId,
      actorId: actor.authUserId,
      actorType: actor.actorType,
      action: "cabinet.pin_locked_out",
      details: { attempts, lockoutMinutes: CABINET_PIN_LOCKOUT_MINUTES },
      req,
    })
  }
  return {
    failedAttempts: updated?.failed_attempts ?? attempts,
    lockedUntil: updated?.locked_until
      ? new Date(updated.locked_until).toISOString()
      : null,
  }
}

export async function setCabinetPin(
  client: pg.Client,
  actor: CabinetActor,
  input: { pin: string; currentPin?: string | null; req?: Request | null },
): Promise<SetPinResult> {
  if (!CABINET_PIN_PATTERN.test(input.pin || "")) {
    return { ok: false, error: "invalid_pin_format" }
  }
  const row = await ensureCredentialsRow(client, actor)
  const state = gateStateFromRow(row)
  if (state.pinLockedUntil) {
    return {
      ok: false,
      error: "pin_locked_out",
      pinLockedUntil: state.pinLockedUntil,
    }
  }
  if (row.pin_hash) {
    if (!input.currentPin) return { ok: false, error: "current_pin_required" }
    if (!verifyRegisterPin(input.currentPin, row.pin_hash)) {
      await registerPinFailure(client, actor, row, input.req)
      return { ok: false, error: "incorrect_current_pin" }
    }
  }
  await client.query(
    `UPDATE clinical.telemed_cabinet_credentials
        SET pin_hash = $3, pin_updated_at = now(), failed_attempts = 0,
            locked_until = NULL, updated_at = now()
      WHERE tenant_id = $1 AND auth_user_id = $2::uuid`,
    [actor.tenantId, actor.authUserId, hashRegisterPin(input.pin)],
  )
  await cabinetAudit(client, {
    tenantId: actor.tenantId,
    actorId: actor.authUserId,
    actorType: actor.actorType,
    action: "cabinet.pin_set",
    details: { change: Boolean(row.pin_hash) },
    req: input.req,
  })
  return { ok: true, changed: Boolean(row.pin_hash) }
}

// ---------------------------------------------------------------------------
// Unlocks (server-side records; the presented token is hashed at rest).
// ---------------------------------------------------------------------------

interface UnlockRow {
  id: string
  device_id: string | null
  expires_at: string
}

export async function getLiveUnlock(
  client: pg.Client,
  actor: CabinetActor,
  token: string | null | undefined,
): Promise<UnlockRow | null> {
  if (!token) return null
  const res = await client.query(
    `SELECT id, device_id, expires_at
       FROM clinical.telemed_cabinet_unlocks
      WHERE tenant_id = $1 AND auth_user_id = $2::uuid AND token_hash = $3
        AND revoked_at IS NULL AND expires_at > now()
      LIMIT 1`,
    [actor.tenantId, actor.authUserId, hashUnlockToken(token)],
  )
  const r = res.rows[0]
  if (!r) return null
  return {
    id: r.id,
    device_id: r.device_id ?? null,
    expires_at: new Date(r.expires_at).toISOString(),
  }
}

async function mintUnlock(
  client: pg.Client,
  actor: CabinetActor,
  deviceId: string,
): Promise<{ token: string; expiresAt: string }> {
  const token = newUnlockToken()
  const res = await client.query(
    `INSERT INTO clinical.telemed_cabinet_unlocks
       (tenant_id, auth_user_id, device_id, token_hash, expires_at)
     VALUES ($1, $2::uuid, $3, $4, now() + ($5 || ' minutes')::interval)
     RETURNING expires_at`,
    [
      actor.tenantId,
      actor.authUserId,
      deviceId,
      hashUnlockToken(token),
      String(CABINET_UNLOCK_TTL_MINUTES),
    ],
  )
  await client.query(
    `UPDATE clinical.telemed_cabinet_devices
        SET last_unlock_at = now(),
            first_unlock_at = COALESCE(first_unlock_at, now())
      WHERE tenant_id = $1 AND auth_user_id = $2::uuid AND device_id = $3`,
    [actor.tenantId, actor.authUserId, deviceId],
  )
  return {
    token,
    expiresAt: new Date(res.rows[0].expires_at).toISOString(),
  }
}

export async function revokeUnlock(
  client: pg.Client,
  actor: CabinetActor,
  token: string | null | undefined,
  req?: Request | null,
): Promise<boolean> {
  if (!token) return false
  const res = await client.query(
    `UPDATE clinical.telemed_cabinet_unlocks
        SET revoked_at = now()
      WHERE tenant_id = $1 AND auth_user_id = $2::uuid AND token_hash = $3
        AND revoked_at IS NULL
      RETURNING id`,
    [actor.tenantId, actor.authUserId, hashUnlockToken(token)],
  )
  if ((res.rowCount ?? 0) === 0) return false
  await cabinetAudit(client, {
    tenantId: actor.tenantId,
    actorId: actor.authUserId,
    actorType: actor.actorType,
    action: "cabinet.locked",
    details: { unlockId: res.rows[0].id },
    req,
  })
  return true
}

// ---------------------------------------------------------------------------
// The unlock flow: PIN first, then the new-device authenticator challenge.
// ---------------------------------------------------------------------------

export type UnlockStep1Result =
  | { status: "unlocked"; token: string; expiresAt: string }
  | { status: "totp_required"; challengeId: string; challengeExpiresAt: string }
  | {
      status: "refused"
      error:
        | "pin_not_set"
        | "incorrect_pin"
        | "pin_locked_out"
        | "totp_enrollment_required"
      pinLockedUntil?: string | null
      attemptsRemaining?: number
    }

export async function attemptCabinetUnlock(
  client: pg.Client,
  actor: CabinetActor,
  input: { pin: string; deviceId: string; req?: Request | null },
): Promise<UnlockStep1Result> {
  const row = await getCredentialsRow(client, actor.tenantId, actor.authUserId)
  if (!row?.pin_hash) return { status: "refused", error: "pin_not_set" }
  const state = gateStateFromRow(row)
  if (state.pinLockedUntil) {
    return {
      status: "refused",
      error: "pin_locked_out",
      pinLockedUntil: state.pinLockedUntil,
    }
  }
  if (!verifyRegisterPin(input.pin || "", row.pin_hash)) {
    const failure = await registerPinFailure(client, actor, row, input.req)
    return {
      status: "refused",
      error: failure.lockedUntil ? "pin_locked_out" : "incorrect_pin",
      pinLockedUntil: failure.lockedUntil,
      attemptsRemaining: Math.max(
        0,
        CABINET_PIN_MAX_FAILED_ATTEMPTS - failure.failedAttempts,
      ),
    }
  }
  // PIN accepted — reset the failure counter before the device question.
  await client.query(
    `UPDATE clinical.telemed_cabinet_credentials
        SET failed_attempts = 0, locked_until = NULL, updated_at = now()
      WHERE tenant_id = $1 AND auth_user_id = $2::uuid`,
    [actor.tenantId, actor.authUserId],
  )
  const device = await client.query(
    `SELECT id, first_unlock_at FROM clinical.telemed_cabinet_devices
      WHERE tenant_id = $1 AND auth_user_id = $2::uuid AND device_id = $3
      LIMIT 1`,
    [actor.tenantId, actor.authUserId, input.deviceId],
  )
  const known = device.rows[0] && device.rows[0].first_unlock_at
  if (known) {
    const minted = await mintUnlock(client, actor, input.deviceId)
    await cabinetAudit(client, {
      tenantId: actor.tenantId,
      actorId: actor.authUserId,
      actorType: actor.actorType,
      action: "cabinet.unlocked",
      details: { device: "known" },
      req: input.req,
    })
    return { status: "unlocked", token: minted.token, expiresAt: minted.expiresAt }
  }
  // A device this user has never completed an unlock from: Sunny's
  // high-risk act (a) — the authenticator decides before any unlock.
  if (!row.totp_secret || !row.totp_enrolled_at) {
    return { status: "refused", error: "totp_enrollment_required" }
  }
  const challenge = await client.query(
    `INSERT INTO clinical.telemed_cabinet_challenges
       (tenant_id, auth_user_id, device_id, purpose, expires_at)
     VALUES ($1, $2::uuid, $3, 'new_device_unlock',
             now() + ($4 || ' minutes')::interval)
     RETURNING id, expires_at`,
    [
      actor.tenantId,
      actor.authUserId,
      input.deviceId,
      String(CABINET_CHALLENGE_TTL_MINUTES),
    ],
  )
  return {
    status: "totp_required",
    challengeId: challenge.rows[0].id,
    challengeExpiresAt: new Date(challenge.rows[0].expires_at).toISOString(),
  }
}

export type UnlockStep2Result =
  | { status: "unlocked"; token: string; expiresAt: string }
  | {
      status: "refused"
      error: "challenge_not_found" | "challenge_expired" | "invalid_code"
    }

/** Verify the new-device TOTP challenge; on success the device becomes
 *  known and the unlock is minted. */
export async function verifyCabinetUnlockChallenge(
  client: pg.Client,
  actor: CabinetActor,
  input: { challengeId: string; code: string; req?: Request | null },
): Promise<UnlockStep2Result> {
  const res = await client.query(
    `SELECT id, device_id, expires_at, consumed_at
       FROM clinical.telemed_cabinet_challenges
      WHERE tenant_id = $1 AND auth_user_id = $2::uuid AND id = $3::uuid
        AND purpose = 'new_device_unlock'
      LIMIT 1`,
    [actor.tenantId, actor.authUserId, input.challengeId],
  )
  const challenge = res.rows[0]
  if (!challenge || challenge.consumed_at) {
    return { status: "refused", error: "challenge_not_found" }
  }
  if (new Date(challenge.expires_at).getTime() <= Date.now()) {
    return { status: "refused", error: "challenge_expired" }
  }
  const verdict = await verifyActorTotp(client, actor, input.code, input.req)
  if (!verdict.ok) return { status: "refused", error: "invalid_code" }
  await client.query(
    `UPDATE clinical.telemed_cabinet_challenges
        SET consumed_at = now() WHERE id = $1::uuid`,
    [challenge.id],
  )
  await client.query(
    `INSERT INTO clinical.telemed_cabinet_devices
       (tenant_id, auth_user_id, device_id, totp_verified_at)
     VALUES ($1, $2::uuid, $3, now())
     ON CONFLICT (tenant_id, auth_user_id, device_id)
       DO UPDATE SET totp_verified_at = now()`,
    [actor.tenantId, actor.authUserId, challenge.device_id],
  )
  const minted = await mintUnlock(client, actor, challenge.device_id)
  await cabinetAudit(client, {
    tenantId: actor.tenantId,
    actorId: actor.authUserId,
    actorType: actor.actorType,
    action: "cabinet.unlocked",
    details: { device: "new", totp: true },
    req: input.req,
  })
  return { status: "unlocked", token: minted.token, expiresAt: minted.expiresAt }
}

// ---------------------------------------------------------------------------
// The authenticator: enrollment (pending → confirmed) + verification.
// ---------------------------------------------------------------------------

export type BeginTotpResult =
  | { ok: true; secret: string; otpauthUri: string }
  | { ok: false; error: "pin_not_set" | "already_enrolled" }

/**
 * Begin enrollment: a fresh pending secret. The secret + URI are
 * returned EXACTLY here (the enrollment display) and never by any read
 * afterwards — the write-only discipline.
 */
export async function beginTotpEnrollment(
  client: pg.Client,
  actor: CabinetActor,
): Promise<BeginTotpResult> {
  const row = await ensureCredentialsRow(client, actor)
  if (!row.pin_hash) return { ok: false, error: "pin_not_set" }
  if (row.totp_enrolled_at && row.totp_secret) {
    return { ok: false, error: "already_enrolled" }
  }
  const secret = generateTotpSecret()
  await client.query(
    `UPDATE clinical.telemed_cabinet_credentials
        SET totp_pending_secret = $3, updated_at = now()
      WHERE tenant_id = $1 AND auth_user_id = $2::uuid`,
    [actor.tenantId, actor.authUserId, secret],
  )
  return { ok: true, secret, otpauthUri: otpauthUri(secret, actor.email) }
}

export async function confirmTotpEnrollment(
  client: pg.Client,
  actor: CabinetActor,
  input: { code: string; req?: Request | null },
): Promise<{ ok: boolean; error?: "no_pending_enrollment" | "invalid_code" }> {
  const row = await getCredentialsRow(client, actor.tenantId, actor.authUserId)
  if (!row?.totp_pending_secret) {
    return { ok: false, error: "no_pending_enrollment" }
  }
  const verdict = verifyTotp(row.totp_pending_secret, input.code, {
    lastAcceptedStep: row.last_totp_step,
  })
  if (!verdict.ok) {
    await cabinetAudit(client, {
      tenantId: actor.tenantId,
      actorId: actor.authUserId,
      actorType: actor.actorType,
      action: "cabinet.totp_challenge_failed",
      details: { context: "enrollment" },
      req: input.req,
    })
    return { ok: false, error: "invalid_code" }
  }
  await client.query(
    `UPDATE clinical.telemed_cabinet_credentials
        SET totp_secret = totp_pending_secret, totp_pending_secret = NULL,
            totp_enrolled_at = now(), last_totp_step = $3, updated_at = now()
      WHERE tenant_id = $1 AND auth_user_id = $2::uuid`,
    [actor.tenantId, actor.authUserId, verdict.step],
  )
  await cabinetAudit(client, {
    tenantId: actor.tenantId,
    actorId: actor.authUserId,
    actorType: actor.actorType,
    action: "cabinet.totp_enrolled",
    req: input.req,
  })
  return { ok: true }
}

/** Verify a TOTP code for a high-risk act (replay-guarded; the accepted
 *  step is persisted so the same code can never be spent twice). */
export async function verifyActorTotp(
  client: pg.Client,
  actor: CabinetActor,
  code: string,
  req?: Request | null,
  context = "high_risk",
): Promise<{ ok: boolean; error?: "totp_enrollment_required" | "invalid_code" }> {
  const row = await getCredentialsRow(client, actor.tenantId, actor.authUserId)
  if (!row?.totp_secret || !row.totp_enrolled_at) {
    return { ok: false, error: "totp_enrollment_required" }
  }
  const verdict = verifyTotp(row.totp_secret, code, {
    lastAcceptedStep: row.last_totp_step,
  })
  if (!verdict.ok) {
    await cabinetAudit(client, {
      tenantId: actor.tenantId,
      actorId: actor.authUserId,
      actorType: actor.actorType,
      action: "cabinet.totp_challenge_failed",
      details: { context },
      req,
    })
    return { ok: false, error: "invalid_code" }
  }
  await client.query(
    `UPDATE clinical.telemed_cabinet_credentials
        SET last_totp_step = $3, updated_at = now()
      WHERE tenant_id = $1 AND auth_user_id = $2::uuid`,
    [actor.tenantId, actor.authUserId, verdict.step],
  )
  return { ok: true }
}

// ---------------------------------------------------------------------------
// Consults + files (the party predicate lives in SQL, tenant-scoped).
// ---------------------------------------------------------------------------

export interface CabinetConsult {
  id: string
  petId: string | null
  petName: string | null
  scheduledAt: string | null
  status: string
}

const PARTY_PREDICATE = `(($3 = 'vet' AND s.vet_id = $2::uuid)
                       OR ($3 = 'pet_owner' AND s.client_id = $2::uuid))`

export async function listCabinetConsults(
  client: pg.Client,
  actor: CabinetActor,
): Promise<CabinetConsult[]> {
  const res = await client.query(
    `SELECT s.id, s.pet_id, s.scheduled_at, s.status, p.name AS pet_name
       FROM clinical.consultation_sessions s
       LEFT JOIN public.crm_pets p ON p.id = s.pet_id
      WHERE s.tenant_id = $1 AND ${PARTY_PREDICATE}
      ORDER BY s.scheduled_at DESC NULLS LAST, s.created_at DESC
      LIMIT 100`,
    [actor.tenantId, actor.actorId, actor.actorType],
  )
  return res.rows.map((r: any) => ({
    id: r.id,
    petId: r.pet_id ?? null,
    petName: r.pet_name ?? null,
    scheduledAt: r.scheduled_at ? new Date(r.scheduled_at).toISOString() : null,
    status: r.status,
  }))
}

async function partySession(
  client: pg.Client,
  actor: CabinetActor,
  sessionId: string,
): Promise<{ id: string; petId: string | null } | null> {
  const res = await client.query(
    `SELECT s.id, s.pet_id
       FROM clinical.consultation_sessions s
      WHERE s.tenant_id = $1 AND s.id = $4::uuid AND ${PARTY_PREDICATE}
      LIMIT 1`,
    [actor.tenantId, actor.actorId, actor.actorType, sessionId],
  )
  const r = res.rows[0]
  return r ? { id: r.id, petId: r.pet_id ?? null } : null
}

export interface CabinetFile {
  id: string
  sessionId: string
  petId: string | null
  fileName: string
  mimeType: string | null
  sizeBytes: number
  scanStatus: string
  uploadedByType: string
  uploadedByMe: boolean
  createdAt: string | null
}

function shapeFile(r: any, actor: CabinetActor): CabinetFile {
  return {
    id: r.id,
    sessionId: r.session_id,
    petId: r.pet_id ?? null,
    fileName: r.file_name,
    mimeType: r.mime_type ?? null,
    sizeBytes: Number(r.size_bytes),
    scanStatus: r.scan_status,
    uploadedByType: r.uploader_actor_type,
    uploadedByMe: r.uploader_auth_user_id === actor.authUserId,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
  }
}

export async function listCabinetFiles(
  client: pg.Client,
  actor: CabinetActor,
): Promise<CabinetFile[]> {
  const res = await client.query(
    `SELECT f.id, f.session_id, f.pet_id, f.file_name, f.mime_type,
            f.size_bytes, f.scan_status, f.uploader_actor_type,
            f.uploader_auth_user_id, f.created_at
       FROM clinical.telemed_cabinet_files f
       JOIN clinical.consultation_sessions s
         ON s.id = f.session_id AND s.tenant_id = f.tenant_id
      WHERE f.tenant_id = $1 AND ${PARTY_PREDICATE}
      ORDER BY f.created_at DESC
      LIMIT 200`,
    [actor.tenantId, actor.actorId, actor.actorType],
  )
  return res.rows.map((r: any) => shapeFile(r, actor))
}

interface AccessibleFile extends CabinetFile {
  storagePath: string
}

async function getAccessibleFile(
  client: pg.Client,
  actor: CabinetActor,
  fileId: string,
): Promise<AccessibleFile | null> {
  const res = await client.query(
    `SELECT f.id, f.session_id, f.pet_id, f.file_name, f.mime_type,
            f.size_bytes, f.scan_status, f.uploader_actor_type,
            f.uploader_auth_user_id, f.created_at, f.storage_path
       FROM clinical.telemed_cabinet_files f
       JOIN clinical.consultation_sessions s
         ON s.id = f.session_id AND s.tenant_id = f.tenant_id
      WHERE f.tenant_id = $1 AND f.id = $4::uuid AND ${PARTY_PREDICATE}
      LIMIT 1`,
    [actor.tenantId, actor.actorId, actor.actorType, fileId],
  )
  const r = res.rows[0]
  if (!r) return null
  return { ...shapeFile(r, actor), storagePath: r.storage_path }
}

// ---------------------------------------------------------------------------
// Storage (private bucket; REST, the platform's established pattern).
// ---------------------------------------------------------------------------

function storageHeaders(): Record<string, string> {
  const key = supabaseConfig.key ?? ""
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
  }
}

async function storageUpload(path: string, bytes: Buffer, contentType: string) {
  const res = await fetch(
    `${supabaseConfig.url}/storage/v1/object/${CABINET_BUCKET}/${path}`,
    {
      method: "POST",
      headers: {
        ...storageHeaders(),
        "Content-Type": contentType,
        "x-upsert": "false",
      },
      body: new Uint8Array(bytes),
    },
  )
  if (!res.ok) throw new Error(`storage_upload_failed_${res.status}`)
}

async function storageDelete(path: string) {
  try {
    await fetch(`${supabaseConfig.url}/storage/v1/object/${CABINET_BUCKET}`, {
      method: "DELETE",
      headers: { ...storageHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes: [path] }),
    })
  } catch {
    // best-effort cleanup; the row governs visibility
  }
}

async function storageSign(
  path: string,
  downloadName?: string,
): Promise<string | null> {
  const res = await fetch(
    `${supabaseConfig.url}/storage/v1/object/sign/${CABINET_BUCKET}`,
    {
      method: "POST",
      headers: { ...storageHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({
        expiresIn: CABINET_SIGNED_URL_SECONDS,
        paths: [path],
      }),
    },
  )
  if (!res.ok) return null
  const rows = (await res.json()) as any[]
  const signed = rows?.find((r) => r?.path === path)?.signedURL
  if (!signed) return null
  const url = `${supabaseConfig.url}/storage/v1${signed}`
  return downloadName
    ? `${url}&download=${encodeURIComponent(downloadName)}`
    : url
}

// ---------------------------------------------------------------------------
// Upload: allowlist + magic bytes (the B3 attachments discipline),
// scan_status born 'pending' ("Awaiting scan" on the face). The scanner
// seam itself is unwired platform-wide — rows are born pending honestly.
// ---------------------------------------------------------------------------

const ALLOWED_EXT = new Set([
  "pdf", "png", "jpg", "jpeg", "gif", "webp",
  "doc", "docx", "xls", "xlsx", "txt", "csv",
])

function magicOk(ext: string, b: Buffer): boolean {
  const head = (n: number) => b.subarray(0, n)
  const eq = (bytes: number[]) =>
    b.length >= bytes.length && bytes.every((v, i) => b[i] === v)
  switch (ext) {
    case "pdf":
      return eq([0x25, 0x50, 0x44, 0x46])
    case "png":
      return eq([0x89, 0x50, 0x4e, 0x47])
    case "jpg":
    case "jpeg":
      return eq([0xff, 0xd8, 0xff])
    case "gif":
      return head(4).toString("ascii") === "GIF8"
    case "webp":
      return (
        head(4).toString("ascii") === "RIFF" &&
        b.subarray(8, 12).toString("ascii") === "WEBP"
      )
    case "docx":
    case "xlsx":
      return eq([0x50, 0x4b, 0x03, 0x04])
    case "doc":
    case "xls":
      return eq([0xd0, 0xcf, 0x11, 0xe0])
    default:
      // txt / csv carry no magic bytes — extension + size govern.
      return true
  }
}

function sanitizeFileName(name: string): string {
  const base = String(name || "file")
    .split(/[\\/]/)
    .pop()!
    .replace(/[^\w.\- ]+/g, "_")
    .slice(0, 120)
  return base || "file"
}

export type UploadResult =
  | { ok: true; file: CabinetFile }
  | {
      ok: false
      error:
        | "consult_not_found"
        | "file_too_large"
        | "file_type_not_allowed"
        | "file_content_mismatch"
        | "storage_not_configured"
        | "storage_upload_failed"
    }

export async function uploadCabinetFile(
  client: pg.Client,
  actor: CabinetActor,
  input: {
    sessionId: string
    fileName: string
    mimeType: string | null
    bytes: Buffer
    req?: Request | null
  },
): Promise<UploadResult> {
  const session = await partySession(client, actor, input.sessionId)
  if (!session) return { ok: false, error: "consult_not_found" }
  if (input.bytes.length === 0 || input.bytes.length > CABINET_MAX_FILE_BYTES) {
    return { ok: false, error: "file_too_large" }
  }
  const fileName = sanitizeFileName(input.fileName)
  const ext = (fileName.split(".").pop() || "").toLowerCase()
  if (!ALLOWED_EXT.has(ext)) return { ok: false, error: "file_type_not_allowed" }
  if (!magicOk(ext, input.bytes)) {
    return { ok: false, error: "file_content_mismatch" }
  }
  if (!supabaseReady) return { ok: false, error: "storage_not_configured" }
  const fileId = randomUUID()
  const storagePath = `${actor.tenantId}/${session.id}/${fileId}-${fileName}`
  try {
    await storageUpload(
      storagePath,
      input.bytes,
      input.mimeType || "application/octet-stream",
    )
  } catch {
    return { ok: false, error: "storage_upload_failed" }
  }
  const res = await client.query(
    `INSERT INTO clinical.telemed_cabinet_files
       (id, tenant_id, session_id, pet_id, uploader_actor_type,
        uploader_actor_id, uploader_auth_user_id, file_name, mime_type,
        size_bytes, storage_path, scan_status)
     VALUES ($1::uuid, $2, $3::uuid, $4::uuid, $5, $6::uuid, $7::uuid, $8, $9,
             $10, $11, 'pending')
     RETURNING id, session_id, pet_id, file_name, mime_type, size_bytes,
               scan_status, uploader_actor_type, uploader_auth_user_id,
               created_at`,
    [
      fileId,
      actor.tenantId,
      session.id,
      session.petId,
      actor.actorType,
      actor.actorId,
      actor.authUserId,
      fileName,
      input.mimeType,
      input.bytes.length,
      storagePath,
    ],
  )
  const file = shapeFile(res.rows[0], actor)
  await cabinetAudit(client, {
    tenantId: actor.tenantId,
    actorId: actor.authUserId,
    actorType: actor.actorType,
    action: "cabinet.uploaded",
    sessionId: session.id,
    patientRef: session.petId,
    details: { fileId: file.id },
    req: input.req,
  })
  return { ok: true, file }
}

// ---------------------------------------------------------------------------
// View + download. A file READ never resolves without privilege + a live
// unlock (enforced by the routes). Download is Sunny's high-risk act (b):
// a fresh authenticator pass, in the same request, before any URL exists.
// ---------------------------------------------------------------------------

export type SignResult =
  | { ok: true; url: string; expiresIn: number }
  | {
      ok: false
      error:
        | "file_not_found"
        | "totp_enrollment_required"
        | "invalid_code"
        | "storage_not_configured"
        | "sign_failed"
    }

export async function signCabinetFile(
  client: pg.Client,
  actor: CabinetActor,
  input: {
    fileId: string
    mode: "view" | "download"
    code?: string | null
    req?: Request | null
  },
): Promise<SignResult> {
  const file = await getAccessibleFile(client, actor, input.fileId)
  if (!file) return { ok: false, error: "file_not_found" }
  if (input.mode === "download") {
    const verdict = await verifyActorTotp(
      client,
      actor,
      input.code || "",
      input.req,
      "download",
    )
    if (!verdict.ok) {
      return {
        ok: false,
        error:
          verdict.error === "totp_enrollment_required"
            ? "totp_enrollment_required"
            : "invalid_code",
      }
    }
  }
  if (!supabaseReady) return { ok: false, error: "storage_not_configured" }
  const url = await storageSign(
    file.storagePath,
    input.mode === "download" ? file.fileName : undefined,
  )
  if (!url) return { ok: false, error: "sign_failed" }
  await cabinetAudit(client, {
    tenantId: actor.tenantId,
    actorId: actor.authUserId,
    actorType: actor.actorType,
    action: input.mode === "download" ? "cabinet.downloaded" : "cabinet.viewed",
    sessionId: file.sessionId,
    patientRef: file.petId,
    details: { fileId: file.id, mode: input.mode },
    req: input.req,
  })
  return { ok: true, url, expiresIn: CABINET_SIGNED_URL_SECONDS }
}

// ---------------------------------------------------------------------------
// Admin: grants + credential reset (the lost-phone path). Admin acts are
// audited with actor_type 'admin'; the target's IDs ride in details.
// ---------------------------------------------------------------------------

/** Resolve an admin's grant target: the actor row must exist and the
 *  auth identity must resolve from it (vet: veterinarians.user_id;
 *  owner: crm_customers → shop customers."userId" by email). A target
 *  whose auth identity cannot be resolved refuses honestly — the
 *  person must have signed in before a cabinet grant can seat. */
export async function resolveGrantTarget(
  client: pg.Client,
  tenantId: string,
  input: { actorType: "vet" | "pet_owner"; actorId: string },
): Promise<{ authUserId: string; label: string } | null> {
  if (input.actorType === "vet") {
    const res = await client.query(
      `SELECT user_id, display_name FROM clinical.veterinarians
        WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
      [tenantId, input.actorId],
    )
    const r = res.rows[0]
    if (!r?.user_id) return null
    return { authUserId: r.user_id, label: r.display_name || "Veterinarian" }
  }
  const res = await client.query(
    `SELECT c.id, c.email, s."userId" AS auth_user_id
       FROM public.crm_customers c
       LEFT JOIN public.customers s
         ON s.tenant_id = c.tenant_id AND lower(s.email) = lower(c.email)
      WHERE c.tenant_id = $1 AND c.id = $2::uuid LIMIT 1`,
    [tenantId, input.actorId],
  )
  const r = res.rows[0]
  if (!r?.auth_user_id) return null
  return { authUserId: r.auth_user_id, label: r.email || "Pet owner" }
}

export async function grantCabinetAccess(
  client: pg.Client,
  input: {
    tenantId: string
    actorType: "vet" | "pet_owner"
    actorId: string
    accessLevel: CabinetAccessLevel
    adminAuthUserId: string | null
    adminEmail: string | null
    req?: Request | null
  },
): Promise<{ ok: boolean; error?: "target_not_resolvable" }> {
  const target = await resolveGrantTarget(client, input.tenantId, input)
  if (!target) return { ok: false, error: "target_not_resolvable" }
  await client.query(
    `INSERT INTO clinical.telemed_cabinet_grants
       (tenant_id, auth_user_id, actor_type, actor_id, access_level,
        granted_by, granted_by_email)
     VALUES ($1, $2::uuid, $3, $4::uuid, $5, $6::uuid, $7)
     ON CONFLICT (tenant_id, auth_user_id)
       DO UPDATE SET actor_type = EXCLUDED.actor_type,
                     actor_id = EXCLUDED.actor_id,
                     access_level = EXCLUDED.access_level,
                     granted_by = EXCLUDED.granted_by,
                     granted_by_email = EXCLUDED.granted_by_email,
                     granted_at = now()`,
    [
      input.tenantId,
      target.authUserId,
      input.actorType,
      input.actorId,
      input.accessLevel,
      input.adminAuthUserId,
      input.adminEmail,
    ],
  )
  await cabinetAudit(client, {
    tenantId: input.tenantId,
    actorId: input.adminAuthUserId,
    actorType: "admin",
    action: "cabinet.granted",
    details: {
      targetAuthUserId: target.authUserId,
      targetActorType: input.actorType,
      targetActorId: input.actorId,
      accessLevel: input.accessLevel,
    },
    req: input.req,
  })
  return { ok: true }
}

export async function revokeCabinetAccess(
  client: pg.Client,
  input: {
    tenantId: string
    authUserId: string
    adminAuthUserId: string | null
    req?: Request | null
  },
): Promise<boolean> {
  const res = await client.query(
    `DELETE FROM clinical.telemed_cabinet_grants
      WHERE tenant_id = $1 AND auth_user_id = $2::uuid
      RETURNING actor_type, actor_id`,
    [input.tenantId, input.authUserId],
  )
  if ((res.rowCount ?? 0) === 0) return false
  await cabinetAudit(client, {
    tenantId: input.tenantId,
    actorId: input.adminAuthUserId,
    actorType: "admin",
    action: "cabinet.grant_revoked",
    details: {
      targetAuthUserId: input.authUserId,
      targetActorType: res.rows[0].actor_type,
      targetActorId: res.rows[0].actor_id,
    },
    req: input.req,
  })
  return true
}

export async function listCabinetGrants(
  client: pg.Client,
  tenantId: string,
): Promise<any[]> {
  const res = await client.query(
    `SELECT auth_user_id, actor_type, actor_id, access_level,
            granted_by_email, granted_at
       FROM clinical.telemed_cabinet_grants
      WHERE tenant_id = $1
      ORDER BY granted_at DESC`,
    [tenantId],
  )
  return res.rows.map((r: any) => ({
    authUserId: r.auth_user_id,
    actorType: r.actor_type,
    actorId: r.actor_id,
    accessLevel: r.access_level,
    grantedByEmail: r.granted_by_email ?? null,
    grantedAt: r.granted_at ? new Date(r.granted_at).toISOString() : null,
  }))
}

/** Admin reset (lost phone / lost PIN): the credentials row dies, live
 *  unlocks are revoked, pending challenges die. Devices persist (they
 *  are unlock HISTORY); with no TOTP enrolled, downloads refuse until
 *  re-enrollment and any NEW device's first unlock demands it again. */
export async function adminResetCabinetCredentials(
  client: pg.Client,
  input: {
    tenantId: string
    authUserId: string
    adminAuthUserId: string | null
    req?: Request | null
  },
): Promise<boolean> {
  const res = await client.query(
    `DELETE FROM clinical.telemed_cabinet_credentials
      WHERE tenant_id = $1 AND auth_user_id = $2::uuid RETURNING id`,
    [input.tenantId, input.authUserId],
  )
  await client.query(
    `UPDATE clinical.telemed_cabinet_unlocks
        SET revoked_at = now()
      WHERE tenant_id = $1 AND auth_user_id = $2::uuid AND revoked_at IS NULL`,
    [input.tenantId, input.authUserId],
  )
  await client.query(
    `DELETE FROM clinical.telemed_cabinet_challenges
      WHERE tenant_id = $1 AND auth_user_id = $2::uuid`,
    [input.tenantId, input.authUserId],
  )
  await cabinetAudit(client, {
    tenantId: input.tenantId,
    actorId: input.adminAuthUserId,
    actorType: "admin",
    action: "cabinet.admin_reset",
    details: {
      targetAuthUserId: input.authUserId,
      credentialsRemoved: (res.rowCount ?? 0) > 0,
    },
    req: input.req,
  })
  return (res.rowCount ?? 0) > 0
}

export { storageDelete as deleteCabinetObject }
