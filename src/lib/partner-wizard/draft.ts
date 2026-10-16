// ============================================================================
// Partner wizard — pre-account draft applications (server-side).
//
// Vet and groomer applicants start the 10-step wizard BEFORE they have
// an account, so the application row itself is the draft: created empty
// with status 'draft', resumed through an unguessable resume_token
// (the link IS the credential — possession of id + token is the only
// way in, and every helper checks both on every call), filled step by
// step into wizard_steps, and finalized into the review queue.
//
//   createDraft(kind)                            → { id, token }
//   loadDraft(kind, id, token)                   → PartnerDraft | null
//   saveStep(kind, id, token, stepKey, payload)  → PartnerDraft
//   finalizeDraft(kind, id, token)               → PartnerDraft
//
//   kind: "vet"     → clinical.vet_partner_applications
//         "groomer" → public.grooming_partner_applications
//   ("grooming" is accepted as an alias of "groomer". Sellers onboard
//   behind an account, so there is deliberately no seller draft path.)
//
// saveStep merges payload into wizard_steps under stepKey and advances
// current_step: when the caller passes the 1-based number of the step
// just saved, current_step becomes that step + 1 (clamped to the
// wizard's 10, and never backwards); without a step number it advances
// by one only the first time that stepKey is saved, so re-saving a step
// never skips ahead.
//
// finalizeDraft sets status to the audience's review status ('new' —
// the status every admin review queue reads) and burns the resume
// token, so a submitted application can no longer be edited through
// the draft link.
//
// Fail-soft: until migration 20261123 is applied (wizard_steps /
// current_step / resume_token columns + the draft-row defaults), every
// helper throws PartnerWizardUnavailableError — routes translate it to
// an honest 503. A wrong id/token pair reads as "not found"
// (PartnerWizardError 404 / loadDraft null), never as a partial record.
// ============================================================================

import { randomUUID } from "node:crypto"
import { pgQueryStrict } from "@/lib/pg"
import { tenantId } from "@/lib/partner-applications"
import {
  PartnerWizardError,
  PartnerWizardUnavailableError,
  isUuid,
  normalizePartnerApplicationKind,
  throwPartnerWizardError,
  type PartnerApplicationKind,
} from "./shared"

export {
  PartnerWizardError,
  PartnerWizardUnavailableError,
  type PartnerApplicationKind,
} from "./shared"

/** The audiences with a pre-account draft path. */
export type PartnerDraftKind = Extract<PartnerApplicationKind, "vet" | "groomer">

const WIZARD_STEP_COUNT = 10

const DRAFT_TABLES: Record<PartnerDraftKind, string> = {
  vet: "clinical.vet_partner_applications",
  groomer: "public.grooming_partner_applications",
}

export interface PartnerDraft {
  id: string
  kind: PartnerDraftKind
  tenantId: string | null
  status: string
  currentStep: number
  wizardSteps: Record<string, unknown>
  createdAt: string
}

function draftKind(kind: string): PartnerDraftKind {
  const normalized = normalizePartnerApplicationKind(kind)
  if (normalized === "vet" || normalized === "groomer") return normalized
  throw new PartnerWizardError(
    400,
    `Draft applications exist for vet and groomer onboarding only — "${kind}" onboards behind an account.`,
  )
}

function mapDraft(kind: PartnerDraftKind, r: any): PartnerDraft {
  return {
    id: r.id,
    kind,
    tenantId: r.tenant_id ?? null,
    status: r.status,
    currentStep: Number(r.current_step ?? 1) || 1,
    wizardSteps:
      r.wizard_steps && typeof r.wizard_steps === "object" && !Array.isArray(r.wizard_steps)
        ? (r.wizard_steps as Record<string, unknown>)
        : {},
    createdAt: r.created_at,
  }
}

const DRAFT_COLS = `
  id::text AS id, tenant_id::text AS tenant_id, status, current_step,
  wizard_steps, created_at::text AS created_at`

async function queryDraft(kind: PartnerDraftKind, id: string, token: string): Promise<PartnerDraft | null> {
  const rows = await pgQueryStrict<any>(
    `SELECT ${DRAFT_COLS}
       FROM ${DRAFT_TABLES[kind]}
      WHERE id = $1::uuid AND resume_token = $2
      LIMIT 1`,
    [id, token],
  )
  return rows[0] ? mapDraft(kind, rows[0]) : null
}

function guardIds(id: string, token: string): void {
  if (!isUuid(String(id || ""))) throw new PartnerWizardError(400, "A valid application id is required.")
  if (!String(token || "").trim()) throw new PartnerWizardError(400, "A resume token is required.")
}

