"use client"

// The applicant's stepped application. The server computes this case's own
// step plan (its type's questions, grouped per verification step, in order)
// and this component renders exactly those steps — it never invents,
// substitutes, or filters question sets client-side.
//
// Flow (the standard stepped process):
//   1. Your application type (confirm what you picked + a few basics)
//   2. Create your account (confirm your email with the code we emailed,
//      set your password — the remaining steps unlock only once the
//      account is verified)
//   3+. Your path's own steps, in order, then Review and submit.
// Conditional questions appear inside their step when their trigger answer
// lands; the veterinarian branch (telemedicine vs referral partner) is
// decided by the licensed-states answer inside the flow and the steps
// re-plan around it. Every visible string is written for the applicant —
// no internal codes, step keys, or system values are ever rendered.

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  AlertTriangle, ArrowLeft, ArrowRight, Check, CheckCircle2, Flag, Loader2,
  Lock, Mail, PartyPopper, Send,
} from "lucide-react"
import { QuestionField } from "./QuestionField"
import {
  api, APPLICANT_TYPES, isVendorHosted, portalLinkFor, readAccessToken, storeAccessToken,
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

// Applicant-facing title + one-line explanation per step. (The engine's own
// step names include internal vocabulary and are never rendered.)
export const STEP_COPY: Record<string, { title: string; blurb: string }> = {
  G0: { title: "Your application type", blurb: "Confirm how you're joining us, and a couple of basics." },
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
  kind: "gate" | "auth" | "review"
}

/** The account step's email-confirmation panel (exported for the rendered
 *  copy audit — scripts/onboarding-walkthrough.ts). */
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
    <div className="mt-5 rounded-lg bg-[#f4f2ea] p-4">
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

export function buildDisplaySteps(steps: ApiStep[]): DisplayStep[] {
  const out: DisplayStep[] = []
  const authQuestions: OnboardingQuestion[] = []
  let authAt = -1
  for (const s of steps) {
    if (s.gate === "G1" || s.gate === "G2") {
      if (authAt === -1) { authAt = out.length; out.push({ key: "AUTH", ...STEP_COPY.AUTH, gates: [], questions: authQuestions, kind: "auth" }) }
      out[authAt].gates.push(s.gate)
      authQuestions.push(...s.questions.map(withCondition))
      continue
    }
    const copy = STEP_COPY[s.gate] ?? { title: s.name, blurb: "" }
    out.push({ key: s.gate, title: copy.title, blurb: copy.blurb, gates: [s.gate], questions: s.questions.map(withCondition), kind: "gate" })
  }
  out.push({ key: "REVIEW", ...STEP_COPY.REVIEW, gates: [], questions: [], kind: "review" })
  return out
}

function conditionMet(q: OnboardingQuestion, answers: Record<string, unknown>): boolean {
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

function isAnswered(q: OnboardingQuestion, v: unknown): boolean {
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

const CTA = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-orange-600 px-7 text-sm font-bold text-white transition-colors hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50"
const CTA_GHOST = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-stone-900 px-6 text-sm font-bold text-stone-950 transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50"

export default function OnboardingWizard({ caseId, tokenFromLink }: { caseId: string; tokenFromLink?: string | null }) {
  const router = useRouter()
  const [payload, setPayload] = useState<CasePayload | null>(null)
  const [answers, setAnswers] = useState<Record<string, unknown>>({})
  const [error, setError] = useState<string | null>(null)
  const [stepIdx, setStepIdx] = useState(0)
  const [stepMissing, setStepMissing] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitMsg, setSubmitMsg] = useState<string | null>(null)
  const [resend, setResend] = useState<"idle" | "sending" | "sent" | "failed">("idle")
  const tokenRef = useRef<string | null>(null)
  const startedRef = useRef(false)

  const load = useCallback(async () => {
    const token = tokenFromLink ?? readAccessToken(caseId)
    tokenRef.current = token
    if (tokenFromLink) storeAccessToken(caseId, tokenFromLink)
    try {
      const data = await api<CasePayload>(`/api/onboarding/cases/${caseId}`, { token })
      setPayload(data)
      const c = data.case ?? (data as unknown as OnboardingCase)
      const merged: Record<string, unknown> = { ...(c.answers ?? {}) }
      for (const g of c.gates ?? []) Object.assign(merged, g.answers ?? {})
      setAnswers(merged)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your application")
    }
  }, [caseId, tokenFromLink])

  useEffect(() => { void load() }, [load])

  const caseData: OnboardingCase | null = useMemo(() => {
    if (!payload) return null
    return payload.case ?? (payload as unknown as OnboardingCase)
  }, [payload])

  const steps = useMemo(() => buildDisplaySteps(payload?.steps ?? []), [payload])
  const labelById = useMemo(() => {
    const m = new Map<string, string>()
    for (const s of steps) for (const q of s.questions) m.set(q.id, q.label)
    return m
  }, [steps])

  const state = String(caseData?.state ?? "DRAFT").toUpperCase()
  const verified = VERIFIED_STATES.has(state)
  const authIdx = Math.max(0, steps.findIndex((s) => s.kind === "auth"))
  const maxUnlocked = verified ? steps.length - 1 : authIdx

  const visibleOf = useCallback(
    (s: DisplayStep) => s.questions.filter((q) => conditionMet(q, answers)),
    [answers],
  )
  const missingOf = useCallback(
    (s: DisplayStep) => visibleOf(s).filter((q) => q.required && !isAnswered(q, answers[q.id])),
    [visibleOf, answers],
  )

  // Land on the first step that still needs the applicant: verification
  // first when the account isn't verified, the review team's flagged
  // questions on a needs-info return, else the first incomplete step.
  useEffect(() => {
    if (!payload || !caseData || startedRef.current || steps.length === 0) return
    startedRef.current = true
    if (TERMINAL_FORM_STATES.includes(state)) return
    if (!verified) { setStepIdx(authIdx); return }
    const needed = new Set<string>([...(payload.answersNeeded ?? []), ...(payload.needsInfo?.flaggedQuestions ?? [])])
    if (String(caseData.state).toUpperCase() === "NEEDS_INFO" && needed.size > 0) {
      const i = steps.findIndex((s) => s.questions.some((q) => needed.has(q.id)))
      if (i >= 0) { setStepIdx(i); return }
    }
    const first = steps.findIndex((s) => s.kind !== "review" && missingOf(s).length > 0)
    setStepIdx(first >= 0 ? first : steps.length - 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload])

  const commit = useCallback(async (questionId: string, value: unknown) => {
    setAnswers((prev) => ({ ...prev, [questionId]: value }))
    setSaving(true)
    try {
      const r = await api<{ results?: { questionId: string; ok: boolean; error?: string }[] }>(
        `/api/onboarding/cases/${caseId}/answers`, {
          method: "POST", token: tokenRef.current,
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
      headers: tokenRef.current ? { Authorization: `Bearer ${tokenRef.current}`, "x-applicant-token": tokenRef.current } : {},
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
      method: "POST", token: tokenRef.current,
      body: JSON.stringify({ channel, code }),
    })
    void load()
    return "Verified — thank you."
  }, [caseId, load])

  const resendAccess = useCallback(async () => {
    setResend("sending")
    try {
      const r = await api<{ applicantToken?: string; emailDelivery?: { resumeSent: boolean; otpSent: boolean } }>(
        `/api/onboarding/cases/${caseId}/resend-access`, {
          method: "POST", token: tokenRef.current, body: JSON.stringify({}),
        })
      if (r.applicantToken) {
        tokenRef.current = r.applicantToken
        storeAccessToken(caseId, r.applicantToken)
      }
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

  const goTo = (i: number) => {
    setStepMissing([])
    setSubmitMsg(null)
    setStepIdx(Math.min(Math.max(0, i), maxUnlocked))
  }

  const next = () => {
    const s = steps[stepIdx]
    if (!s) return
    if (s.kind === "auth" && !verified) {
      setStepMissing([])
      setNotice("Your account isn't verified yet — enter the code from your email and set your password above, and the rest of your application unlocks.")
      return
    }
    const missing = missingOf(s)
    if (missing.length > 0) {
      setStepMissing(missing.map((q) => q.label))
      const el = document.getElementById(`q-${missing[0].id}`)
      el?.scrollIntoView({ behavior: "smooth", block: "center" })
      return
    }
    setStepMissing([])
    setNotice(null)
    setStepIdx(Math.min(stepIdx + 1, steps.length - 1))
  }

  const submitGates = async () => {
    setSubmitting(true); setSubmitMsg(null)
    try {
      await api(`/api/onboarding/cases/${caseId}/submit-gates`, { method: "POST", token: tokenRef.current, body: JSON.stringify({}) })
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
          <h1 className="text-2xl font-black text-stone-950">We couldn&apos;t open this application</h1>
          <p className="mt-3 text-sm leading-relaxed text-stone-700">
            The secure link from your email opens your application — links work for 7 days from when they were
            sent. If yours has expired, start a new application and our team will connect it with anything
            you already sent us.
          </p>
          <button type="button" onClick={() => router.push("/onboarding")} className={`${CTA} mt-5`}>
            Back to the start
          </button>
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
          <h1 className="mt-2 text-3xl font-black text-stone-950">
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
          <StepStatusList steps={steps} answers={answers} gateStatusOf={gateStatusOf} conditionMet={conditionMet} isAnswered={isAnswered} />
        </div>
      </div>
    )
  }

  // ---------- the stepper ----------
  const step = steps[stepIdx]
  const allGateSteps = steps.filter((s) => s.kind !== "review")
  const totalRequired = allGateSteps.reduce((n, s) => n + visibleOf(s).filter((q) => q.required).length, 0)
  const totalAnswered = allGateSteps.reduce((n, s) => n + visibleOf(s).filter((q) => q.required && isAnswered(q, answers[q.id])).length, 0)
  const progress = totalRequired === 0 ? 0 : Math.round((totalAnswered / totalRequired) * 100)
  const isLast = stepIdx === steps.length - 1

  return (
    <div className="mx-auto w-full max-w-[1100px] px-5 py-10">
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-800">Partner application · {typeLabel}</p>
        <h1 className="mt-2 text-4xl font-black text-stone-950">Your application</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-700">
          Answers save as you go. You can leave and come back any time from the link in your email.
        </p>
        <div className="mt-5 max-w-2xl">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-600">
            <span>Step {stepIdx + 1} of {steps.length} — {step?.title}</span>
            <span>{progress}% of questions answered{saving ? " · saving…" : ""}</span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-stone-200">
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

      <div className="mt-8 grid gap-6 lg:grid-cols-[260px_1fr]">
        {/* Step rail */}
        <nav aria-label="Application steps" className="lg:sticky lg:top-6 lg:self-start">
          <ol className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
            {steps.map((s, i) => {
              const locked = i > maxUnlocked
              const complete = s.kind !== "review" && i !== stepIdx && missingOf(s).length === 0 && visibleOf(s).some((q) => q.required)
              const current = i === stepIdx
              return (
                <li key={s.key} className="shrink-0 lg:shrink">
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => goTo(i)}
                    className={`flex w-full items-center gap-2.5 rounded-full px-4 py-2.5 text-left text-sm font-semibold transition-colors ${
                      current ? "bg-stone-950 text-white" : locked ? "cursor-not-allowed text-stone-400" : "text-stone-700 hover:bg-stone-100"
                    }`}
                  >
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                      complete ? "bg-green-700 text-white" : current ? "bg-orange-600 text-white" : "bg-stone-200 text-stone-600"
                    }`}>
                      {locked ? <Lock className="h-3 w-3" /> : complete ? <Check className="h-3 w-3" /> : i + 1}
                    </span>
                    {s.title}
                  </button>
                </li>
              )
            })}
          </ol>
        </nav>

        {/* Current step */}
        <div>
          {step?.kind === "review" ? (
            <ReviewStep
              steps={steps}
              answers={answers}
              visibleOf={visibleOf}
              missingOf={missingOf}
              goTo={goTo}
              onSubmit={submitGates}
              submitting={submitting}
              submitMsg={submitMsg}
            />
          ) : step ? (
            <section className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
              <h2 className="text-2xl font-black text-stone-950">{step.title}</h2>
              <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-stone-700">{step.blurb}</p>

              {step.kind === "auth" ? (
                <AuthEmailPanel
                  email={caseData.email}
                  emailVerified={Boolean(payload.verification?.emailVerified)}
                  userLinked={Boolean(caseData.userLinked)}
                  resend={resend}
                  onResend={resendAccess}
                />
              ) : null}

              {caseData.type === "veterinarian" && step.gates.includes("G6") && payload.vetPathEvaluated && payload.vetPath === "referral" ? (
                <div className="mt-5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  Based on the states you listed, telemedicine isn&apos;t open in your states yet — so your application
                  continues as a referral partner, and the questions below are the referral ones. If your licensed
                  states change, update your answer and we&apos;ll re-check.
                </div>
              ) : null}
              {caseData.type === "veterinarian" && step.gates.includes("G6") && payload.vetPathEvaluated && payload.vetPath === "mixed" ? (
                <div className="mt-5 rounded-lg bg-[#f4f2ea] px-4 py-3 text-sm text-stone-800">
                  Some of your states are open for telemedicine and some aren&apos;t yet — you&apos;ll answer the
                  telemedicine questions for the open states and the referral questions for the rest.
                </div>
              ) : null}

              <div className="mt-6 space-y-6">
                {visibleOf(step).map((q) => (
                  <div key={q.id} id={`q-${q.id}`}>
                    {q.id === "U1" && isAnswered(q, answers[q.id]) ? (
                      <div className="space-y-2">
                        <p className="text-sm font-semibold text-stone-900">{q.label}</p>
                        <p className="rounded-lg bg-[#f4f2ea] px-4 py-3 text-sm text-stone-800">
                          You&apos;re applying as: <strong>{typeLabel}</strong>. If that&apos;s not right, start a new
                          application from the partner page instead — the questions are different for each kind of partner.
                        </p>
                      </div>
                    ) : (
                      <QuestionField
                        question={q}
                        value={answers[q.id]}
                        onCommit={commit}
                        onUpload={upload}
                        onVerify={verify}
                        gateStatus={gateStatusOf(q.gate)}
                        flagged={flagged.has(q.id)}
                        siblingValue={q.repeatableFrom ? answers[q.repeatableFrom] : undefined}
                        verified={q.id === "U5" ? payload?.verification?.emailVerified : q.id === "U6" ? payload?.verification?.phoneVerified : undefined}
                        verifyNote={q.id === "U6" && payload?.verification?.phonePendingVendor
                          ? "Text-message codes are being connected with our messaging provider — confirming your email fully covers your account check for now."
                          : undefined}
                      />
                    )}
                  </div>
                ))}
                {visibleOf(step).length === 0 ? (
                  <p className="text-sm text-stone-600">Nothing is needed on this step right now — it fills in if an earlier answer calls for it. You can continue.</p>
                ) : null}
              </div>
            </section>
          ) : null}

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
            <button type="button" onClick={() => goTo(stepIdx - 1)} disabled={stepIdx === 0} className={CTA_GHOST}>
              <ArrowLeft className="h-4 w-4" /> Back
            </button>
            {!isLast ? (
              <button type="button" onClick={next} className={CTA}>
                Continue <ArrowRight className="h-4 w-4" />
              </button>
            ) : null}
            {step?.kind === "auth" && !verified ? (
              <p className="text-sm text-stone-600">Confirm your email and set your password to unlock the rest of your application.</p>
            ) : null}
          </div>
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
  steps, answers, visibleOf, missingOf, goTo, onSubmit, submitting, submitMsg,
}: {
  steps: DisplayStep[]
  answers: Record<string, unknown>
  visibleOf: (s: DisplayStep) => OnboardingQuestion[]
  missingOf: (s: DisplayStep) => OnboardingQuestion[]
  goTo: (i: number) => void
  onSubmit: () => void
  submitting: boolean
  submitMsg: string | null
}) {
  const rows = steps.filter((s) => s.kind !== "review")
  const allMissing = rows.flatMap((s, i) => missingOf(s).map((q) => ({ label: q.label, stepIdx: steps.indexOf(s), stepTitle: s.title })))
  return (
    <section className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
      <h2 className="text-2xl font-black text-stone-950">Review and submit</h2>
      <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-stone-700">
        Here&apos;s where everything stands. When every step is complete, send your application and our team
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
                <p className="text-xs text-stone-600">{vis.length === 0 ? "Nothing required on this step" : `${done} of ${vis.length} questions answered`}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${complete ? "bg-green-700 text-white" : "bg-stone-100 text-stone-700"}`}>
                  {complete ? <><Check className="h-3 w-3" /> Complete</> : "In progress"}
                </span>
                <button type="button" onClick={() => goTo(steps.indexOf(s))} className="text-sm font-semibold text-stone-900 underline underline-offset-4">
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
