// Applicant UI contract types — mirror the engine contract in
// src/lib/onboarding/questions.ts + gates-config.ts (E1) and the applicant
// API (E2). Kept structural so the UI compiles against the contract even
// while E1/E2 land in parallel; field names follow the briefed contract:
// question: {id, block, label, type, allowedValues?, required, gate,
//           condition?, vendorHosted?}

export type ApplicantType =
  | "individual_seller"
  | "business_seller"
  | "groomer"
  | "pharmacy"
  | "veterinarian"
  | "manufacturer"
  | "franchise"

export const APPLICANT_TYPES: { value: ApplicantType; label: string; blurb: string }[] = [
  { value: "individual_seller", label: "Individual seller", blurb: "Sell on the marketplace as a sole proprietor." },
  { value: "business_seller", label: "Business seller", blurb: "Sell on the marketplace through your registered business." },
  { value: "groomer", label: "Groomer", blurb: "Offer grooming services and receive bookings and leads." },
  { value: "pharmacy", label: "Pharmacy", blurb: "Partner pharmacy — fulfillment and prescription services." },
  { value: "veterinarian", label: "Veterinarian", blurb: "Telemedicine and referral partner, licensed per state." },
  { value: "manufacturer", label: "Manufacturer / supplier", blurb: "Supply products to the marketplace with verified compliance." },
  { value: "franchise", label: "Leashed software partner", blurb: "Run your grooming business on Leashed — the software platform, with your own tenant, team, and customers." },
]

export type AnswerType =
  | "select" | "multi-select" | "text" | "number" | "currency" | "percent"
  | "date" | "email" | "phone" | "password" | "address" | "url" | "file"
  | "checkbox" | "toggle" | "e-sign" | "repeatable" | "schedule"
  | "review" | "config" | "trigger" | "course" | "assessment" | "form"
  | "ssn_or_ein" | "ein" | "dea" | "ncpdp" | "routing_number"
  | "bank_account" | "camera" | "domain"

export interface QuestionCondition {
  questionId: string
  equals?: unknown
  notEquals?: unknown
  in?: unknown[]
  includes?: unknown
  truthy?: boolean
}

export interface RepeatableField {
  id: string
  label: string
  type: AnswerType
  allowedValues?: string[]
  required?: boolean
}

export interface OnboardingQuestion {
  id: string
  block?: string
  /** As-built API (E2) field names: options / vendor / conditionalOn. */
  options?: unknown
  vendor?: boolean
  conditionalOn?: { questionId: string; equals?: unknown; includes?: unknown } | null
  valueSet?: string
  label: string
  type: AnswerType
  allowedValues?: string[]
  required?: boolean
  gate: string
  condition?: QuestionCondition
  vendorHosted?: boolean
  helpText?: string
  // Repeatable rows: explicit sub-fields, or one row per value of a sibling
  // multi-select (e.g. V2–V4 keyed off V1's selected states).
  fields?: RepeatableField[]
  repeatableFrom?: string
  rowLabel?: string
}

export interface OnboardingGate {
  gate: string // e.g. "G3"
  key?: string
  name?: string
  status: string // pending | in_progress | pending_vendor | needs_info | blocked | failed | passed | waived | not_applicable
  message?: string | null
  flaggedQuestions?: string[]
  evidenceRef?: string | null
  answers?: Record<string, unknown>
}

export interface VetCapability {
  jurisdiction?: string
  state?: string
  status?: string
  telemedicine_eligible?: boolean
}

export interface OnboardingCase {
  id: string
  type: ApplicantType
  state: string // case state machine value, e.g. IN_GATES, NEEDS_INFO, ACTIVE
  email?: string
  blocks?: string[]
  gates?: OnboardingGate[]
  answers?: Record<string, unknown>
  capabilities?: VetCapability[]
  vetPath?: "full" | "referral"
  referralOnly?: boolean
  metadata?: Record<string, unknown>
  [key: string]: unknown
}

export interface CreateCaseResponse {
  id?: string
  type?: string
  state?: string
  /** True when the door resumed the person's in-flight application for
   *  this path instead of starting a new one. */
  resumed?: boolean
  /** Delivery result of the door's one email (the resume link). */
  emailDelivery?: { resumeSent: boolean }
}

/** One step of the case's server-computed plan (GET /cases/[id] `steps`). */
export interface ApiStep {
  gate: string
  name: string
  /** The veterinarian branch-driver step (the licensed-states question
   *  that routes the case) — rendered as its own opening section. */
  branch?: boolean
  /** The step holding the case's current question-flow state. */
  current?: boolean
  questions: (OnboardingQuestion & { answered?: boolean })[]
}

/** Gate names from E1's gates-config GATE_DEFS (the API returns keys only). */
export const GATE_NAMES: Record<string, string> = {
  G0: "Classify", G1: "Age", G2: "Account and contact", G3: "Identity",
  G4: "Entity", G5: "Sanctions, PEP, adverse media", G6: "Professional credentials",
  G7: "Insurance", G8: "Background check", G9: "Tax identity", G10: "Payout account",
  G11: "Agreements and policy acceptance", G12: "Training and assessment",
  G13: "Risk scoring and review", G14: "Activation",
}

// Answer types that MUST go through a vendor hosted field — the platform
// never renders raw inputs for these (spec §7).
export const VENDOR_HOSTED_TYPES: AnswerType[] = ["ssn_or_ein", "routing_number", "bank_account", "camera"]

export function isVendorHosted(q: OnboardingQuestion): boolean {
  return q.vendor === true || q.vendorHosted === true || VENDOR_HOSTED_TYPES.includes(q.type)
}

export const US_STATES = [
  "AL","AK","AZ","AR","CA","CO","CT","DE","DC","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME",
  "MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI",
  "SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY",
]

export const COUNTRIES = ["US", "CA", "MX", "GB", "AU", "Other"]

export function allowedOptions(q: OnboardingQuestion): string[] {
  if (Array.isArray(q.options) && q.options.length > 0 && q.options.every((o) => typeof o === "string")) return q.options as string[]
  if (q.allowedValues && q.allowedValues.length > 0) return q.allowedValues
  if (q.id === "U4") return COUNTRIES
  if (q.type === "select" && /state/i.test(q.label)) return US_STATES
  return q.allowedValues ?? []
}

export function optionLabel(v: string): string {
  return v.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
}

// Where an ACTIVE applicant lands, per type.
export function portalLinkFor(type: ApplicantType): { href: string; label: string } {
  switch (type) {
    case "veterinarian":
      return { href: "/vet", label: "Open your vet portal" }
    case "groomer":
      return { href: "/seller", label: "Open your partner portal" }
    case "pharmacy":
      return { href: "/seller", label: "Open your partner portal" }
    case "franchise":
      return { href: "/seller", label: "Open your Leashed console" }
    default:
      return { href: "/seller", label: "Open your seller portal" }
  }
}

export async function api<T>(path: string, init: RequestInit & { token?: string | null } = {}): Promise<T> {
  const { token, ...rest } = init
  const res = await fetch(path, {
    ...rest,
    headers: {
      "Content-Type": "application/json",
      // The session cookie is the door's credential and rides along
      // automatically. The token header survives only so a legacy
      // (pre-door) caller still holding one keeps working against the
      // API's authorization rule — the current UI never mints or stores
      // one.
      ...(token ? { Authorization: `Bearer ${token}`, "x-applicant-token": token } : {}),
      ...(rest.headers ?? {}),
    },
  })
  const data = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) {
    const err = new Error((data as { error?: string }).error || `Request failed (${res.status})`) as Error & { data?: unknown }
    err.data = data
    throw err
  }
  return data
}
