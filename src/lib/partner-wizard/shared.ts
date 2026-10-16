// ============================================================================
// Partner wizard — shared vocabulary for the document pipeline
// (documents.ts) and the draft store (draft.ts). Audience crews should
// import the kind type and the error types from here or from either
// sibling module (both re-export them).
//
// Kinds: the three partner audiences. "grooming" is accepted as an
// alias of "groomer" (the intake routes/tables use both spellings) and
// normalized before it is stored or queried.
// ============================================================================

export type PartnerApplicationKind = "seller" | "vet" | "groomer"

export const PARTNER_APPLICATION_KINDS: readonly PartnerApplicationKind[] = [
  "seller",
  "vet",
  "groomer",
] as const

export function normalizePartnerApplicationKind(
  kind: string,
): PartnerApplicationKind | null {
  const k = String(kind || "").trim().toLowerCase()
  if (k === "seller") return "seller"
  if (k === "vet" || k === "veterinarian") return "vet"
  if (k === "groomer" || k === "grooming") return "groomer"
  return null
}

/** Schema-qualified application table per kind (matches the live layout:
 *  vet applications live in the clinical schema since the 20261075 move). */
export const PARTNER_APPLICATION_TABLES: Record<PartnerApplicationKind, string> = {
  seller: "public.seller_partner_applications",
  groomer: "public.grooming_partner_applications",
  vet: "clinical.vet_partner_applications",
}

/**
 * The wizard schema (migration 20261123) is not applied yet, or the
 * database is otherwise not configured for partner-wizard writes.
 * Routes translate this to an honest 503 — never a mocked success.
 */
export class PartnerWizardUnavailableError extends Error {
  readonly code = "partner_wizard_unavailable"
  readonly status = 503
  constructor(
    message = "Partner onboarding is not configured yet (migration 20261123 has not been applied). Please contact us directly.",
  ) {
    super(message)
    this.name = "PartnerWizardUnavailableError"
  }
}

/** A partner-wizard failure with an HTTP status the routes pass through. */
export class PartnerWizardError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = "PartnerWizardError"
    this.status = status
  }
}

/**
 * True when an error means the wizard schema is missing: undefined
 * table (42P01), undefined column (42703 — the wizard_steps /
 * current_step / resume_token columns before 20261123 lands), or the
 * pg pool has no connection string configured at all.
 */
export function isPartnerWizardSchemaMissing(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code
  if (code === "42P01" || code === "42703") return true
  const msg = e instanceof Error ? e.message : String(e ?? "")
  return (
    /relation .* does not exist/i.test(msg) ||
    /column .* does not exist/i.test(msg) ||
    /no connection string configured/i.test(msg)
  )
}

/** Rethrow `e` as PartnerWizardUnavailableError when it is a missing-schema failure; otherwise rethrow `e` unchanged. */
export function throwPartnerWizardError(e: unknown): never {
  if (e instanceof PartnerWizardUnavailableError || e instanceof PartnerWizardError) throw e
  if (isPartnerWizardSchemaMissing(e)) throw new PartnerWizardUnavailableError()
  throw e instanceof Error ? e : new Error(String(e))
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(v: string): boolean {
  return UUID_RE.test(v)
}
