// ============================================================================
// Applicant API — engine adapter + applicant auth (E2 scope).
//
// Everything workflow-shaped goes through E1's engine lib
// (@/lib/onboarding): createOnboardingCase / classifyCase / transitionCase /
// setGateStatus / applyGateFailure / getCaseWithGates / listCases and the
// config exports GATE_DEFS / TYPE_GATES / POLICY / QUESTIONS_BY_TYPE /
// validateAnswer. This file only normalizes the lib's return shapes for the
// routes, owns the applicant credential (token + OTP hashes, migration
// 20261137 columns on onboarding_cases), and holds the intake-attach helper
// the partner-applications routes call. If an engine function is absent the
// adapter throws EngineUnavailable — routes answer an honest 503, never a
// mocked success, and never a forked reimplementation.
// ============================================================================
import "server-only"
import { createHash, randomBytes, randomInt, timingSafeEqual } from "crypto"
import { cookies } from "next/headers"
import { pgQuery, pgQueryStrict } from "@/lib/pg"
import { tenantId } from "@/lib/partner-applications"
import { SESSION_COOKIE_NAME, verifySessionToken, getSupabaseAdmin, findAuthUserByEmail } from "@/lib/pawz-auth"
import { sendEmail } from "@/lib/email"
import { toResendVariables } from "@/lib/email/resend-templates"
import { SITE_URL } from "@/lib/site-url"
import * as Engine from "@/lib/onboarding"

export class EngineUnavailable extends Error {
  readonly status = 503
  constructor(what: string) {
    super(`Onboarding engine is not available yet (${what}).`)
    this.name = "EngineUnavailable"
  }
}

const E = Engine as unknown as Record<string, any>

function fn(name: string): (...args: any[]) => any {
  const f = E[name]
  if (typeof f !== "function") throw new EngineUnavailable(`missing lib function ${name}`)
  return f as (...args: any[]) => any
}
export const engineHas = (name: string) => typeof E[name] === "function"

/** Optional engine seams — call when present, no-op when absent. Never throws. */
export async function callEngineOptional(name: string, ...args: any[]): Promise<any> {
  if (typeof E[name] !== "function") return undefined
  try {
    return await E[name](...args)
  } catch {
    return undefined
  }
}

/**
 * E4's vet eligibility (src/lib/onboarding/vet.ts — NOT re-exported from
 * the lib index): reads the V1 answer from gate data, ensures exactly one
 * capabilities row per licensed state, and routes each state full vs
 * referral-only from state_rules. Authoritative for the vet branch.
 * Returns undefined when the module/function is unavailable.
 */
export async function runVetEligibility(caseId: string): Promise<any> {
  try {
    const vet = (await import("@/lib/onboarding/vet")) as any
    if (typeof vet.evaluateVetEligibility !== "function") return undefined
    return await vet.evaluateVetEligibility(caseId)
  } catch {
    return undefined
  }
}

/**
 * The vet branch for the applicant UI (E4's getVetPath + the case's
 * capabilities rows): which question block the case follows — 'full'
 * (V-block), 'referral' (VR-block) or 'mixed' (per-state) — with the
 * per-state capabilities so the UI never has to guess. Null when the
 * vet module is unavailable.
 */
export async function vetBranch(caseId: string): Promise<{
  vetPath: "full" | "referral" | "mixed"
  evaluated: boolean
  states: Record<string, "full" | "referral">
  capabilities: { capability: string; jurisdiction: string; status: string; licenseNo: string | null; expiresAt: string | null; telemedicineEligible: boolean | null }[]
} | null> {
  try {
    const vet = (await import("@/lib/onboarding/vet")) as any
    if (typeof vet.getVetPath !== "function") return null
    const path = await vet.getVetPath(caseId)
    const rows = await pgQuery<{
      capability: string
      jurisdiction: string
      status: string
      license_no: string | null
      expires_at: string | null
      data: Record<string, any> | null
    }>(
      `select capability, jurisdiction, status, license_no, expires_at::text, data
         from public.capabilities where case_id = $1::uuid order by jurisdiction`,
      [caseId],
    ).catch(() => [])
    return {
      vetPath: path.path,
      evaluated: Boolean(path.evaluated),
      states: path.states ?? {},
      capabilities: rows.map((r) => ({
        capability: r.capability,
        jurisdiction: r.jurisdiction,
        status: r.status,
        licenseNo: r.license_no,
        expiresAt: r.expires_at,
        telemedicineEligible: typeof r.data?.telemedicine_eligible === "boolean" ? r.data.telemedicine_eligible : null,
      })),
    }
  } catch {
    return null
  }
}

/**
 * NEEDS_INFO detail for the applicant UI: the reviewer's message (the
 * reason on the most recent NEEDS_INFO event — E3's request_info stores
 * the message there verbatim) + the flagged gates (status needs_info,
 * with their decision_reason / flagged questions from gate data), so
 * the wizard can return the applicant to the exact outstanding
 * questions. Null when the case never hit NEEDS_INFO and no gate is
 * flagged needs_info.
 */
export async function needsInfoDetail(caseId: string, kase: CaseRow, gates: GateRow[]): Promise<{
  active: boolean
  message: string | null
  at: string | null
  actor: string | null
  flaggedGates: { gate: string; status: string; message: string | null; flaggedQuestions: string[] }[]
  flaggedQuestions: string[]
} | null> {
  const flaggedGates = gates
    .filter((g) => g.status === "needs_info")
    .map((g) => {
      const d = g.data ?? {}
      const flagged = (d.flaggedQuestions ?? d.flagged_questions ?? d.questions) as unknown
      return {
        gate: g.key,
        status: g.status,
        message: (typeof d.decision_reason === "string" ? d.decision_reason : typeof d.message === "string" ? d.message : typeof d.reason === "string" ? d.reason : null) as string | null,
        flaggedQuestions: Array.isArray(flagged) ? flagged.map(String) : questionsForType(kase.type).filter((q) => q.gate === g.key).map((q) => q.id),
      }
    })
  let message: string | null = null
  let at: string | null = null
  let actor: string | null = null
  const events = await callEngineOptional("getCaseEvents", caseId)
  if (Array.isArray(events)) {
    const ni = [...events].reverse().find((e: any) => (e?.toState ?? e?.to_state) === "NEEDS_INFO")
    if (ni) {
      message = (ni.reason ?? null) as string | null
      at = (ni.createdAt ?? ni.created_at ?? null) as string | null
      actor = (ni.actor ?? null) as string | null
    }
  }
  if (!message && !flaggedGates.length && kase.state !== "NEEDS_INFO") return null
  if (!message) message = flaggedGates.find((g) => g.message)?.message ?? null
  return {
    active: kase.state === "NEEDS_INFO" || flaggedGates.length > 0,
    message,
    at,
    actor,
    flaggedGates,
    flaggedQuestions: [...new Set(flaggedGates.flatMap((g) => g.flaggedQuestions))],
  }
}

