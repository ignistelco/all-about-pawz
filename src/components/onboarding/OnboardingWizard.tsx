"use client"

// The applicant's application — one question per screen, the way
// booking and checkout flows work everywhere: "Step N of M", where M is
// the count for THIS applicant's path only, Next and Back, and the count
// updates honestly when an answer calls a conditional question into the
// sequence (it joins as its own step) or a repeatable answer expands
// (per-state rows and added entries are their own steps; uploads are
// their own steps too). The server computes the case's step plan (its
// type's questions, in order) and this component renders exactly that
// plan as a sequence — it never invents, substitutes, or filters
// question sets client-side.
//
// Identity happened at the door: the person arrived signed in, the case
// was born bound to their account, classified from the category page
// they came from (no type question exists in here), and its email
// confirmed by the sign-in itself. Legacy cases (created before the
// door) still finish their account step the original way — code +
// password — inside the same sequence.

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import {
  AlertTriangle, ArrowLeft, ArrowRight, Check, CheckCircle2, Flag, Loader2,
  Mail, PartyPopper, Send,
} from "lucide-react"
import { QuestionField, RepeatableRowField, repeatableRowComplete } from "./QuestionField"
import {
  api, APPLICANT_TYPES, isVendorHosted, portalLinkFor,
  type ApiStep, type OnboardingCase, type OnboardingQuestion,
} from "./types"

interface CasePayload {
  case?: OnboardingCase
  steps?: ApiStep[]
  answersNeeded?: string[]
  needsInfo?: { message?: string | null; flaggedQuestions?: string[] } | null
  verification?: { emailVerified: boolean; phoneVerified: boolean; phonePendingVendor: boolean }
  vetPath?: "full" | "referral" | "mixed"
  vetPathEvaluated?: boolean
}

// Applicant-facing section names (kickers + the review summary). The
// engine's own step names include internal vocabulary and never render.
export const STEP_COPY: Record<string, { title: string; blurb: string }> = {
  G0: { title: "Where you're based", blurb: "Your country of residence — it decides which rules apply to your account." },
  AUTH: { title: "Create your account", blurb: "Confirm your email with the code we sent you, and set your password. The rest of your application unlocks as soon as your account is verified." },
  G3: { title: "Verify your identity", blurb: "Confirm who you are. Anything sensitive is collected by our verification provider on its own secure page — never typed into this site." },
  G4: { title: "Your business details", blurb: "Tell us about the business behind this application." },
  G5: { title: "Safety and eligibility checks", blurb: "A few confirmations we need before we can work together." },
  G6: { title: "Your credentials", blurb: "Your licenses, certifications, and professional details." },
  G7: { title: "Your insurance", blurb: "Your coverage details and documents." },
  G8: { title: "Background check", blurb: "Your consent and details for a background check." },
  G9: { title: "Tax details", blurb: "Your tax information, collected securely." },
  G10: { title: "How you'll get paid", blurb: "Your payout details, collected securely." },
  G11: { title: "Agreements", blurb: "Review and sign the agreements for your account." },
  G12: { title: "Training", blurb: "Short training and knowledge checks to get you ready." },
  G13: { title: "Final details", blurb: "Anything else our review team needs to see." },
  G14: { title: "Getting started", blurb: "Your listing and setup details." },
  REVIEW: { title: "Review and submit", blurb: "Check everything over, then send your application to our team." },
}

// The account section for a door-born case: the account already exists
// and its email is confirmed, so the section is simply "about you".
const AUTH_LINKED_COPY = {
  title: "About you",
  blurb: "You're signed in, so your email is already confirmed. We just need your date of birth and your mobile number here.",
}

const VERIFIED_STATES = new Set([
  "ACCOUNT_VERIFIED", "IN_GATES", "READY_FOR_REVIEW", "UNDER_REVIEW",
  "NEEDS_INFO", "BLOCKED_PENDING", "APPROVED", "ACTIVE", "RESTRICTED", "SUSPENDED",
])
const TERMINAL_FORM_STATES = ["READY_FOR_REVIEW", "UNDER_REVIEW", "APPROVED", "ACTIVE", "REJECTED", "OFFBOARDED", "RESTRICTED", "SUSPENDED"]
// Answers that change the case server-side — refresh the plan after these.
const DRIVER_QUESTIONS = new Set(["U3", "U5", "U6", "U7", "V1", "GR1"])

export interface DisplayStep {
  key: string
  title: string
  blurb: string
  gates: string[]
  questions: OnboardingQuestion[]
  kind: "gate" | "auth" | "review" | "branch"
}

/** The account step's email-confirmation panel — legacy (pre-door) cases
 *  only; a door-born case's email is confirmed by its sign-in and this
 *  panel never renders for it. Exported for the rendered-copy audit. */
