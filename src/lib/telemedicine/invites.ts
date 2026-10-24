import { randomBytes } from "crypto"
import type pg from "pg"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import {
  resolvePharmacyActor,
  resolveTelemedVet,
} from "@/lib/telemedicine/prescriptions"

// ============================================================================
// §22.1 — Invite-your-pharmacy / invite-your-vet (referral codes).
//
// The growth.ts census recorded this leaf as designed-but-unbuilt: "A
// referral code needs a designed record (code, inviter, invitee,
// state)". This module is that record, built whole:
// clinical.telemed_partner_invites (migration record 20261174, applied
// live) carries the code, the inviter (a resolved vet or pharmacy
// partner actor — never a bare session), the invitee kind/name/email,
// and the lifecycle state (sent → accepted | revoked).
//
// Either partner kind may invite the other (a vet invites its pharmacy;
// a pharmacy invites its vets). Acceptance is by code, by any signed-in
// account, exactly once: the accept stamps accepted_by + accepted_at
// and refuses a second accept or a revoked code. Codes are 12 chars
// from an unambiguous alphabet, generated server-side.
// ============================================================================

export interface PartnerInviter {
  kind: "vet" | "pharmacy"
  recordId: string
  userId: string
}

export async function resolveInviter(
  client: pg.Client,
  authUserId?: string | null,
): Promise<PartnerInviter | null> {
  if (!authUserId) return null
  const vet = await resolveTelemedVet(client, authUserId)
  if (vet) return { kind: "vet", recordId: vet.id, userId: authUserId }
  const pharmacy = await resolvePharmacyActor(client, authUserId)
  if (pharmacy)
    return { kind: "pharmacy", recordId: pharmacy.id, userId: authUserId }
  return null
}

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"

export function generateInviteCode(): string {
  const bytes = randomBytes(12)
  let code = ""
  for (let i = 0; i < 12; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]
  return code
}

export interface PartnerInvite {
  id: string
  inviterKind: string
  inviteeKind: string
  inviteeName: string | null
  inviteeEmail: string | null
  code: string
  status: string
  createdAt: string
  acceptedAt: string | null
}

function shapeInvite(r: any): PartnerInvite {
  return {
    id: r.id,
    inviterKind: r.inviter_kind,
    inviteeKind: r.invitee_kind,
    inviteeName: r.invitee_name ?? null,
    inviteeEmail: r.invitee_email ?? null,
    code: r.code,
    status: r.status,
    createdAt: new Date(r.created_at).toISOString(),
    acceptedAt: r.accepted_at ? new Date(r.accepted_at).toISOString() : null,
  }
}

const INVITE_COLS = `id, inviter_kind, invitee_kind, invitee_name,
  invitee_email, code, status, created_at, accepted_at`

export async function listMyInvites(
  client: pg.Client,
  inviter: PartnerInviter,
): Promise<PartnerInvite[]> {
  const res = await client.query(
    `SELECT ${INVITE_COLS} FROM clinical.telemed_partner_invites
      WHERE tenant_id = $1 AND inviter_user_id = $2::uuid
      ORDER BY created_at DESC LIMIT 100`,
    [MASTER_TENANT(), inviter.userId],
  )
  return res.rows.map(shapeInvite)
}

export type CreateInviteResult =
  | { ok: true; invite: PartnerInvite }
  | { ok: false; error: string }

export async function createInvite(
  client: pg.Client,
  inviter: PartnerInviter,
  input: {
    inviteeKind: "vet" | "pharmacy"
    inviteeName?: string | null
    inviteeEmail?: string | null
  },
): Promise<CreateInviteResult> {
  const email = (input.inviteeEmail || "").trim()
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "That email doesn't look right." }
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = generateInviteCode()
    try {
      const res = await client.query(
        `INSERT INTO clinical.telemed_partner_invites
           (tenant_id, inviter_user_id, inviter_kind, inviter_record_id,
            invitee_kind, invitee_name, invitee_email, code)
         VALUES ($1, $2::uuid, $3, $4::uuid, $5, $6, $7, $8)
         RETURNING ${INVITE_COLS}`,
        [
          MASTER_TENANT(),
          inviter.userId,
          inviter.kind,
          inviter.recordId,
          input.inviteeKind,
          (input.inviteeName || "").trim() || null,
          email || null,
          code,
        ],
      )
      return { ok: true, invite: shapeInvite(res.rows[0]) }
    } catch (e: any) {
      if (e?.code === "23505" && attempt < 2) continue // code collision: re-roll
      throw e
    }
  }
  return { ok: false, error: "Could not create an invite code. Try again." }
}

export type AcceptInviteResult =
  | { ok: true; invite: PartnerInvite }
  | { ok: false; error: string }

export async function acceptInvite(
  client: pg.Client,
  code: string,
  authUserId: string,
): Promise<AcceptInviteResult> {
  const normalized = (code || "").trim().toUpperCase()
  if (!/^[A-Z0-9]{12}$/.test(normalized)) {
    return { ok: false, error: "That invite code isn't recognized." }
  }
  const res = await client.query(
    `UPDATE clinical.telemed_partner_invites
        SET status = 'accepted', accepted_at = now(),
            accepted_by_user_id = $2::uuid, updated_at = now()
      WHERE tenant_id = $1 AND code = $3 AND status = 'sent'
      RETURNING ${INVITE_COLS}`,
    [MASTER_TENANT(), authUserId, normalized],
  )
  if (res.rows[0]) return { ok: true, invite: shapeInvite(res.rows[0]) }
  const existing = await client.query(
    `SELECT status FROM clinical.telemed_partner_invites
      WHERE tenant_id = $1 AND code = $2 LIMIT 1`,
    [MASTER_TENANT(), normalized],
  )
  if (!existing.rows[0]) {
    return { ok: false, error: "That invite code isn't recognized." }
  }
  return {
    ok: false,
    error:
      existing.rows[0].status === "accepted"
        ? "That invite has already been accepted."
        : "That invite is no longer active.",
  }
}

export async function revokeInvite(
  client: pg.Client,
  inviter: PartnerInviter,
  inviteId: string,
): Promise<boolean> {
  const res = await client.query(
    `UPDATE clinical.telemed_partner_invites
        SET status = 'revoked', updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid AND inviter_user_id = $3::uuid
        AND status = 'sent'`,
    [MASTER_TENANT(), inviteId, inviter.userId],
  )
  return (res.rowCount ?? 0) > 0
}