// ---------------------------------------------------------------------------
// Config normalization (E1 config shapes: records keyed by type/gate, lists
// of defs, or question blocks — all flattened to one question list per type).
// ---------------------------------------------------------------------------
export interface QuestionDef {
  id: string
  gate: string
  type: string
  label?: string
  required: boolean
  options?: unknown
  conditionalOn?: { questionId: string; equals?: unknown; includes?: unknown } | null
  vendor: boolean
  raw: Record<string, any>
}

const VENDOR_IDS = new Set(["U9", "U10", "S2", "S7", "S8"])
const VENDOR_TYPES = new Set(["ssn_or_ein", "routing_number", "bank_account", "camera"])

/** Fallback question→gate map from the spec's deterministic drivers — used
 *  only when E1's question def carries no gate of its own. */
export function fallbackGateFor(qid: string): string {
  const m = /^([A-Z]+)(\d+)$/.exec(qid)
  if (!m) return "G13"
  const p = m[1]
  const n = parseInt(m[2], 10)
  if (p === "U") {
    if (n === 1) return "G0"
    if (n === 3) return "G1"
    if (n >= 5 && n <= 8) return "G2"
    if (n === 9 || n === 10 || n === 2) return "G3"
    if (n === 11) return "G5"
    return "G0"
  }
  if (p === "S") {
    if (n === 1) return "G4"
    if ((n >= 2 && n <= 6) || n === 13) return "G9"
    if ((n >= 7 && n <= 10) || n === 24) return "G10"
    if (n === 11 || n === 12) return "G6"
    if (n >= 14 && n <= 16) return "G4"
    if (n >= 17 && n <= 23) return "G11"
    return "G13"
  }
  if (p === "BS") return n >= 13 ? "G9" : "G4"
  if (p === "GR" || p === "G") {
    if (n === 1) return "G4"
    if (n <= 7) return "G6"
    if (n <= 18) return "G7"
    if (n === 19) return "G8"
    if (n <= 22) return "G6"
    if (n <= 28) return "G11"
    return "G12"
  }
  if (p === "P") {
    if (n <= 16) return "G6"
    if (n <= 31) return "G13"
    if (n === 32) return "G11"
    if (n <= 37) return "G7"
    if (n <= 42) return "G11"
    return "G12"
  }
  if (p === "V") {
    if (n <= 12) return "G6"
    if (n === 13) return "G8"
    if (n <= 15) return "G6"
    if (n <= 22) return "G7"
    if (n <= 30) return "G11"
    if (n === 31) return "G13"
    return "G12"
  }
  if (p === "VR") return "G6"
  if (p === "M") {
    if (n <= 14) return "G6"
    if (n <= 16) return "G13"
    if (n <= 21) return "G6"
    if (n <= 24) return "G11"
    if (n <= 28) return "G7"
    return "G11"
  }
  if (p === "F") {
    if (n === 1) return "G0"
    if (n === 5 || n === 6 || n === 11 || (n >= 15 && n <= 17)) return "G4"
    if (n === 12 || n === 13) return "G6"
    if (n === 14) return "G7"
    if (n >= 18) return "G14"
    return "G11"
  }
  return "G13"
}

function normalizeQuestion(raw: any): QuestionDef | null {
  if (!raw || typeof raw !== "object") return null
  const id = String(raw.id ?? raw.key ?? raw.questionId ?? "")
  if (!id) return null
  const type = String(raw.type ?? raw.answerType ?? "text")
  const cond = raw.condition ?? raw.conditionalOn ?? raw.showIf ?? null
  return {
    id,
    gate: String(raw.gate ?? raw.gateKey ?? raw.gate_key ?? fallbackGateFor(id)),
    type,
    label: typeof raw.label === "string" ? raw.label : typeof raw.prompt === "string" ? raw.prompt : typeof raw.question === "string" ? raw.question : undefined,
    required: raw.required !== false,
    options: raw.allowedValues ?? raw.options ?? raw.values,
    conditionalOn: cond
      ? {
          questionId: String(cond.questionId ?? cond.question ?? cond.on ?? ""),
          equals: cond.equals ?? cond.value,
          includes: cond.includes,
        }
      : null,
    vendor: raw.vendorHosted === true || raw.vendor === true || raw.collection === "vendor" || raw.hosted === true || VENDOR_IDS.has(id) || VENDOR_TYPES.has(type),
    raw,
  }
}

export function questionsForType(type: string): QuestionDef[] {
  // The per-type set is the UNION of two reads of E1's config, deduped by
  // id, so neither read can ever yield an empty list on its own:
  //  (a) E1's own resolver questionsForType(type, {includeConditionalBlocks})
  //      — block flattening + conditional blocks + vet-path default;
  //  (b) the raw config walk: QUESTIONS_BY_TYPE maps type → block NAMES,
  //      resolved through QUESTIONS_BY_BLOCK (an earlier version of this
  //      helper walked the names as if they were question objects and
  //      returned [] — E5 flagged it; the union makes that class of bug
  //      impossible: (b) alone produces the full base set).
  const out: QuestionDef[] = []
  const push = (q: any) => {
    const nq = normalizeQuestion(q)
    if (nq && !out.some((x) => x.id === nq.id)) out.push(nq)
  }
  const walk = (node: any) => {
    if (!node) return
    if (typeof node === "string") {
      const blockQs = (E.QUESTIONS_BY_BLOCK ?? {})[node]
      if (Array.isArray(blockQs)) blockQs.forEach(walk)
      return
    }
    if (Array.isArray(node)) return node.forEach(walk)
    if (Array.isArray(node.questions)) node.questions.forEach(walk)
    else push(node)
  }
  walk((E.QUESTIONS_BY_TYPE ?? {})[type])
  if (typeof E.questionsForType === "function") {
    try {
      const qs = E.questionsForType(type, { includeConditionalBlocks: true }) as any[]
      if (Array.isArray(qs)) qs.forEach(push)
    } catch { /* the config walk above already produced the base set */ }
  }
  return out
}