export function AuthEmailPanel({
  email, emailVerified, userLinked, resend, onResend,
}: {
  email?: string | null
  emailVerified: boolean
  userLinked: boolean
  resend: "idle" | "sending" | "sent" | "failed"
  onResend: () => void
}) {
  return (
    <div className="mt-5 rounded-lg bg-muted p-4">
      <p className="flex items-center gap-2 text-sm font-bold text-stone-950"><Mail className="h-4 w-4 text-orange-600" /> Confirm your email</p>
      {emailVerified ? (
        <p className="mt-1.5 flex items-center gap-2 text-sm text-green-800"><CheckCircle2 className="h-4 w-4" /> Your email is confirmed{userLinked ? " and your account is created — you're verified." : ". Now set your password below to finish creating your account."}</p>
      ) : (
        <>
          <p className="mt-1.5 text-sm leading-relaxed text-stone-700">
            We emailed a 6-digit code to <strong>{email}</strong> when you started. Enter it in the
            email question below — it confirms this address is really yours. Codes expire in 10 minutes.
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-3">
            <button type="button" onClick={onResend} disabled={resend === "sending"} className="inline-flex items-center gap-1.5 text-sm font-semibold text-stone-900 underline underline-offset-4 disabled:opacity-50">
              <Send className="h-3.5 w-3.5" /> {resend === "sending" ? "Sending…" : "Send a fresh code and link"}
            </button>
            {resend === "sent" ? <span className="text-sm text-green-800">Sent — check your inbox.</span> : null}
            {resend === "failed" ? <span className="text-sm text-red-800">That send didn&apos;t go through — please try again in a moment.</span> : null}
          </div>
        </>
      )}
    </div>
  )
}

function withCondition(q: ApiStep["questions"][number]): OnboardingQuestion {
  const out: OnboardingQuestion = {
    id: q.id,
    gate: q.gate,
    type: q.type as OnboardingQuestion["type"],
    label: q.label ?? "",
    required: q.required,
    options: q.options,
    vendor: q.vendor,
    conditionalOn: q.conditionalOn ?? null,
    allowedValues: Array.isArray(q.options) ? (q.options as string[]) : undefined,
    // Per-state license rows key off the licensed-states answer.
    repeatableFrom: /^V[234]$/.test(q.id) ? "V1" : undefined,
  }
  if (!out.condition && q.conditionalOn && q.conditionalOn.questionId) {
    out.condition = { questionId: q.conditionalOn.questionId, equals: q.conditionalOn.equals, includes: q.conditionalOn.includes }
  }
  return out
}

/** The case's plan grouped into sections (gate order; the age + account
 *  gates form the one account section). Sections frame the sequence and
 *  the review summary — they are not screens themselves. */
export function buildDisplaySteps(steps: ApiStep[]): DisplayStep[] {
  const out: DisplayStep[] = []
  const authQuestions: OnboardingQuestion[] = []
  const authGates: string[] = []
  let authAt = -1
  // When a branch step precedes the age step (the veterinarian machine:
  // entry facts → licensed states → age), the account section anchors at
  // the AGE step — never before the branch. The branch decides the path;
  // no account or age screen may render ahead of it.
  const branchIdx = steps.findIndex((s) => s.branch)
  const ageIdx = steps.findIndex((s) => s.gate === "G1")
  const authAnchorsAtAge = branchIdx >= 0 && ageIdx > branchIdx
  const pushAuth = () => {
    authAt = out.length
    out.push({ key: "AUTH", ...STEP_COPY.AUTH, gates: authGates, questions: authQuestions, kind: "auth" })
  }
  for (const s of steps) {
    // The branch-driver step (a veterinarian's licensed states) is its
    // own opening section: it is answered first, before the account
    // section, because the states decide which path the rest of the
    // application follows.
    if (s.branch) {
      out.push({
        key: "BRANCH",
        title: "Where you're licensed",
        blurb: "Telemedicine rules are set state by state, so the states you're licensed in decide how the rest of your application goes. You can come back and correct this if your licenses change.",
        gates: [s.gate],
        questions: s.questions.map(withCondition),
        kind: "branch",
      })
      continue
    }
    if (s.gate === "G1" || s.gate === "G2") {
      if (authAt === -1 && (!authAnchorsAtAge || s.gate === "G1")) pushAuth()
      authGates.push(s.gate)
      authQuestions.push(...s.questions.map(withCondition))
      continue
    }
    const copy = STEP_COPY[s.gate] ?? { title: s.name, blurb: "" }
    out.push({ key: s.gate, title: copy.title, blurb: copy.blurb, gates: [s.gate], questions: s.questions.map(withCondition), kind: "gate" })
  }
  // Safety: buffered account questions always land in a section, even
  // for a hypothetical plan whose age step never arrives.
  if (authAt === -1 && authQuestions.length > 0) pushAuth()
  out.push({ key: "REVIEW", ...STEP_COPY.REVIEW, gates: [], questions: [], kind: "review" })
  return out
}

