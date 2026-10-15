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
// telemedicine/insurance.ts — Telemedicine §7: INSURANCE (tree §7 —
// 7.1 Claims ⚡ M11,M3 · 7.2 Insurance partners ⚡ M11).
//
// CENSUS NOTE (2026-10-14): §7 of the delivered telemedicine tree is
// INSURANCE. (The portal's marketplace faces live at §14 SELL & LIST and
// §15 PHARMACY STOREFRONT — §15 largely subsumed by the rulings
// addendum's single-partner model.) This lib is §7.1's build.
//
// This lib is the telemed_insurance_claims store's FIRST writer and
// reader. The store existed with zero code references anywhere. The
// original feature tree backs this section with tables named
// insurance_claims + insurance_partners under /vet/insurance; the live
// schema carries exactly ONE insurance store, read from
// information_schema + pg_constraint (2026-10-14), not inferred:
//
//   telemed_insurance_claims — tenant_id, session_id (FK →
//     consultation_sessions, ON DELETE SET NULL), pet_id, client_id
//     (logical links — the clinical family's identity pattern),
//     insurer_name, policy_number, claim_number, amount_claimed_cents
//     (>= 0), amount_approved_cents (>= 0), status, submitted_at,
//     decided_at, denial_reason, notes, created_at, updated_at.
//     RLS: tenant policies on all four verbs. 0 rows at census.
//     status CHECK: draft | submitted | under_review | approved |
//       partially_approved | denied | paid | cancelled — the CHECK
//       vocabulary IS the lifecycle (below, minus 'paid').
//
//   The actor — the store carries NO vet column: a claim's ownership
//     rides its session (the claim's consult must be the filing vet's
//     own, enforced through the session join in every read/write here).
//     The data graph's contract is "Vet writes → Admin sees: Insurance
//     claims → M11" — the vet files and tracks; admin reads the same
//     store. The claim is filed from the vet's own COMPLETED consult
//     (module 4/5's gate for session-derived clinical records);
//     pet_id / client_id are COPIED from the consult record, never
//     re-asserted by the caller. The claim's own facts come from the
//     caller: the pet owner's insurer + policy, the claimed amount,
//     and the insurer's claim number when it is assigned.
//
//   The flow — draft (assembled) → submitted (submitted_at stamped)
//     → under_review → the insurer's decision, recorded by the filing
//     vet as it arrives (the schema carries no decider actor — the same
//     reading as module 5's referral progression): approved
//     (amount_approved_cents = the caller's stated amount, or the
//     claimed amount for a full approval; decided_at stamped) /
//     partially_approved (approved amount required; decided_at) /
//     denied (denial_reason required; decided_at). Cancelled from
//     draft / submitted (still in the vet's hands). Decisions may be
//     recorded from submitted or under_review — an insurer can decide
//     without an observable review state, and forcing a synthetic
//     review step would fabricate one.
//
//   'paid' is NOT built — the one status this module leaves alone.
//     The payment it names is the insurer's payment to the pet owner:
//     neither party who could attest it (the owner who received it,
//     the insurer who sent it) holds a face in this module, and
//     payment reconciliation is §8.3 Insurance coordination's
//     billing-side concern under the M3 tag this leaf also carries —
//     the money model there is Sunny's open ruling. The value stays in
//     the store for when that lands. Amounts recorded here are FACTS
//     (what was claimed; what the insurer approved) — no platform money
//     moves, no fee is set, no payout is computed.
//
//   §7.2 Insurance partners — NOT built: the original tree names an
//     insurance_partners store; NO such table exists in the live schema
//     (the claims store above is the only insurance store). A partners
//     face with no partner store would be fiction; the store's design
//     is a schema decision, not this module's.
//
//   Audit — EVERY mutation writes telemed_audit_log through
//     writeTelemedAudit (HIPAA standard: actor ID-tagged), keyed on the
//     claim's consultation session with the claim id in details:
//     insurance_claim.filed / .submitted / .under_review / .approved /
//     .partially_approved / .denied / .cancelled. Refusals are not
//     mutations and write no row (audit.ts's line).
// ============================================================================