// ---------------------------------------------------------------------------
// Case-scoped serving (the stepped-flow contract): a case's questions come
// ONLY from the engine's step plan (src/lib/onboarding/steps.ts) keyed by
// the case's OWN type + vet branch. The GET route serves these steps, the
// answers route accepts ONLY these ids, and submit-gates validates against
// them — foreign-block questions cannot be served or stored for a case.
// ---------------------------------------------------------------------------

type VetBranchInfo = { vetPath: "full" | "referral" | "mixed"; evaluated: boolean } | null

/** The plan's vet path for a case: unevaluated vets plan on the full path
 *  (V1 leads it); the branch materializes only after eligibility runs. */
export function planVetPath(kase: CaseRow, branch: VetBranchInfo): "full" | "referral" | "mixed" | null {
  if (kase.type !== "veterinarian") return null
  if (!branch || !branch.evaluated) return "full"
  return branch.vetPath
}

export function caseQuestions(kase: CaseRow, branch: VetBranchInfo): QuestionDef[] {
  if (typeof E.planQuestions !== "function") throw new EngineUnavailable("missing lib function planQuestions")
  const qs = E.planQuestions(kase.type, planVetPath(kase, branch)) as any[]
  const out = (qs ?? []).map(normalizeQuestion).filter((q): q is QuestionDef => Boolean(q))
  // Auth-first door: a case bound to an authenticated account at creation
  // has no password to create — the account IS the identity (the customer
  // sign-in at the door), so the password question is not part of its
  // plan. Unbound (legacy) cases keep it: their account is created at G2.
  if (kase.userId) return out.filter((q) => q.id !== "U7" && q.type !== "password")
  return out
}

export interface ApiStepQuestion {
  id: string
  gate: string
  type: string
  label?: string
  required: boolean
  options?: unknown
  vendor: boolean
  conditionalOn?: { questionId: string; equals?: unknown; includes?: unknown } | null
  answered: boolean
}

export function toApiQuestion(q: QuestionDef, answered: Set<string>): ApiStepQuestion {
  return {
    id: q.id,
    gate: q.gate,
    type: q.type,
    label: q.label,
    required: q.required,
    options: q.options,
    vendor: q.vendor,
    conditionalOn: q.conditionalOn,
    answered: answered.has(q.id),
  }
}

export interface ApiStep {
  gate: string
  name: string
  /** The veterinarian branch-driver step (licensed states) — the wizard
   *  renders it as its own opening section, ahead of the account step. */
  branch?: boolean
  /** The step holding the case's current question-flow state. */
  current?: boolean
  questions: ApiStepQuestion[]
}

/**
 * Facts the authenticated session already establishes for a bound case —
 * legal name (recorded from the session at birth) and email (the
 * session's own). Once on file they are never served as steps, for ANY
 * type (the FSM's per-type purity rule); they stay in the case's
 * question universe (caseQuestions) for completeness. A needs-info flag
 * on one of them exempts it: a flagged fact must stay repairable.
 */
const SESSION_FACT_QUESTIONS = new Set(["U2", "U5"])

export function caseSteps(
  kase: CaseRow,
  branch: VetBranchInfo,
  answered: Set<string>,
  opts?: { exemptIds?: Set<string> },
): ApiStep[] {
  if (typeof E.buildStepPlan !== "function") throw new EngineUnavailable("missing lib function buildStepPlan")
  const steps = E.buildStepPlan(kase.type, planVetPath(kase, branch)) as {
    gate: string; name: string; questions: any[]; states?: string[]; branch?: boolean
  }[]
  const exempt = opts?.exemptIds ?? new Set<string>()
  return (steps ?? [])
    .map((s) => ({
      gate: s.gate,
      name: s.name,
      ...(s.branch ? { branch: true } : {}),
      ...(kase.fsmState && (s.states ?? []).includes(kase.fsmState) ? { current: true } : {}),
      questions: (s.questions ?? [])
        .map(normalizeQuestion)
        .filter((q): q is QuestionDef => Boolean(q))
        // Classification is recorded from arrival (the category page the
        // applicant came from) — once the answer is on file, the type
        // question is never served as a screen again. There is no
        // type-confirmation step anywhere in this app.
        .filter((q) => !(q.id === "U1" && answered.has("U1")))
        // Session-known facts (legal name, email): recorded at birth for
        // a bound case — never served as a step once on file.
        .filter((q) => !(kase.userId && SESSION_FACT_QUESTIONS.has(q.id) && answered.has(q.id) && !exempt.has(q.id)))
        // Bound case = account already exists (door sign-in): no
        // password question (same rule as caseQuestions).
        .filter((q) => !(kase.userId && (q.id === "U7" || q.type === "password")))
        .map((q) => toApiQuestion(q, answered)),
    }))
    .filter((s) => s.questions.length > 0)
}

/** The referral-path (VR-block) question set for a veterinarian case —
 *  E1's questionsForType with vetPath:'referral'. Empty when unavailable. */
export function referralQuestions(): QuestionDef[] {
  if (typeof E.questionsForType !== "function") return []
  try {
    const qs = E.questionsForType("veterinarian", { vetPath: "referral" }) as any[]
    return (qs ?? []).map(normalizeQuestion).filter((q): q is QuestionDef => Boolean(q))
  } catch {
    return []
  }
}

/** Any question by id (E1's QUESTION_BY_ID) — e.g. VR* referral-path
 *  questions for a vet whose type list defaults to the full path. */
export function questionById(id: string): QuestionDef | null {
  const raw = (E.QUESTION_BY_ID ?? {})[id]
  return raw ? normalizeQuestion(raw) : null
}

export function gatesForType(type: string): string[] {
  if (typeof E.gateKeysForType === "function") {
    try {
      const ks = E.gateKeysForType(type) as string[]
      if (Array.isArray(ks) && ks.length) return ks
    } catch { /* fall through */ }
  }
  const tg = (E.TYPE_GATES ?? {}) as Record<string, any>
  const entry = tg[type]
  if (Array.isArray(entry)) {
    return entry.map((g: any) => (typeof g === "string" ? g : String(g?.gate ?? g?.key ?? g?.gateKey ?? ""))).filter(Boolean)
  }
  if (entry && typeof entry === "object") return Object.keys(entry)
  // Derive from the type's questions when TYPE_GATES has no entry.
  return [...new Set(questionsForType(type).map((q) => q.gate))]
}