export function conditionMet(q: OnboardingQuestion, answers: Record<string, unknown>): boolean {
  const c = q.condition
  if (!c) return true
  const v = answers[c.questionId]
  if (c.includes !== undefined) return Array.isArray(v) && v.includes(c.includes)
  if (c.truthy !== undefined) return c.truthy ? Boolean(v) && v !== "false" : !v
  if (c.equals !== undefined) return v === c.equals
  if (c.notEquals !== undefined) return v !== c.notEquals
  if (c.in !== undefined) return c.in.includes(v as never)
  return true
}

export function isAnswered(q: OnboardingQuestion, v: unknown): boolean {
  if (isVendorHosted(q)) return true // completed with the provider; never blocks the form
  // Courses, assessments and setup items complete outside this form, so
  // they never block. A "review" question is an applicant action (an
  // approval checkbox rendered right here), so it counts like any other
  // answer — the submit check requires it to be on file.
  if (q.type === "course" || q.type === "assessment" || q.type === "config") return true
  if (v === undefined || v === null || v === "") return false
  if (Array.isArray(v)) return v.length > 0
  if (typeof v === "object") return Object.keys(v as object).length > 0
  return true
}

// ---------------------------------------------------------------------------
// The sequence: EVERY QUESTION IS A STEP. Sections flatten into screens —
// one per question whose condition holds; a repeatable expands to one
// screen per row (per-state rows keyed off their driver answer; added
// entries one per row; an empty repeatable is one "add your first" screen);
// the review screen closes the sequence.
// ---------------------------------------------------------------------------
export interface SeqItem {
  key: string
  kind: "question" | "row" | "review"
  sectionKey: string
  sectionTitle: string
  gate: string
  q?: OnboardingQuestion
  rowKey?: string
  rowIndex?: number
}

function asRecordArray(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? (v as Record<string, unknown>[]) : []
}
function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.map(String) : []
}

export function buildSequence(sections: DisplayStep[], answers: Record<string, unknown>): SeqItem[] {
  const out: SeqItem[] = []
  for (const s of sections) {
    if (s.kind === "review") {
      out.push({ key: "review", kind: "review", sectionKey: s.key, sectionTitle: s.title, gate: "" })
      continue
    }
    for (const q of s.questions) {
      if (!conditionMet(q, answers)) continue
      if (q.type === "repeatable") {
        if (q.repeatableFrom) {
          const keys = asStringArray(answers[q.repeatableFrom])
          if (keys.length === 0) {
            out.push({ key: `row:${q.id}:pending`, kind: "row", sectionKey: s.key, sectionTitle: s.title, gate: q.gate, q })
          } else {
            for (const k of keys) {
              out.push({ key: `row:${q.id}:${k}`, kind: "row", sectionKey: s.key, sectionTitle: s.title, gate: q.gate, q, rowKey: k })
            }
          }
          continue
        }
        const rows = asRecordArray(answers[q.id])
        if (rows.length === 0) {
          out.push({ key: `row:${q.id}:new`, kind: "row", sectionKey: s.key, sectionTitle: s.title, gate: q.gate, q, rowIndex: -1 })
        } else {
          rows.forEach((_, i) => {
            out.push({ key: `row:${q.id}:${i}`, kind: "row", sectionKey: s.key, sectionTitle: s.title, gate: q.gate, q, rowIndex: i })
          })
        }
        continue
      }
      out.push({ key: `q:${q.id}`, kind: "question", sectionKey: s.key, sectionTitle: s.title, gate: q.gate, q })
    }
  }
  return out
}

/** Is this screen's required answer on file? */
export function itemComplete(item: SeqItem, answers: Record<string, unknown>): boolean {
  if (item.kind === "review" || !item.q) return true
  const q = item.q
  if (!q.required) return true
  if (item.kind === "row") {
    const rows = asRecordArray(answers[q.id])
    if (item.rowKey !== undefined) return repeatableRowComplete(q, rows.find((r) => r.key === item.rowKey))
    if (item.rowIndex !== undefined && item.rowIndex >= 0) return repeatableRowComplete(q, rows[item.rowIndex])
    return rows.length > 0 // the empty-state screen completes once a first entry exists
  }
  return isAnswered(q, answers[q.id])
}

const CTA = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-orange-600 px-7 text-sm font-bold text-white transition-colors hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50"
const CTA_GHOST = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-stone-900 px-6 text-sm font-bold text-stone-950 transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50"