export interface InsuranceClaim {
  id: string
  sessionId: string | null
  petId: string | null
  clientId: string | null
  insurerName: string | null
  policyNumber: string | null
  claimNumber: string | null
  amountClaimedCents: number | null
  amountApprovedCents: number | null
  status: string
  submittedAt: string | null
  decidedAt: string | null
  denialReason: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

const INSURANCE_CLAIM_SELECT = `
  SELECT c.id, c.session_id, c.pet_id::text AS pet_id,
         c.client_id::text AS client_id, c.insurer_name, c.policy_number,
         c.claim_number, c.amount_claimed_cents, c.amount_approved_cents,
         c.status, c.submitted_at, c.decided_at, c.denial_reason, c.notes,
         c.created_at, c.updated_at
    FROM clinical.telemed_insurance_claims c`

function shapeInsuranceClaim(r: any): InsuranceClaim {
  return {
    id: r.id,
    sessionId: r.session_id ?? null,
    petId: r.pet_id ?? null,
    clientId: r.client_id ?? null,
    insurerName: r.insurer_name ?? null,
    policyNumber: r.policy_number ?? null,
    claimNumber: r.claim_number ?? null,
    amountClaimedCents:
      r.amount_claimed_cents != null ? Number(r.amount_claimed_cents) : null,
    amountApprovedCents:
      r.amount_approved_cents != null ? Number(r.amount_approved_cents) : null,
    status: r.status,
    submittedAt: r.submitted_at ?? null,
    decidedAt: r.decided_at ?? null,
    denialReason: r.denial_reason ?? null,
    notes: r.notes ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

async function auditClaim(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  action: string,
  claim: InsuranceClaim,
  reason: string,
): Promise<void> {
  await writeTelemedAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: actorAuthUserId,
    actorType: "vet",
    action,
    consultationSessionId: claim.sessionId,
    patientRef: claim.petId,
    reason,
    details: {
      claimId: claim.id,
      status: claim.status,
      insurer: claim.insurerName,
      claimNumber: claim.claimNumber,
      amountClaimedCents: claim.amountClaimedCents,
      amountApprovedCents: claim.amountApprovedCents,
    },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
}

export interface CreateInsuranceClaimInput {
  sessionId: string
  insurerName: string
  policyNumber?: string | null
  claimNumber?: string | null
  amountClaimedCents?: number | null
  notes?: string | null
}

export type CreateInsuranceClaimResult =
  | { ok: true; claim: InsuranceClaim }
  | {
      ok: false
      error: "consult_not_found" | "consult_not_completed"
      status?: string
    }

/**
 * File a claim for one of the vet's own COMPLETED consults (§7.1's
 * writer). Identity facts (pet, client) are copied from the consult
 * record; the claim's own facts (insurer, policy, claimed amount) are
 * the caller's. Born 'draft' — submission is its own act.
 */
export async function createInsuranceClaim(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  input: CreateInsuranceClaimInput,
): Promise<CreateInsuranceClaimResult> {
  const sRes = await client.query(
    `SELECT id, pet_id::text AS pet_id, client_id::text AS client_id, status
       FROM clinical.consultation_sessions
      WHERE tenant_id = $1 AND id = $2::uuid AND vet_id = $3::uuid LIMIT 1`,
    [MASTER_TENANT(), input.sessionId, vet.id],
  )
  const session = sRes.rows[0]
  if (!session) return { ok: false, error: "consult_not_found" }
  if (session.status !== "completed") {
    return { ok: false, error: "consult_not_completed", status: session.status }
  }
  const ins = await client.query(
    `INSERT INTO clinical.telemed_insurance_claims
       (tenant_id, session_id, pet_id, client_id, insurer_name,
        policy_number, claim_number, amount_claimed_cents, notes, status)
     VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8, $9, 'draft')
     RETURNING id`,
    [
      MASTER_TENANT(),
      input.sessionId,
      session.pet_id ?? null,
      session.client_id ?? null,
      input.insurerName,
      input.policyNumber ?? null,
      input.claimNumber ?? null,
      input.amountClaimedCents ?? null,
      input.notes ?? null,
    ],
  )
  const claimId = ins.rows[0]?.id
  if (!claimId) return { ok: false, error: "consult_not_found" }
  const claim = await getVetInsuranceClaim(client, vet, claimId)
  if (!claim) return { ok: false, error: "consult_not_found" }
  await auditClaim(
    client,
    vet,
    actorAuthUserId,
    req,
    "insurance_claim.filed",
    claim,
    `insurance claim against ${claim.insurerName} filed by ${vet.displayName} from completed consult ${input.sessionId}`,
  )
  return { ok: true, claim }
}

/**
 * One of the vet's own claims. Ownership rides the claim's session:
 * the consult must be the vet's own (the store carries no vet column).
 */
export async function getVetInsuranceClaim(
  client: pg.Client,
  vet: TelemedVetActor,
  claimId: string,
): Promise<InsuranceClaim | null> {
  const res = await client.query(
    `${INSURANCE_CLAIM_SELECT}
       JOIN clinical.consultation_sessions s ON s.id = c.session_id
      WHERE c.tenant_id = $1 AND c.id = $2::uuid AND s.vet_id = $3::uuid
      LIMIT 1`,
    [MASTER_TENANT(), claimId, vet.id],
  )
  return res.rows[0] ? shapeInsuranceClaim(res.rows[0]) : null
}

/** The vet's filed claims, newest first (optionally one consult's). */
export async function listVetInsuranceClaims(
  client: pg.Client,
  vet: TelemedVetActor,
  sessionId?: string | null,
): Promise<InsuranceClaim[]> {
  const params: unknown[] = [MASTER_TENANT(), vet.id]
  let sql = `${INSURANCE_CLAIM_SELECT}
       JOIN clinical.consultation_sessions s ON s.id = c.session_id
      WHERE c.tenant_id = $1 AND s.vet_id = $2::uuid`
  if (sessionId) {
    params.push(sessionId)
    sql += ` AND c.session_id = $3::uuid`
  }
  sql += ` ORDER BY c.created_at DESC LIMIT 100`
  const res = await client.query(sql, params)
  return res.rows.map(shapeInsuranceClaim)
}

export type ClaimTransitionResult =
  | { ok: true; claim: InsuranceClaim }
  | { ok: false; error: "not_found" | "bad_state"; status?: string }

/** Submit a draft claim to the insurer (draft → submitted, submitted_at stamped). */
export async function submitInsuranceClaim(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  claimId: string,
  claimNumber?: string | null,
): Promise<ClaimTransitionResult> {
  const current = await getVetInsuranceClaim(client, vet, claimId)
  if (!current) return { ok: false, error: "not_found" }
  if (current.status !== "draft") {
    return { ok: false, error: "bad_state", status: current.status }
  }
  await client.query(
    `UPDATE clinical.telemed_insurance_claims
        SET status = 'submitted', submitted_at = now(),
            claim_number = COALESCE($4, claim_number), updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid
        AND session_id IN (SELECT id FROM clinical.consultation_sessions
                            WHERE tenant_id = $1 AND vet_id = $3::uuid)`,
    [MASTER_TENANT(), claimId, vet.id, claimNumber ?? null],
  )
  const claim = await getVetInsuranceClaim(client, vet, claimId)
  if (!claim) return { ok: false, error: "not_found" }
  await auditClaim(
    client,
    vet,
    actorAuthUserId,
    req,
    "insurance_claim.submitted",
    claim,
    `insurance claim submitted to ${claim.insurerName} by ${vet.displayName}`,
  )
  return { ok: true, claim }
}

export type AdvanceInsuranceClaimAction =
  | "review"
  | "approve"
  | "partial_approve"
  | "deny"

export interface AdvanceInsuranceClaimInput {
  amountApprovedCents?: number | null
  denialReason?: string | null
  notes?: string | null
}

export type AdvanceInsuranceClaimResult =
  | { ok: true; claim: InsuranceClaim }
  | {
      ok: false
      error: "not_found" | "bad_state" | "amount_required" | "reason_required"
      status?: string
    }

/**
 * Record the insurer's progression and decision, as the filing vet
 * learns of them (the schema's only actor — the insurer holds no
 * platform account): submitted → under_review; from submitted or
 * under_review → approved / partially_approved (decided_at stamped;
 * a full approval without a stated amount records the claimed amount)
 * or denied (denial_reason required, decided_at stamped). The CHECK's
 * 'paid' state is deliberately unreachable here — see the header.
 */
export async function advanceInsuranceClaim(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  claimId: string,
  action: AdvanceInsuranceClaimAction,
  input: AdvanceInsuranceClaimInput,
): Promise<AdvanceInsuranceClaimResult> {
  const current = await getVetInsuranceClaim(client, vet, claimId)
  if (!current) return { ok: false, error: "not_found" }
  const notes = input.notes?.trim() ? input.notes.trim() : null
  const ownPredicate = `session_id IN (SELECT id FROM clinical.consultation_sessions
                            WHERE tenant_id = $1 AND vet_id = $3::uuid)`
  if (action === "review") {
    if (current.status !== "submitted") {
      return { ok: false, error: "bad_state", status: current.status }
    }
    await client.query(
      `UPDATE clinical.telemed_insurance_claims
          SET status = 'under_review', notes = COALESCE($4, notes),
              updated_at = now()
        WHERE tenant_id = $1 AND id = $2::uuid AND ${ownPredicate}`,
      [MASTER_TENANT(), claimId, vet.id, notes],
    )
  } else if (action === "approve" || action === "partial_approve") {
    if (current.status !== "submitted" && current.status !== "under_review") {
      return { ok: false, error: "bad_state", status: current.status }
    }
    const amount =
      input.amountApprovedCents != null
        ? input.amountApprovedCents
        : action === "approve"
          ? current.amountClaimedCents
          : null
    if (amount == null) return { ok: false, error: "amount_required" }
    const nextStatus = action === "approve" ? "approved" : "partially_approved"
    await client.query(
      `UPDATE clinical.telemed_insurance_claims
          SET status = $4, amount_approved_cents = $5, decided_at = now(),
              notes = COALESCE($6, notes), updated_at = now()
        WHERE tenant_id = $1 AND id = $2::uuid AND ${ownPredicate}`,
      [MASTER_TENANT(), claimId, vet.id, nextStatus, amount, notes],
    )
  } else {
    if (current.status !== "submitted" && current.status !== "under_review") {
      return { ok: false, error: "bad_state", status: current.status }
    }
    const denialReason = input.denialReason?.trim()
      ? input.denialReason.trim()
      : null
    if (!denialReason) return { ok: false, error: "reason_required" }
    await client.query(
      `UPDATE clinical.telemed_insurance_claims
          SET status = 'denied', denial_reason = $4, decided_at = now(),
              notes = COALESCE($5, notes), updated_at = now()
        WHERE tenant_id = $1 AND id = $2::uuid AND ${ownPredicate}`,
      [MASTER_TENANT(), claimId, vet.id, denialReason, notes],
    )
  }
  const claim = await getVetInsuranceClaim(client, vet, claimId)
  if (!claim) return { ok: false, error: "not_found" }
  const auditAction =
    action === "review"
      ? "insurance_claim.under_review"
      : action === "approve"
        ? "insurance_claim.approved"
        : action === "partial_approve"
          ? "insurance_claim.partially_approved"
          : "insurance_claim.denied"
  await auditClaim(
    client,
    vet,
    actorAuthUserId,
    req,
    auditAction,
    claim,
    `insurance claim ${auditAction.slice("insurance_claim.".length).replace("_", " ")} by ${claim.insurerName} — recorded by ${vet.displayName}`,
  )
  return { ok: true, claim }
}

/** Cancel a claim still in the vet's hands (draft / submitted → cancelled). */
export async function cancelInsuranceClaim(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  claimId: string,
): Promise<ClaimTransitionResult> {
  const current = await getVetInsuranceClaim(client, vet, claimId)
  if (!current) return { ok: false, error: "not_found" }
  if (current.status !== "draft" && current.status !== "submitted") {
    return { ok: false, error: "bad_state", status: current.status }
  }
  await client.query(
    `UPDATE clinical.telemed_insurance_claims
        SET status = 'cancelled', updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid
        AND session_id IN (SELECT id FROM clinical.consultation_sessions
                            WHERE tenant_id = $1 AND vet_id = $3::uuid)`,
    [MASTER_TENANT(), claimId, vet.id],
  )
  const claim = await getVetInsuranceClaim(client, vet, claimId)
  if (!claim) return { ok: false, error: "not_found" }
  await auditClaim(
    client,
    vet,
    actorAuthUserId,
    req,
    "insurance_claim.cancelled",
    claim,
    `insurance claim against ${claim.insurerName} cancelled by ${vet.displayName}`,
  )
  return { ok: true, claim }
}