export function gateDefs(): Record<string, any> {
  const gd = E.GATE_DEFS ?? {}
  if (Array.isArray(gd)) {
    const out: Record<string, any> = {}
    for (const g of gd) {
      const k = g?.gate ?? g?.key ?? g?.gateKey ?? g?.id
      if (k) out[String(k)] = g
    }
    return out
  }
  return gd as Record<string, any>
}

export function policy(): Record<string, any> {
  return (E.POLICY ?? {}) as Record<string, any>
}

/** Vendor configured? POLICY may carry it under several names; env wins. */
export function vendorConfigured(): boolean {
  const p = policy()
  if (process.env.ONBOARDING_VENDOR_NAME) return true
  return Boolean(p.vendorConfigured ?? p.vendorsConfigured ?? p.vendor ?? p.identityVendor ?? p.hostedFieldsVendor)
}
export function vendorName(): string | null {
  const p = policy()
  return process.env.ONBOARDING_VENDOR_NAME || (typeof p.vendor === "string" ? p.vendor : null) || (typeof p.identityVendor === "string" ? p.identityVendor : null) || null
}

export function validateWithEngine(q: QuestionDef, value: unknown): { ok: boolean; error?: string } {
  if (!engineHas("validateAnswer")) return { ok: true }
  try {
    const r = fn("validateAnswer")(q.raw, value)
    if (typeof r === "boolean") return r ? { ok: true } : { ok: false, error: `Invalid value for ${q.id}.` }
    if (r && typeof r === "object") {
      const ok = r.ok ?? r.valid ?? true
      if (ok) return { ok: true }
      const errs = Array.isArray(r.errors) ? r.errors.join("; ") : null
      return { ok: false, error: String(errs ?? r.error ?? r.message ?? `Invalid value for ${q.id}.`) }
    }
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : `Invalid value for ${q.id}.` }
  }
}

// ---------------------------------------------------------------------------
// Case / gate normalization
// ---------------------------------------------------------------------------
export interface CaseRow {
  id: string
  type: string
  state: string
  email: string | null
  userId: string | null
  metadata: Record<string, any>
  /** Question-flow FSM position (fsm.ts): exactly one active state. */
  fsmState: string | null
  /** The state NEEDS_INFO / MANUAL_REVIEW returns to. */
  fsmReturnState: string | null
  raw: Record<string, any>
}
export interface GateRow {
  key: string
  status: string
  data: Record<string, any>
  evidenceRef: string | null
  raw: Record<string, any>
}

export function normalizeCase(raw: any): CaseRow {
  const c = raw?.case ?? raw ?? {}
  return {
    id: String(c.id ?? c.case_id ?? ""),
    type: String(c.type ?? c.case_type ?? ""),
    state: String(c.state ?? c.status ?? ""),
    email: (c.applicant_email ?? c.applicantEmail ?? c.email ?? null) as string | null,
    userId: (c.user_id ?? c.userId ?? null) as string | null,
    metadata: (c.metadata ?? {}) as Record<string, any>,
    fsmState: (c.current_fsm_state ?? c.currentFsmState ?? null) as string | null,
    fsmReturnState: (c.fsm_return_state ?? c.fsmReturnState ?? null) as string | null,
    raw: c,
  }
}
export function normalizeGate(raw: any): GateRow {
  let data = raw?.data ?? raw?.answers ?? {}
  if (typeof data === "string") {
    try { data = JSON.parse(data) } catch { data = {} }
  }
  return {
    key: String(raw?.gate_key ?? raw?.gateKey ?? raw?.gate ?? raw?.key ?? ""),
    status: String(raw?.status ?? "not_started"),
    data: (data ?? {}) as Record<string, any>,
    evidenceRef: (raw?.evidence_ref ?? raw?.evidenceRef ?? null) as string | null,
    raw,
  }
}
export function normalizeCaseWithGates(raw: any): { kase: CaseRow; gates: GateRow[] } {
  const kase = normalizeCase(raw)
  const gs = raw?.gates ?? raw?.case?.gates ?? kase.raw?.gates ?? []
  return { kase, gates: Array.isArray(gs) ? gs.map(normalizeGate).filter((g) => g.key) : [] }
}

export async function getCase(caseId: string): Promise<{ kase: CaseRow; gates: GateRow[] } | null> {
  const raw = await fn("getCaseWithGates")(caseId)
  if (!raw) return null
  const out = normalizeCaseWithGates(raw)
  return out.kase.id ? out : null
}

export function createdId(created: any): string | null {
  if (!created) return null
  if (typeof created === "string") return created
  return (created.id ?? created.case_id ?? created.case?.id ?? null) as string | null
}

// ---------------------------------------------------------------------------
// Applicant credential: access token + OTP hashes (20261137 columns).
// Seller team-invite pattern: random token, SHA-256 hash stored, expiry.
// Plaintext token / OTP codes are NEVER stored or logged.
// ---------------------------------------------------------------------------
export const sha256 = (v: string) => createHash("sha256").update(v).digest("hex")

export function newApplicantToken(): { token: string; hash: string; expiresAt: string } {
  const token = randomBytes(32).toString("base64url")
  return { token, hash: sha256(token), expiresAt: new Date(Date.now() + 7 * 24 * 3600_000).toISOString() }
}

function hashEq(a: string, b: string): boolean {
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  return ba.length === bb.length && timingSafeEqual(ba, bb)
}

interface SecretRow {
  applicant_token_hash: string | null
  applicant_token_expires_at: string | null
  email_otp_hash: string | null
  email_otp_expires_at: string | null
  email_otp_attempts: number | null
  email_verified_at: string | null
  phone_otp_hash: string | null
  phone_otp_expires_at: string | null
  phone_otp_attempts: number | null
  phone_verified_at: string | null
  phone_otp_pending_vendor: boolean | null
}

/** Secrets live ONLY in the 20261137 columns; false when they don't exist yet. */
export async function secretsAvailable(): Promise<boolean> {
  const rows = await pgQuery<{ n: number }>(
    `select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='onboarding_cases' and column_name='applicant_token_hash'`,
  )
  return (rows[0]?.n ?? 0) > 0
}