export default function OnboardingWizard({ caseId }: { caseId: string }) {
  const [payload, setPayload] = useState<CasePayload | null>(null)
  const [answers, setAnswers] = useState<Record<string, unknown>>({})
  const [error, setError] = useState<string | null>(null)
  const [currentKey, setCurrentKey] = useState<string | null>(null)
  const [stepMissing, setStepMissing] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitMsg, setSubmitMsg] = useState<string | null>(null)
  const [resend, setResend] = useState<"idle" | "sending" | "sent" | "failed">("idle")
  const startedRef = useRef(false)
  const posRef = useRef(0)

  const load = useCallback(async () => {
    try {
      const data = await api<CasePayload>(`/api/onboarding/cases/${caseId}`)
      setPayload(data)
      const c = data.case ?? (data as unknown as OnboardingCase)
      const merged: Record<string, unknown> = { ...(c.answers ?? {}) }
      for (const g of c.gates ?? []) Object.assign(merged, g.answers ?? {})
      setAnswers(merged)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your application")
    }
  }, [caseId])

  useEffect(() => { void load() }, [load])

  const caseData: OnboardingCase | null = useMemo(() => {
    if (!payload) return null
    return payload.case ?? (payload as unknown as OnboardingCase)
  }, [payload])

  const userLinked = Boolean(caseData?.userLinked)

  const sections = useMemo(() => {
    const built = buildDisplaySteps(payload?.steps ?? [])
    if (!userLinked) return built
    return built.map((s) => (s.kind === "auth" ? { ...s, ...AUTH_LINKED_COPY } : s))
  }, [payload, userLinked])

  const sequence = useMemo(() => buildSequence(sections, answers), [sections, answers])

  const labelById = useMemo(() => {
    const m = new Map<string, string>()
    for (const s of sections) for (const q of s.questions) m.set(q.id, q.label)
    return m
  }, [sections])

  const state = String(caseData?.state ?? "DRAFT").toUpperCase()
  const verified = VERIFIED_STATES.has(state)
  const authSectionIdx = Math.max(0, sections.findIndex((s) => s.kind === "auth"))
  const sectionOrder = useCallback(
    (key: string) => sections.findIndex((s) => s.key === key),
    [sections],
  )
  // Before the account is verified, screens past the account section are
  // locked — everything later waits for the identity leg, exactly as the
  // engine's answer rules enforce server-side.
  const itemLocked = useCallback(
    (item: SeqItem) => !verified && sectionOrder(item.sectionKey) > authSectionIdx,
    [verified, sectionOrder, authSectionIdx],
  )

  const visibleOf = useCallback(
    (s: DisplayStep) => s.questions.filter((q) => conditionMet(q, answers)),
    [answers],
  )
  const missingOf = useCallback(
    (s: DisplayStep) => visibleOf(s).filter((q) => q.required && !isAnswered(q, answers[q.id])),
    [visibleOf, answers],
  )

  // Current position: tracked by screen key so an inserting conditional
  // question (or a new repeatable row) never teleports the applicant —
  // their screen stays put and the count simply grows around it.
  const idx = useMemo(() => {
    const found = currentKey ? sequence.findIndex((i) => i.key === currentKey) : -1
    if (found >= 0) return found
    return Math.min(posRef.current, Math.max(0, sequence.length - 1))
  }, [sequence, currentKey])
  const goToItem = useCallback((item: SeqItem | undefined) => {
    if (!item) return
    posRef.current = sequence.findIndex((i) => i.key === item.key)
    setCurrentKey(item.key)
    setStepMissing([])
    setSubmitMsg(null)
  }, [sequence])

  // Land on the first screen that still needs the applicant: the account
  // section first when unverified, the review team's flagged question on
  // a needs-info return, else the first incomplete screen.
  useEffect(() => {
    if (!payload || !caseData || startedRef.current || sequence.length === 0) return
    startedRef.current = true
    if (TERMINAL_FORM_STATES.includes(state)) return
    if (!verified) {
      // The branch question (licensed states) comes before the account
      // step: land there while it is unanswered, then on the account
      // section as today.
      const branchItem = sequence.find((i) => i.sectionKey === "BRANCH" && !itemComplete(i, answers))
      goToItem(branchItem ?? sequence.find((i) => i.sectionKey === "AUTH") ?? sequence[0])
      return
    }
    const needed = new Set<string>([...(payload.answersNeeded ?? []), ...(payload.needsInfo?.flaggedQuestions ?? [])])
    if (String(caseData.state).toUpperCase() === "NEEDS_INFO" && needed.size > 0) {
      const t = sequence.find((i) => i.q && needed.has(i.q.id))
      if (t) { goToItem(t); return }
    }
    const first = sequence.find((i) => i.kind !== "review" && !itemComplete(i, answers))
    goToItem(first ?? sequence[sequence.length - 1])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload])

  const commit = useCallback(async (questionId: string, value: unknown) => {
    setAnswers((prev) => ({ ...prev, [questionId]: value }))
    setSaving(true)
    try {
      const r = await api<{ results?: { questionId: string; ok: boolean; error?: string }[] }>(
        `/api/onboarding/cases/${caseId}/answers`, {
          method: "POST",
          body: JSON.stringify({ questionId, value }),
        })
      const mine = r.results?.find((x) => x.questionId === questionId)
      if (mine && !mine.ok) setNotice(mine.error ?? "That answer was not accepted — please check it and try again.")
      else {
        setNotice(null)
        if (DRIVER_QUESTIONS.has(questionId)) void load()
      }
    } catch {
      setNotice("A save didn't go through — check your connection, then edit the answer again to retry. Nothing you entered is lost on this page.")
    } finally { setSaving(false) }
  }, [caseId, load])

  const upload = useCallback(async (questionId: string, file: File): Promise<string> => {
    const form = new FormData()
    form.append("file", file)
    form.append("questionId", questionId)
    const res = await fetch(`/api/onboarding/cases/${caseId}/documents`, {
      method: "POST",
      body: form,
    })
    const data = (await res.json().catch(() => ({}))) as { evidenceRef?: string; ref?: string; error?: string }
    if (!res.ok) throw new Error(data.error || "Upload failed")
    const ref = data.evidenceRef ?? data.ref ?? "uploaded"
    setAnswers((prev) => ({ ...prev, [questionId]: ref }))
    return ref
  }, [caseId])

  const verify = useCallback(async (channel: "email" | "phone", code?: string): Promise<string> => {
    if (!code) throw new Error("Enter the 6-digit code first — we emailed it to you when you started, and a fresh one is sent whenever you save your email here.")
    await api(`/api/onboarding/cases/${caseId}/verify`, {
      method: "POST",
      body: JSON.stringify({ channel, code }),
    })
    void load()
    return "Verified — thank you."
  }, [caseId, load])

  const resendAccess = useCallback(async () => {
    setResend("sending")
    try {
      const r = await api<{ emailDelivery?: { resumeSent: boolean; otpSent: boolean } }>(
        `/api/onboarding/cases/${caseId}/resend-access`, {
          method: "POST", body: JSON.stringify({}),
        })
      setResend(r.emailDelivery && (r.emailDelivery.otpSent || r.emailDelivery.resumeSent) ? "sent" : "failed")
    } catch {
      setResend("failed")
    }
  }, [caseId])

  const flagged = useMemo(() => {
    const s = new Set<string>()
    if (String(caseData?.state ?? "").toUpperCase() === "NEEDS_INFO") {
      for (const id of payload?.answersNeeded ?? []) s.add(id)
      for (const id of payload?.needsInfo?.flaggedQuestions ?? []) s.add(id)
    }
    return s
  }, [caseData, payload])

  const gateStatusOf = useCallback((gate: string): string | undefined => {
    return caseData?.gates?.find((g) => g.gate === gate)?.status
  }, [caseData])

  const item: SeqItem | undefined = sequence[idx]
  const totalScreens = Math.max(0, sequence.length - 1) // the review screen is the close, not a numbered step

  const next = () => {
    if (!item) return
    if (item.kind !== "review" && !itemComplete(item, answers)) {
      setStepMissing([item.q?.label ?? "This question"])
      document.getElementById("ob-screen")?.scrollIntoView({ behavior: "smooth", block: "center" })
      return
    }
    const upcoming = sequence[idx + 1]
    if (!upcoming) return
    if (itemLocked(upcoming)) {
      setStepMissing([])
      setNotice(
        userLinked
          ? "Your account confirms itself once your date of birth is saved — it's in this part of your application."
          : "Your account isn't verified yet — enter the code from your email and set your password in this part of your application, and the rest unlocks.",
      )
      return
    }
    setStepMissing([])
    setNotice(null)
    goToItem(upcoming)
  }

  const back = () => {
    const prev = sequence[idx - 1]
    if (prev) {
      setStepMissing([])
      setNotice(null)
      goToItem(prev)
    }
  }

  const submitGates = async () => {
    setSubmitting(true); setSubmitMsg(null)
    try {
      await api(`/api/onboarding/cases/${caseId}/submit-gates`, { method: "POST", body: JSON.stringify({}) })
      setSubmitMsg("Submitted — your application is now with our review team.")
      await load()
    } catch (e) {
      const missing = (e as { data?: { missing?: string[] } }).data?.missing
      if (missing && missing.length > 0) {
        const labels = missing.map((id) => labelById.get(id)).filter(Boolean) as string[]
        setSubmitMsg(
          labels.length > 0
            ? `A few answers are still needed before you can submit: ${labels.join(", ")}. Jump to the step above each one to finish it.`
            : "A few answers on earlier steps are still needed before you can submit — the step list shows which ones.",
        )
      } else {
        setSubmitMsg(e instanceof Error ? e.message : "Submission didn't go through — your answers are saved; please try again.")
      }
    } finally { setSubmitting(false) }
  }

  // ---------- shell states ----------
  if (error) {
    return (
      <div className="mx-auto w-full max-w-[1100px] px-5 py-14">
        <div className="mx-auto max-w-2xl rounded-xl border border-stone-200 bg-white p-7 shadow-sm">
          <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">We couldn&apos;t open this application</h1>
          <p className="mt-3 text-sm leading-relaxed text-stone-700">
            An application opens only for the account that started it. If this is yours, make sure
            you&apos;re signed in with that same account — signing in from your partner page brings
            you straight back here. If you are, this may be a passing hiccup.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button type="button" onClick={() => { setError(null); void load() }} className={CTA}>
              Try again
            </button>
            <Link href="/partners" className={CTA_GHOST}>See the partner pages</Link>
          </div>
        </div>
      </div>
    )
  }
  if (!payload || !caseData) {
    return (
      <div className="mx-auto flex w-full max-w-[1100px] items-center gap-2 px-5 py-24 text-sm text-stone-600">
        <Loader2 className="h-5 w-5 animate-spin" /> Loading your application…
      </div>
    )
  }

  const typeLabel = APPLICANT_TYPES.find((t) => t.value === caseData.type)?.label ?? "Partner"

  // ---------- Post-submit / terminal status screen ----------
  if (TERMINAL_FORM_STATES.includes(state)) {
    const portal = portalLinkFor(caseData.type)
    return (
      <div className="mx-auto w-full max-w-[1100px] px-5 py-14">
        <div className="mx-auto max-w-2xl rounded-xl border border-stone-200 bg-white p-7 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-800">{typeLabel} application</p>
          <h1 className="mt-2 font-bar text-2xl font-semibold tracking-tight text-foreground">
            {state === "ACTIVE" ? "Your portal is ready" : state === "APPROVED" ? "Approved — we're setting up your account" : state === "REJECTED" ? "Our decision on your application" : state === "RESTRICTED" || state === "SUSPENDED" ? "Your account needs attention" : "Your application is under review"}
          </h1>
          <div className="mt-4 space-y-4">
            {state === "ACTIVE" ? (
              <>
                <p className="flex items-center gap-2 text-sm text-stone-700"><PartyPopper className="h-4 w-4 text-orange-600" /> Every step is complete and your account is active.</p>
                <Link href={portal.href} className={CTA}>{portal.label}</Link>
              </>
            ) : state === "APPROVED" ? (
              <p className="text-sm leading-relaxed text-stone-700">You&apos;re approved. We&apos;re finishing setup — we&apos;ll email you the moment your portal is ready.</p>
            ) : state === "RESTRICTED" || state === "SUSPENDED" ? (
              <p className="text-sm leading-relaxed text-stone-700">Your account is currently paused — usually because a license or insurance document has lapsed. Reply to the email we sent for the exact item to renew, and access is restored as soon as it verifies.</p>
            ) : state === "REJECTED" ? (
              <p className="text-sm leading-relaxed text-stone-700">This application was not approved. If you believe this is a mistake, reply to the decision email and our team will re-check the record.</p>
            ) : (
              <p className="text-sm leading-relaxed text-stone-700">Your application is with our review team. If anything else is needed, this page will name the exact question to fix — and we&apos;ll email you too.</p>
            )}
          </div>
          <StepStatusList steps={sections} answers={answers} gateStatusOf={gateStatusOf} conditionMet={conditionMet} isAnswered={isAnswered} />
        </div>
      </div>
    )
  }

  // ---------- the sequence ----------
  const questionSections = sections.filter((s) => s.kind !== "review")
  const totalRequired = questionSections.reduce((n, s) => n + visibleOf(s).filter((q) => q.required).length, 0)
  const totalAnswered = questionSections.reduce((n, s) => n + visibleOf(s).filter((q) => q.required && isAnswered(q, answers[q.id])).length, 0)
  const progress = totalRequired === 0 ? 0 : Math.round((totalAnswered / totalRequired) * 100)
  const onReview = item?.kind === "review"
  const rows = item?.q && item.q.type === "repeatable" ? (Array.isArray(answers[item.q.id]) ? (answers[item.q.id] as Record<string, unknown>[]) : []) : []
  const firstOfSection = item ? sequence.find((i) => i.sectionKey === item.sectionKey)?.key === item.key : false

  return (
    <div className="mx-auto w-full max-w-[1100px] px-5 py-10">
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-800">Partner application · {typeLabel}</p>
        <h1 className="mt-2 font-bar text-3xl font-semibold tracking-tight text-foreground">Your application</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-700">
          One question at a time. Answers save as you go, and you can leave and come back any time —
          sign in and your application picks up right here. Your account menu shows its status, too.
        </p>
        <div className="mt-5 max-w-2xl">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-600">
            <span>{onReview ? "Review and submit" : `Step ${idx + 1} of ${totalScreens} — ${item?.sectionTitle ?? ""}`}</span>
            <span>{progress}% of questions answered{saving ? " · saving…" : ""}</span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-neutral-200">
            <div className="h-full rounded-full bg-orange-600 transition-all" style={{ width: `${progress}%` }} />
          </div>
        </div>
      </header>

      {state === "NEEDS_INFO" ? (
        <div className="mt-6 flex max-w-4xl items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <Flag className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Our team needs a little more information.</p>
            <p>{payload.needsInfo?.message ?? "The questions highlighted in your steps are the exact ones to fix."}</p>
          </div>
        </div>
      ) : null}
      {state === "BLOCKED_PENDING" ? (
        <div className="mt-6 flex max-w-4xl items-start gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">This application is paused on one of its verification steps.</p>
            <p>A required credential could not be verified. Update the answer in your steps, or reply to our email and we&apos;ll help you clear it.</p>
          </div>
        </div>
      ) : null}

      <div className="mt-8 max-w-3xl">
        {onReview || !item ? (
          <ReviewStep
            steps={sections}
            answers={answers}
            visibleOf={visibleOf}
            missingOf={missingOf}
            goToSection={(sectionKey) => goToItem(sequence.find((i) => i.sectionKey === sectionKey && i.kind !== "review"))}
            onSubmit={submitGates}
            submitting={submitting}
            submitMsg={submitMsg}
          />
        ) : (
          <section id="ob-screen" className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-800">{item.sectionTitle}</p>

            {caseData.type === "veterinarian" && item.gate === "G6" && firstOfSection && payload.vetPathEvaluated && payload.vetPath === "referral" ? (
              <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                Based on the states you listed, telemedicine isn&apos;t open in your states yet — so your application
                continues as a referral partner, and the questions in this part are the referral ones. If your licensed
                states change, update your answer and we&apos;ll re-check.
              </div>
            ) : null}
            {caseData.type === "veterinarian" && item.gate === "G6" && firstOfSection && payload.vetPathEvaluated && payload.vetPath === "mixed" ? (
              <div className="mt-4 rounded-lg bg-muted px-4 py-3 text-sm text-stone-800">
                Some of your states are open for telemedicine and some aren&apos;t yet — you&apos;ll answer the
                telemedicine questions for the open states and the referral questions for the rest.
              </div>
            ) : null}

            <div className="mt-5">
              {item.kind === "row" && item.q ? (
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-stone-900">
                    {item.q.label}
                    {item.q.required ? <span className="text-primary"> *</span> : null}
                  </p>
                  <RepeatableRowField
                    question={item.q}
                    rows={rows}
                    rowKey={item.rowKey}
                    rowIndex={item.rowIndex}
                    isLastRow={item.rowIndex !== undefined && item.rowIndex === rows.length - 1}
                    onCommit={commit}
                  />
                </div>
              ) : item.q ? (
                <div>
                  {item.q.id === "U5" && !userLinked ? (
                    <AuthEmailPanel
                      email={caseData.email}
                      emailVerified={Boolean(payload.verification?.emailVerified)}
                      userLinked={userLinked}
                      resend={resend}
                      onResend={resendAccess}
                    />
                  ) : null}
                  {item.q.id === "U5" && userLinked && payload.verification?.emailVerified ? (
                    <div className="space-y-2">
                      <p className="text-sm font-semibold text-stone-900">{item.q.label}</p>
                      <p className="flex items-center gap-2 rounded-lg bg-muted px-4 py-3 text-sm text-stone-800">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                        <span><strong>{String(answers["U5"] ?? caseData.email ?? "")}</strong> — confirmed by your sign-in. It&apos;s the address your application updates go to.</span>
                      </p>
                    </div>
                  ) : (
                    <QuestionField
                      question={item.q}
                      value={answers[item.q.id]}
                      onCommit={commit}
                      onUpload={upload}
                      onVerify={verify}
                      gateStatus={gateStatusOf(item.q.gate)}
                      flagged={flagged.has(item.q.id)}
                      siblingValue={item.q.repeatableFrom ? answers[item.q.repeatableFrom] : undefined}
                      verified={item.q.id === "U5" ? payload?.verification?.emailVerified : item.q.id === "U6" ? payload?.verification?.phoneVerified : undefined}
                      verifyNote={item.q.id === "U6" && payload?.verification?.phonePendingVendor
                        ? "Text-message codes are being connected with our messaging provider — confirming your email fully covers your account check for now."
                        : undefined}
                    />
                  )}
                </div>
              ) : null}
            </div>
          </section>
        )}

        {notice ? <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">{notice}</p> : null}
        {stepMissing.length > 0 ? (
          <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <p className="font-semibold">Still needed on this step:</p>
            <ul className="mt-1 list-inside list-disc">
              {stepMissing.map((l) => <li key={l}>{l}</li>)}
            </ul>
          </div>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center gap-3 pb-4">
          <button type="button" onClick={back} disabled={idx === 0} className={CTA_GHOST}>
            <ArrowLeft className="h-4 w-4" /> Back
          </button>
          {!onReview ? (
            <button type="button" onClick={next} className={CTA}>
              Continue <ArrowRight className="h-4 w-4" />
            </button>
          ) : null}
          {item?.sectionKey === "AUTH" && !verified ? (
            <p className="text-sm text-stone-600">
              {userLinked
                ? "Your date of birth finishes verifying your account — the rest of your application unlocks right after."
                : "Confirm your email and set your password to unlock the rest of your application."}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  )
}

export function StepStatusList({
  steps, answers, gateStatusOf, conditionMet, isAnswered,
}: {
  steps: DisplayStep[]
  answers: Record<string, unknown>
  gateStatusOf: (gate: string) => string | undefined
  conditionMet: (q: OnboardingQuestion, a: Record<string, unknown>) => boolean
  isAnswered: (q: OnboardingQuestion, v: unknown) => boolean
}) {
  const rows = steps.filter((s) => s.kind !== "review")
  if (rows.length === 0) return null
  const word = (s: DisplayStep): string => {
    const statuses = s.gates.map((g) => gateStatusOf(g) ?? "")
    if (statuses.some((x) => x === "needs_info")) return "Needs another look"
    if (statuses.some((x) => x === "blocked" || x === "failed")) return "Paused"
    if (statuses.length > 0 && statuses.every((x) => ["passed", "approved", "complete", "completed", "waived", "not_applicable"].includes(x))) return "Complete"
    const vis = s.questions.filter((q) => conditionMet(q, answers))
    if (vis.some((q) => isAnswered(q, answers[q.id]))) return "In progress"
    if (statuses.some((x) => x === "pending_vendor")) return "With our verification provider"
    return "Not started"
  }
  return (
    <div className="mt-6 border-t border-stone-200 pt-5">
      <p className="text-sm font-bold text-stone-950">Your steps</p>
      <ul className="mt-2.5 space-y-1.5">
        {rows.map((s) => (
          <li key={s.key} className="flex items-center justify-between text-sm">
            <span className="text-stone-700">{s.title}</span>
            <span className="font-semibold text-stone-950">{word(s)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function ReviewStep({
  steps, answers, visibleOf, missingOf, goToSection, onSubmit, submitting, submitMsg,
}: {
  steps: DisplayStep[]
  answers: Record<string, unknown>
  visibleOf: (s: DisplayStep) => OnboardingQuestion[]
  missingOf: (s: DisplayStep) => OnboardingQuestion[]
  goToSection: (sectionKey: string) => void
  onSubmit: () => void
  submitting: boolean
  submitMsg: string | null
}) {
  const rows = steps.filter((s) => s.kind !== "review")
  const allMissing = rows.flatMap((s) => missingOf(s).map((q) => ({ label: q.label, sectionKey: s.key, stepTitle: s.title })))
  return (
    <section className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
      <h2 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Review and submit</h2>
      <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-stone-700">
        Here&apos;s where everything stands. When every part is complete, send your application and our team
        takes it from there — we&apos;ll email you if anything else is needed.
      </p>
      <ul className="mt-6 divide-y divide-stone-200 border-y border-stone-200">
        {rows.map((s) => {
          const vis = visibleOf(s).filter((q) => q.required)
          const done = vis.filter((q) => isAnswered(q, answers[q.id])).length
          const complete = missingOf(s).length === 0
          return (
            <li key={s.key} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
              <div>
                <p className="text-sm font-bold text-stone-950">{s.title}</p>
                <p className="text-xs text-stone-600">{vis.length === 0 ? "Nothing required in this part" : `${done} of ${vis.length} questions answered`}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${complete ? "bg-green-700 text-white" : "bg-stone-100 text-stone-700"}`}>
                  {complete ? <><Check className="h-3 w-3" /> Complete</> : "In progress"}
                </span>
                <button type="button" onClick={() => goToSection(s.key)} className="text-sm font-semibold text-stone-900 underline underline-offset-4">
                  {complete ? "Review" : "Finish"}
                </button>
              </div>
            </li>
          )
        })}
      </ul>
      {allMissing.length > 0 ? (
        <div className="mt-5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-semibold">Still needed before you can submit:</p>
          <ul className="mt-1 list-inside list-disc">
            {allMissing.slice(0, 12).map((m, i) => <li key={i}>{m.label} <span className="text-amber-700">({m.stepTitle})</span></li>)}
            {allMissing.length > 12 ? <li>…and {allMissing.length - 12} more</li> : null}
          </ul>
        </div>
      ) : null}
      {submitMsg ? <p className="mt-4 text-sm text-stone-700">{submitMsg}</p> : null}
      <div className="mt-6">
        <button type="button" onClick={onSubmit} disabled={submitting || allMissing.length > 0} className={CTA}>
          {submitting ? "Sending…" : "Submit for review"}
        </button>
        {allMissing.length > 0 ? (
          <p className="mt-2 text-sm text-stone-600">The submit button unlocks when every required question is answered.</p>
        ) : null}
      </div>
    </section>
  )
}