/**
 * Start a draft application: one row, status 'draft', a fresh resume
 * token, wizard state empty at step 1. Returns exactly { id, token } —
 * the pair the wizard link is built from.
 */
export async function createDraft(
  kind: string,
  options?: { tenantId?: string },
): Promise<{ id: string; token: string }> {
  const k = draftKind(kind)
  const token = randomUUID()
  try {
    const rows = await pgQueryStrict<{ id: string }>(
      `INSERT INTO ${DRAFT_TABLES[k]} (tenant_id, status, resume_token)
       VALUES ($1::uuid, 'draft', $2)
       RETURNING id::text AS id`,
      [options?.tenantId || tenantId(), token],
    )
    const id = rows[0]?.id
    if (!id) throw new PartnerWizardError(500, "The draft application could not be created.")
    return { id, token }
  } catch (e) {
    // 23502 (NOT NULL violation) here means the draft-row defaults from
    // migration 20261123 §b2 have not landed — same honest 503 family
    // as a missing column.
    if ((e as { code?: string } | null)?.code === "23502") {
      throw new PartnerWizardUnavailableError()
    }
    throwPartnerWizardError(e)
  }
}

/** Load one draft by id + resume token. Null when the pair matches no draft — wrong token and unknown id are indistinguishable by design. */
export async function loadDraft(kind: string, id: string, token: string): Promise<PartnerDraft | null> {
  const k = draftKind(kind)
  guardIds(id, token)
  try {
    return await queryDraft(k, id, token)
  } catch (e) {
    throwPartnerWizardError(e)
  }
}

/**
 * Merge one step's payload into wizard_steps and advance current_step
 * (see the header for the advance rule). Only a row still in 'draft'
 * can be saved — a finalized application refuses with 409.
 */
export async function saveStep(
  kind: string,
  id: string,
  token: string,
  stepKey: string,
  payload: Record<string, unknown>,
  options?: { stepNumber?: number },
): Promise<PartnerDraft> {
  const k = draftKind(kind)
  guardIds(id, token)
  const key = String(stepKey || "").trim().slice(0, 80)
  if (!key) throw new PartnerWizardError(400, "A step key is required.")
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new PartnerWizardError(400, "Step payload must be an object.")
  }
  try {
    const current = await queryDraft(k, id, token)
    if (!current) throw new PartnerWizardError(404, "Draft application not found.")
    if (current.status !== "draft") {
      throw new PartnerWizardError(409, "This application has already been submitted and can no longer be edited.")
    }
    const firstSaveOfStep = !(key in current.wizardSteps)
    const merged = { ...current.wizardSteps, [key]: payload }
    let nextStep = current.currentStep
    if (typeof options?.stepNumber === "number" && Number.isFinite(options.stepNumber)) {
      nextStep = Math.max(nextStep, Math.min(Math.max(Math.floor(options.stepNumber) + 1, 1), WIZARD_STEP_COUNT))
    } else if (firstSaveOfStep) {
      nextStep = Math.min(nextStep + 1, WIZARD_STEP_COUNT)
    }
    const rows = await pgQueryStrict<any>(
      `UPDATE ${DRAFT_TABLES[k]}
          SET wizard_steps = $3::jsonb, current_step = $4
        WHERE id = $1::uuid AND resume_token = $2 AND status = 'draft'
        RETURNING ${DRAFT_COLS}`,
      [id, token, JSON.stringify(merged), nextStep],
    )
    if (!rows[0]) {
      throw new PartnerWizardError(409, "This application changed while saving — reload the draft and retry.")
    }
    return mapDraft(k, rows[0])
  } catch (e) {
    throwPartnerWizardError(e)
  }
}

/**
 * Submit a draft: status 'draft' → 'new' (the review queues' status)
 * and the resume token is burned, closing the draft link. Returns the
 * finalized application.
 */
export async function finalizeDraft(kind: string, id: string, token: string): Promise<PartnerDraft> {
  const k = draftKind(kind)
  guardIds(id, token)
  try {
    const current = await queryDraft(k, id, token)
    if (!current) throw new PartnerWizardError(404, "Draft application not found.")
    if (current.status !== "draft") {
      throw new PartnerWizardError(409, "This application has already been submitted.")
    }
    const rows = await pgQueryStrict<any>(
      `UPDATE ${DRAFT_TABLES[k]}
          SET status = 'new', resume_token = NULL
        WHERE id = $1::uuid AND resume_token = $2 AND status = 'draft'
        RETURNING ${DRAFT_COLS}`,
      [id, token],
    )
    if (!rows[0]) {
      throw new PartnerWizardError(409, "This application changed while submitting — reload and retry.")
    }
    return mapDraft(k, rows[0])
  } catch (e) {
    throwPartnerWizardError(e)
  }
}