async function readSecrets(caseId: string): Promise<SecretRow | null> {
  const rows = await pgQuery<SecretRow>(
    `select applicant_token_hash, applicant_token_expires_at::text, email_otp_hash, email_otp_expires_at::text,
            email_otp_attempts, email_verified_at::text, phone_otp_hash, phone_otp_expires_at::text,
            phone_otp_attempts, phone_verified_at::text, phone_otp_pending_vendor
       from public.onboarding_cases where id = $1::uuid limit 1`,
    [caseId],
  )
  return rows[0] ?? null
}

export async function storeApplicantToken(caseId: string, hash: string, expiresAt: string): Promise<boolean> {
  const n = await pgQuery(`update public.onboarding_cases set applicant_token_hash=$2, applicant_token_expires_at=$3 where id=$1::uuid returning id`, [caseId, hash, expiresAt]).then(
    (r) => r.length,
    () => 0,
  )
  return n > 0
}

/** Session email (pawz-auth portal session) for this request, if any. */
export async function sessionEmail(): Promise<string | null> {
  try {
    const payload = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value)
    return payload?.email ? String(payload.email) : null
  } catch {
    return null
  }
}

/**
 * The signed-in person behind a request, read straight off the Cookie
 * header (works in every route handler without next/headers): the ONE
 * pawz-auth identity — authentication makes everyone a customer first;
 * partner contexts hang off this same identity, never a second one.
 * Returns the auth user id (session `sub`) + email, or null.
 */
export function sessionUserFromRequest(req: { headers: { get(n: string): string | null } }): { id: string; email: string; name: string | null } | null {
  try {
    const header = req.headers.get("cookie") || ""
    let token: string | null = null
    for (const part of header.split(";")) {
      const eq = part.indexOf("=")
      if (eq < 0) continue
      if (part.slice(0, eq).trim() === SESSION_COOKIE_NAME) {
        token = decodeURIComponent(part.slice(eq + 1).trim())
        break
      }
    }
    if (!token) return null
    const payload = verifySessionToken(token)
    if (!payload?.sub || !payload?.email) return null
    // The session also establishes the person's legal name (the sign-in
    // identity carries it) — a bound case records it at birth exactly
    // like the email, so the name question is never a step for them.
    return { id: String(payload.sub), email: String(payload.email), name: payload.name ? String(payload.name) : null }
  } catch {
    return null
  }
}

export function applicantTokenFrom(req: { headers: { get(n: string): string | null }; nextUrl?: { searchParams: URLSearchParams } }): string | null {
  const auth = req.headers.get("authorization") || ""
  if (/^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, "").trim() || null
  return req.headers.get("x-applicant-token") || req.nextUrl?.searchParams.get("access_token") || null
}

/**
 * The applicant-access rule for every case-scoped route: the caller must
 * present the OWNING pawz-auth session (the identity the case was born
 * bound to at the door — user_id match, or the session email IS the case
 * applicant email) OR the case's applicant token (the legacy pre-door
 * credential, still honored for cases created before the auth-first door).
 * Nothing else reads a case.
 */
export async function authorizeCase(req: { headers: { get(n: string): string | null }; nextUrl?: { searchParams: URLSearchParams } }, caseId: string) {
  const found = await getCase(caseId)
  if (!found) return { ok: false as const, status: 404, error: "Case not found." }
  const { kase } = found
  // The owning session: the case was born bound to this identity at the
  // door (user_id), or the session email IS the case applicant email.
  const sUser = sessionUserFromRequest(req)
  if (sUser && kase.userId && sUser.id === kase.userId) return { ok: true as const, ...found, via: "session" as const }
  const email = sUser?.email ?? (await sessionEmail())
  if (email && kase.email && email.toLowerCase() === kase.email.toLowerCase()) return { ok: true as const, ...found, via: "session" as const }
  const token = applicantTokenFrom(req)
  if (token) {
    const hash = sha256(token)
    const sec = await readSecrets(caseId).catch(() => null)
    if (sec?.applicant_token_hash && hashEq(sec.applicant_token_hash, hash)) {
      if (!sec.applicant_token_expires_at || new Date(sec.applicant_token_expires_at) > new Date()) return { ok: true as const, ...found, via: "token" as const }
      return { ok: false as const, status: 410, error: "This applicant link has expired. Start a new application to get a fresh link." }
    }
    // Fallback: hash carried in case metadata at creation (pre-20261137).
    const metaHash = (kase.metadata as any)?.applicantTokenHash
    const metaExp = (kase.metadata as any)?.applicantTokenExpiresAt
    if (typeof metaHash === "string" && hashEq(metaHash, hash) && (!metaExp || new Date(metaExp) > new Date())) {
      return { ok: true as const, ...found, via: "token" as const }
    }
  }
  return { ok: false as const, status: 401, error: "Applicant access token or a session for the applicant email is required." }
}

/** Public case view — secrets (token/OTP hashes) are never exposed. */
export function publicCaseView(kase: CaseRow, gates: GateRow[]) {
  const meta = { ...(kase.metadata ?? {}) }
  delete (meta as any).applicantTokenHash
  delete (meta as any).applicantTokenExpiresAt
  return {
    id: kase.id,
    type: kase.type,
    state: kase.state,
    email: kase.email,
    userLinked: Boolean(kase.userId),
    metadata: meta,
    gates: gates.map((g) => ({
      gate: g.key,
      status: g.status,
      evidenceRef: g.evidenceRef,
      answers: (g.data?.answers ?? {}) as Record<string, unknown>,
    })),
  }
}

// ---------------------------------------------------------------------------
// Answer storage — on the owning gate's data.answers map, backend only,
// always through E1's setGateStatus (status preserved unless the caller
// passes one). Vendor tokens/results are storable; raw secrets never reach
// here (the answers route refuses them first).
// ---------------------------------------------------------------------------
export async function storeAnswer(caseId: string, gates: GateRow[], gateKey: string, questionId: string, stored: unknown, opts?: { status?: string; evidenceRef?: string }) {
  const gate = gates.find((g) => g.key === gateKey)
  const data = { ...(gate?.data ?? {}), answers: { ...((gate?.data?.answers ?? {}) as Record<string, unknown>), [questionId]: stored } }
  const status = opts?.status ?? gate?.status ?? "in_progress"
  await fn("setGateStatus")(caseId, gateKey, status, {
    actor: "applicant",
    data,
    ...(opts?.evidenceRef ? { evidenceRef: opts.evidenceRef } : {}),
  })
  if (gate) {
    gate.data = data
    gate.status = status
  }
}

export async function transition(caseId: string, to: string, reason?: string) {
  return fn("transitionCase")(caseId, to, { actor: "applicant_api", ...(reason ? { reason } : {}) })
}

export async function setGate(caseId: string, gateKey: string, status: string, extra?: Record<string, any>) {
  return fn("setGateStatus")(caseId, gateKey, status, { actor: "applicant_api", ...(extra ?? {}) })
}

// ---------------------------------------------------------------------------
// OTP: 6-digit codes, hash-stored, 10-minute expiry, 5 attempts.
// Email leg fully wired via the house sendEmail. Phone leg: a Twilio SMS
// vendor EXISTS in the codebase (src/lib/support/twilio.ts, support-desk
// scoped) — when it is configured for the tenant we send through it;
// when it is not, the channel is recorded pending_vendor honestly and no
// send is faked.
// ---------------------------------------------------------------------------
const OTP_TTL_MS = 10 * 60_000
export const OTP_MAX_ATTEMPTS = 5

export async function issueOtp(caseId: string, channel: "email" | "phone", destination: string): Promise<{ sent: boolean; pendingVendor: boolean }> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0")
  const hash = sha256(`${caseId}:${channel}:${code}`)
  const expires = new Date(Date.now() + OTP_TTL_MS).toISOString()
  if (channel === "email") {
    await pgQueryStrict(
      `update public.onboarding_cases set email_otp_hash=$2, email_otp_expires_at=$3, email_otp_attempts=0 where id=$1::uuid`,
      [caseId, hash, expires],
    )
    const r = await sendEmail({
      to: destination,
      template: "onboarding_email_otp",
      subject: "Your All About Pawz verification code",
      html: `<p>Your verification code is <strong style="font-size:20px;letter-spacing:2px">${code}</strong>.</p><p>It expires in 10 minutes. If you did not start an application, you can ignore this email.</p>`,
      variables: toResendVariables({ code, expiresInMinutes: 10 }),
      tenantId: tenantId(),
    }).catch(() => ({ ok: false as const }))
    return { sent: r.ok, pendingVendor: false }
  }
  // phone
  let sent = false
  try {
    const { getTwilioConfig, sendSms } = await import("@/lib/support/twilio")
    const shim = { query: async (text: string, params: unknown[]) => ({ rows: await pgQueryStrict(text, params as any[]) }) }
    const cfg = await getTwilioConfig(shim, tenantId())
    if (cfg.configured) {
      const r = await sendSms(cfg, destination, `Your All About Pawz verification code is ${code}. It expires in 10 minutes.`)
      sent = r.ok
    }
  } catch { sent = false }
  await pgQueryStrict(
    `update public.onboarding_cases set phone_otp_hash=$2, phone_otp_expires_at=$3, phone_otp_attempts=0, phone_otp_pending_vendor=$4 where id=$1::uuid`,
    [caseId, hash, expires, !sent],
  )
  return { sent, pendingVendor: !sent }
}

export async function checkOtp(caseId: string, channel: "email" | "phone", code: string): Promise<{ ok: boolean; status: number; error?: string; pendingVendor?: boolean }> {
  const sec = await readSecrets(caseId)
  if (!sec) return { ok: false, status: 404, error: "Case not found." }
  const hash = channel === "email" ? sec.email_otp_hash : sec.phone_otp_hash
  const expires = channel === "email" ? sec.email_otp_expires_at : sec.phone_otp_expires_at
  const attempts = (channel === "email" ? sec.email_otp_attempts : sec.phone_otp_attempts) ?? 0
  if (channel === "phone" && sec.phone_otp_pending_vendor) {
    return { ok: false, status: 503, pendingVendor: true, error: "SMS verification is pending vendor configuration — no code was sent. Email verification is fully available." }
  }
  if (!hash) return { ok: false, status: 400, error: "No verification code is outstanding for this channel. Request a new one by re-submitting your contact answer." }
  if (attempts >= OTP_MAX_ATTEMPTS) return { ok: false, status: 429, error: "Too many attempts. Request a new code." }
  if (expires && new Date(expires) < new Date()) return { ok: false, status: 410, error: "This code has expired. Request a new one." }
  const col = channel === "email" ? "email" : "phone"
  if (!hashEq(hash, sha256(`${caseId}:${channel}:${code}`))) {
    await pgQuery(`update public.onboarding_cases set ${col}_otp_attempts = ${col}_otp_attempts + 1 where id=$1::uuid`, [caseId]).catch(() => {})
    return { ok: false, status: 400, error: "That code does not match." }
  }
  await pgQueryStrict(
    `update public.onboarding_cases set ${col}_verified_at = now(), ${col}_otp_hash = null, ${col}_otp_expires_at = null, ${col}_otp_attempts = 0 where id=$1::uuid`,
    [caseId],
  )
  return { ok: true, status: 200 }
}

export async function verificationFlags(caseId: string): Promise<{ emailVerified: boolean; phoneVerified: boolean; phonePendingVendor: boolean }> {
  const sec = await readSecrets(caseId).catch(() => null)
  return {
    emailVerified: Boolean(sec?.email_verified_at),
    phoneVerified: Boolean(sec?.phone_verified_at),
    phonePendingVendor: Boolean(sec?.phone_otp_pending_vendor) && !sec?.phone_verified_at,
  }
}

// ---------------------------------------------------------------------------
// Applicant access email (start + resend): the resume link carries the
// applicant token to /onboarding?case=&token=, which the start page turns
// back into the stored credential. Sent at case creation together with the
// G2 email OTP (issueOtp) — the two emails the start page promises. A send
// result is always reported to the caller; failure is surfaced in the UI
// with a resend, never silently swallowed.
// ---------------------------------------------------------------------------
export function resumeUrlFor(caseId: string, token: string): string {
  return `${SITE_URL}/onboarding?case=${encodeURIComponent(caseId)}&token=${encodeURIComponent(token)}`
}

export async function sendResumeEmail(caseId: string, email: string, token: string): Promise<{ sent: boolean; error?: string }> {
  const url = resumeUrlFor(caseId, token)
  const r = await sendEmail({
    to: email,
    template: "onboarding_resume_link",
    subject: "Your All About Pawz application — pick up where you left off",
    html: `<p>Thanks for starting your All About Pawz partner application.</p><p>Use this secure link whenever you need to come back to it — it opens your application exactly where you left off:</p><p><a href="${url}">${url}</a></p><p>The link works for 7 days. We also emailed you a 6-digit verification code — you'll enter it on the next step to confirm this email address and create your account password.</p><p>If you didn't start an application with us, you can ignore this email.</p>`,
    variables: toResendVariables({ resumeUrl: url }),
    tenantId: tenantId(),
  }).catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : "send failed" }))
  return { sent: r.ok, ...(r.ok ? {} : { error: "error" in r && r.error ? String(r.error) : "Email could not be sent." }) }
}

/** Case states in which an application is still the applicant's to finish
 *  or await — the find-or-resume set at the door; the same set drives the
 *  account drawer's in-flight status (single source:
 *  src/lib/onboarding/application-status.ts). */
import { IN_FLIGHT_CASE_STATES } from "@/lib/onboarding/application-status"

/** Find-or-resume at the door: the signed-in person's latest in-flight
 *  case of a type, if one exists — one person never accumulates duplicate
 *  open applications for the same path. */
export async function findOpenCaseForUser(userId: string, type: string): Promise<{ id: string; state: string } | null> {
  const rows = await pgQuery<{ id: string; state: string }>(
    `select id::text as id, state from public.onboarding_cases
      where user_id = $1::uuid and type = $2 and state = any($3)
      order by updated_at desc limit 1`,
    [userId, type, IN_FLIGHT_CASE_STATES],
  ).catch(() => [] as { id: string; state: string }[])
  return rows[0] ?? null
}

/**
 * Email verification by authentication (the auth-first door): the session
 * exists only because the person proved control of this mailbox at
 * sign-in — Google, or the emailed sign-in link. That proof is G2's email
 * leg for the authenticated account, recorded with the exact write the
 * OTP path makes on success (email_verified_at) so every downstream
 * reader (verificationFlags, linkAndMaybeVerifyAccount) sees one truth.
 */
export async function markEmailVerifiedFromSession(caseId: string): Promise<void> {
  await pgQueryStrict(
    `update public.onboarding_cases set email_verified_at = now() where id = $1::uuid and email_verified_at is null`,
    [caseId],
  )
}

/**
 * The door's resume email: no token, no code — the link opens the
 * application page, which asks for the same sign-in and lands the person
 * back inside their application. Sent once, at creation.
 */
/** Leashed welcome — sent ONCE when a Leashed software application is
 * created (the SaaS signup through /onboarding?type=franchise). Welcome +
 * how to get started. Mirrors sendApplicationResumeEmail's send shape so
 * the send is recorded in email_messages the same way. */
export async function sendLeashedWelcomeEmail(caseId: string, email: string): Promise<{ sent: boolean; error?: string }> {
  const url = `${SITE_URL}/onboarding/${encodeURIComponent(caseId)}`
  const r = await sendEmail({
    to: email,
    template: "leashed_welcome",
    subject: "Welcome to Leashed — here's how to get started",
    html: `<p>Welcome to Leashed — the operating system for your grooming business.</p>`
      + `<p>You just started your Leashed Software application ($69/month). Here's how getting started works:</p>`
      + `<p><strong>1. Finish your application.</strong> Business details, verification, and agreements — every answer saves as you go, and you can pick up any time here: <a href="${url}">${url}</a></p>`
      + `<p><strong>2. We review.</strong> Our partnerships team reviews applications in the order they arrive.</p>`
      + `<p><strong>3. Your tenant is provisioned.</strong> On approval, Leashed sets up your business automatically: your own tenant, your team console with staff sign-ins and module access, and your customer booking side — so your clients can book you under your own business.</p>`
      + `<p><strong>4. Go live.</strong> Sign in, add your services and staff, set your availability, and start taking bookings and leads.</p>`
      + `<p>Questions at any step: partners@allaboutpawz.com.</p>`,
    variables: toResendVariables({ resumeUrl: url }),
    tenantId: tenantId(),
  }).catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : "send failed" }))
  return { sent: r.ok, ...(r.ok ? {} : { error: "error" in r && r.error ? String(r.error) : "Email could not be sent." }) }
}

export async function sendApplicationResumeEmail(caseId: string, email: string): Promise<{ sent: boolean; error?: string }> {
  const url = `${SITE_URL}/onboarding/${encodeURIComponent(caseId)}`
  const r = await sendEmail({
    to: email,
    template: "onboarding_resume_link",
    subject: "Your All About Pawz application — pick up where you left off",
    html: `<p>Thanks for starting your All About Pawz partner application.</p><p>Whenever you're ready to continue, open your application here:</p><p><a href="${url}">${url}</a></p><p>You'll sign in with this email address (Google or the email sign-in link) and land right where you left off — every answer saves as you go. Your account menu also shows your application's status whenever you're signed in.</p><p>If you didn't start an application with us, you can ignore this email.</p>`,
    variables: toResendVariables({ resumeUrl: url }),
    tenantId: tenantId(),
  }).catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : "send failed" }))
  return { sent: r.ok, ...(r.ok ? {} : { error: "error" in r && r.error ? String(r.error) : "Email could not be sent." }) }
}

/** Rotate the applicant token (resend flow): the new hash replaces the old
 *  in BOTH stores (20261137 columns and the creation metadata fallback), so
 *  exactly one link is ever live. Returns the plaintext token once. */
export async function rotateApplicantToken(caseId: string): Promise<{ token: string; expiresAt: string } | null> {
  const issued = newApplicantToken()
  const stored = await storeApplicantToken(caseId, issued.hash, issued.expiresAt).catch(() => false)
  if (!stored) return null
  await pgQuery(
    `update public.onboarding_cases
        set metadata = coalesce(metadata, '{}'::jsonb) || $2::jsonb
      where id = $1::uuid`,
    [caseId, JSON.stringify({ applicantTokenHash: issued.hash, applicantTokenExpiresAt: issued.expiresAt })],
  ).catch(() => {})
  return { token: issued.token, expiresAt: issued.expiresAt }
}

// ---------------------------------------------------------------------------
// Account creation at G2 completion (house pattern, api/auth/route.ts):
// the password transits this API over HTTPS into supabaseAdmin
// .auth.admin.createUser — it is never stored by us. Pre-verification the
// user is created UNCONFIRMED and linked tentatively; email-OTP success
// confirms it and the case moves to ACCOUNT_VERIFIED.
// ---------------------------------------------------------------------------
export async function ensureAuthUser(caseId: string, kase: CaseRow, password: string): Promise<{ userId: string | null; created: boolean; error?: string }> {
  const admin = getSupabaseAdmin()
  if (!admin || !kase.email) return { userId: null, created: false, error: "Auth is not configured." }
  if (kase.userId) return { userId: kase.userId, created: false }
  const existing = await findAuthUserByEmail(admin, kase.email).catch(() => null)
  if (existing?.id) return { userId: String(existing.id), created: false }
  const { data, error } = await admin.auth.admin.createUser({
    email: kase.email,
    password,
    email_confirm: false,
    user_metadata: { onboarding_case_id: caseId, onboarding_type: kase.type },
  })
  if (error) return { userId: null, created: false, error: error.message }
  return { userId: data.user?.id ?? null, created: true }
}

export async function linkAndMaybeVerifyAccount(caseId: string, kase: CaseRow, gates: GateRow[], userId: string) {
  // Link user_id onto the case (backend-only write).
  await pgQuery(`update public.onboarding_cases set user_id=$2 where id=$1::uuid`, [caseId, userId]).catch(() => {})
  const flags = await verificationFlags(caseId)
  if (!flags.emailVerified) return { verified: false }
  const admin = getSupabaseAdmin()
  if (admin) await admin.auth.admin.updateUserById(userId, { email_confirm: true }).catch(() => {})
  if (kase.state === "AGE_CLEARED" || kase.state === "CLASSIFIED" || kase.state === "DRAFT") {
    await transition(caseId, "ACCOUNT_VERIFIED", "Email verified and account created (G2)").catch(() => {})
  }
  const g2 = gates.find((g) => g.key === "G2")
  const g2Done = flags.phoneVerified || flags.phonePendingVendor || !g2
  await setGate(caseId, "G2", g2Done ? "passed" : "in_progress", {
    data: { ...(g2?.data ?? {}), emailVerified: true, phoneVerified: flags.phoneVerified, phonePendingVendor: flags.phonePendingVendor, accountLinked: true },
  }).catch(() => {})
  return { verified: true }
}

// ---------------------------------------------------------------------------
// Raw-secret defense: payloads may never carry raw SSN / bank values outside
// a vendor envelope {vendor, token, result}. Returns the offending key path.
// ---------------------------------------------------------------------------
const SECRET_KEY_RE = /(^|_)(ssn|social_security|routing|account_number|bank_account|card_number|cvv)(_|$)/i
export function findRawSecret(value: unknown, path = ""): string | null {
  if (!value || typeof value !== "object") return null
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = findRawSecret(value[i], `${path}[${i}]`)
      if (hit) return hit
    }
    return null
  }
  const obj = value as Record<string, unknown>
  const isEnvelope = typeof obj.vendor === "string" && typeof obj.token === "string"
  for (const [k, v] of Object.entries(obj)) {
    if (!isEnvelope && SECRET_KEY_RE.test(k) && v !== null && v !== undefined && v !== "") return path ? `${path}.${k}` : k
    const hit = findRawSecret(v, path ? `${path}.${k}` : k)
    if (hit) return hit
  }
  return null
}

export function isVendorEnvelope(v: unknown): v is { vendor: string; token: string; result?: unknown } {
  return Boolean(v && typeof v === "object" && typeof (v as any).vendor === "string" && typeof (v as any).token === "string")
}

// ---------------------------------------------------------------------------
// Intake attach — partner-applications intakes create/link an engine case
// AFTER their own insert succeeds. Failure-isolated by construction: every
// failure returns null and the intake response is never affected.
// Type mapping: seller intake (seller→business_seller, brand→business_seller,
// manufacturer→manufacturer), pharmacy→pharmacy, vet→veterinarian,
// grooming lead_only→groomer, grooming franchise→franchise.
// ---------------------------------------------------------------------------
export function engineTypeForIntake(kind: string, partnerType?: string | null): string | null {
  if (kind === "seller") {
    if (partnerType === "manufacturer") return "manufacturer"
    if (partnerType === "seller" || partnerType === "brand") return "business_seller"
    return "business_seller"
  }
  if (kind === "pharmacy") return "pharmacy"
  if (kind === "vet") return "veterinarian"
  if (kind === "grooming" || kind === "groomer") return partnerType === "franchise" ? "franchise" : "groomer"
  return null
}

export async function attachIntakeCase(input: {
  kind: string
  applicationId: string
  email: string
  partnerType?: string | null
  metadata?: Record<string, unknown>
}): Promise<string | null> {
  try {
    if (!engineHas("createOnboardingCase")) return null
    const type = engineTypeForIntake(input.kind, input.partnerType)
    if (!type || !input.email) return null
    // Dedupe: an earlier intake for the same application already attached.
    if (engineHas("listCases")) {
      try {
        // E1's ListCasesFilter has no email field — scan the tenant's
        // recent cases and match on the intake metadata stamp.
        const listed: any = await fn("listCases")({ limit: 500 })
        const rows: any[] = Array.isArray(listed) ? listed : (listed?.cases ?? listed?.rows ?? [])
        const dupe = rows.map(normalizeCase).find((c) => (c.metadata as any)?.applicationId === input.applicationId && (c.metadata as any)?.source === "partner_intake")
        if (dupe) return dupe.id
      } catch { /* dedupe is best-effort */ }
    }
    const created = await fn("createOnboardingCase")({
      type,
      email: input.email,
      metadata: { source: "partner_intake", applicationKind: input.kind, applicationId: input.applicationId, partnerType: input.partnerType ?? null, ...(input.metadata ?? {}) },
    })
    const caseId = createdId(created)
    if (!caseId) return null
    if (engineHas("classifyCase")) await fn("classifyCase")(caseId, type).catch(() => {})
    else if (engineHas("transitionCase")) await fn("transitionCase")(caseId, "CLASSIFIED", { actor: "partner_intake" }).catch(() => {})
    return caseId
  } catch {
    return null
  }
}
