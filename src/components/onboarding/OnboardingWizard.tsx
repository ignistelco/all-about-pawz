"use client"

// The ONE config-driven onboarding wizard. It renders whatever blocks /
// questions the engine returns for the case (E1 config via E2's API) —
// no per-type forms exist. Blocks render in spec order, grouped by gate,
// with a gate checklist sidebar, conditionals, NEEDS_INFO returns, the vet
// referral swap, and the post-submit status screen.

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { AlertTriangle, CheckCircle2, Circle, Clock, Flag, Loader2, PartyPopper, ShieldAlert } from "lucide-react"
import { QuestionField } from "./QuestionField"
import { questionsForType as libQuestionsForType } from "@/lib/onboarding/questions"
import {
  api, GATE_NAMES, isVendorHosted, portalLinkFor, readAccessToken, storeAccessToken,
  type ApplicantType, type OnboardingCase, type OnboardingGate, type OnboardingQuestion,
} from "./types"

// As-built GET /api/onboarding/cases/[id] (E2): the case carries its gates
// (answers nested per gate), questions arrive in the API shape
// ({options, vendor, conditionalOn}), plus answersNeeded + verification.
interface CasePayload {
  case?: OnboardingCase
  questions?: OnboardingQuestion[]
  answersNeeded?: string[]
  verification?: { emailVerified: boolean; phoneVerified: boolean; phonePendingVendor: boolean }
  vetPath?: "full" | "referral"
}

function blockOf(id: string): string {
  if (id.startsWith("VR")) return "VET_REFERRAL"
  if (id.startsWith("BS")) return "SELLER_BUSINESS"
  if (id.startsWith("GR")) return "GROOMER"
  if (id.startsWith("U")) return "UNIVERSAL"
  if (id.startsWith("S")) return "SELLER_INDIVIDUAL"
  if (id.startsWith("P")) return "PHARMACY"
  if (id.startsWith("V")) return "VET_FULL"
  if (id.startsWith("M")) return "MANUFACTURER"
  if (id.startsWith("F")) return "FRANCHISE"
  return ""
}

/** Normalize one question (API shape or E1 lib shape) to the UI shape. */
function normalizeQuestion(q: OnboardingQuestion, caseType?: string): OnboardingQuestion {
  const out: OnboardingQuestion = {
    ...q,
    block: q.block ?? blockOf(q.id),
    allowedValues: q.allowedValues ?? (Array.isArray(q.options) ? (q.options as string[]) : undefined),
    repeatableFrom: q.repeatableFrom ?? (/^V[234]$/.test(q.id) ? "V1" : undefined),
  }
  if (!out.condition && q.conditionalOn && q.conditionalOn.questionId) {
    out.condition = { questionId: q.conditionalOn.questionId, equals: q.conditionalOn.equals, includes: q.conditionalOn.includes }
  }
  // Groomer business block is block-conditional in E1's config (GR1 toggle).
  if (caseType === "groomer" && out.block === "SELLER_BUSINESS" && !out.condition) {
    out.condition = { questionId: "GR1", equals: true }
  }
  return out
}

const TERMINAL_FORM_STATES = ["READY_FOR_REVIEW", "UNDER_REVIEW", "APPROVED", "ACTIVE", "REJECTED", "OFFBOARDED", "RESTRICTED", "SUSPENDED"]

// Answers that drive case/gate transitions server-side — refresh after these.
const DRIVER_QUESTIONS = new Set(["U1", "U3", "U5", "U6", "U7", "V1", "GR1", "S1"])

function isAnswered(q: OnboardingQuestion, v: unknown): boolean {
  if (isVendorHosted(q)) return true // vendor completes out-of-band; never blocks the form
  if (q.type === "course" || q.type === "assessment" || q.type === "config" || q.type === "review") return true
  if (v === undefined || v === null || v === "") return false
  if (Array.isArray(v)) return v.length > 0
  if (typeof v === "object") return Object.keys(v as object).length > 0
  return true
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

// The vet swap: full V block only when at least one V1 state is
// telemedicine-eligible; referral-only (VR block) when the case reports the
// referral path or every capability is referral-only.
function vetReferral(caseData: OnboardingCase, payload: CasePayload): boolean {
  if (payload.vetPath === "referral" || caseData.vetPath === "referral") return true
  if (caseData.referralOnly === true) return true
  const caps = caseData.capabilities ?? []
  if (caps.length > 0) return caps.every((c) => c.telemedicine_eligible === false || c.status === "ACTIVE_REFERRAL_ONLY" || c.status === "REFERRAL_ONLY")
  return false
}

function gateBadge(status: string) {
  switch (status) {
    case "passed": case "approved": case "complete": case "completed":
      return <Badge className="bg-emerald-600">Passed</Badge>
    case "needs_info":
      return <Badge className="bg-amber-500 text-stone-950">Needs info</Badge>
    case "blocked": case "failed":
      return <Badge variant="destructive">Blocked</Badge>
    case "pending_vendor":
      return <Badge variant="secondary">Pending provider</Badge>
    case "in_progress": case "submitted": case "under_review":
      return <Badge variant="secondary">In progress</Badge>
    case "pending":
      return <Badge variant="outline">Not started</Badge>
    case "not_applicable":
      return <Badge variant="outline">N/A</Badge>
    case "waived":
      return <Badge variant="outline">Waived</Badge>
    default:
      return <Badge variant="outline">Not started</Badge>
  }
}

function gateIcon(status: string) {
  if (["passed", "approved", "complete", "completed"].includes(status)) return <CheckCircle2 className="h-4 w-4 text-emerald-600" />
  if (status === "needs_info") return <Flag className="h-4 w-4 text-amber-500" />
  if (status === "blocked" || status === "failed") return <ShieldAlert className="h-4 w-4 text-destructive" />
  if (status === "pending_vendor") return <Clock className="h-4 w-4 text-muted-foreground" />
  return <Circle className="h-4 w-4 text-muted-foreground" />
}

export default function OnboardingWizard({ caseId, tokenFromLink }: { caseId: string; tokenFromLink?: string | null }) {
  const router = useRouter()
  const [payload, setPayload] = useState<CasePayload | null>(null)
  const [answers, setAnswers] = useState<Record<string, unknown>>({})
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitMsg, setSubmitMsg] = useState<string | null>(null)
  const tokenRef = useRef<string | null>(null)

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

  const questions: OnboardingQuestion[] = useMemo(() => {
    if (!payload || !caseData) return []
    let raw = (payload.questions ?? []).map((q) => normalizeQuestion(q, caseData.type))
    if (raw.length === 0) {
      // E2's adapter walk returns an empty list against E1's block-name map;
      // fall back to E1's own config (same source of truth) so the journey
      // still renders. Vet path comes from case metadata when E4 records it.
      const meta = (caseData.metadata ?? {}) as Record<string, unknown>
      const vetPath = meta.vetPath === "referral" ? "referral" : "full"
      raw = (libQuestionsForType(caseData.type as ApplicantType, {
        vetPath, includeConditionalBlocks: true,
      }) as unknown as OnboardingQuestion[]).map((q) => normalizeQuestion(q, caseData.type))
    }
    if (caseData.type !== "veterinarian") return raw
    const hasVR = raw.some((q) => blockOf(q.id) === "VET_REFERRAL")
    const referral = hasVR || vetReferral(caseData, payload)
    // Swap blocks: referral → keep U + VR (V1 stays as the branch record);
    // full → keep U + V, drop VR.
    return raw.filter((q) => (referral ? blockOf(q.id) !== "VET_FULL" || q.id === "V1" : blockOf(q.id) !== "VET_REFERRAL"))
  }, [payload, caseData])

  const gates: OnboardingGate[] = caseData?.gates ?? []
  const gateByKey = useMemo(() => {
    const m = new Map<string, OnboardingGate>()
    for (const g of gates) { m.set(g.gate, g); if (g.key) m.set(g.key, g) }
    return m
  }, [gates])

  const flagged = useMemo(() => {
    const s = new Set<string>()
    for (const g of gates) if (g.status === "needs_info") (g.flaggedQuestions ?? []).forEach((id) => s.add(id))
    // As-built: the admin's per-question flags are not exposed on the case
    // GET; in NEEDS_INFO the outstanding required answers (answersNeeded)
    // are the exact questions to return to.
    if (String(caseData?.state ?? "").toUpperCase() === "NEEDS_INFO") {
      for (const id of payload?.answersNeeded ?? []) s.add(id)
    }
    return s
  }, [gates, caseData, payload])

  const visible = useMemo(() => questions.filter((q) => conditionMet(q, answers)), [questions, answers])
  const requiredVisible = visible.filter((q) => q.required)
  const answeredCount = requiredVisible.filter((q) => isAnswered(q, answers[q.id])).length
  const progress = requiredVisible.length === 0 ? 0 : Math.round((answeredCount / requiredVisible.length) * 100)
  const allRequiredAnswered = answeredCount === requiredVisible.length

  const commit = useCallback(async (questionId: string, value: unknown) => {
    setAnswers((prev) => ({ ...prev, [questionId]: value }))
    setSaving(questionId)
    try {
      const r = await api<{ results?: { questionId: string; ok: boolean; error?: string }[] }>(
        `/api/onboarding/cases/${caseId}/answers`, {
          method: "POST", token: tokenRef.current,
          body: JSON.stringify({ questionId, value }),
        })
      const mine = r.results?.find((x) => x.questionId === questionId)
      if (mine && !mine.ok) setSubmitMsg(`${questionId}: ${mine.error ?? "That answer was not accepted."}`)
      else if (DRIVER_QUESTIONS.has(questionId)) void load()
    } catch { /* answer stays local; a later commit or reload retries — surfaced below */ setSubmitMsg("A save didn't go through — check your connection and edit the answer again to retry.") }
    finally { setSaving(null) }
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
    // The documents route already stored this answer server-side (the
    // evidence ref string); mirror it locally for display only.
    setAnswers((prev) => ({ ...prev, [questionId]: ref }))
    return ref
  }, [caseId])

  const verify = useCallback(async (channel: "email" | "phone", code?: string): Promise<string> => {
    if (!code) throw new Error("Enter the 6-digit code first — it was sent when you saved your contact above.")
    await api(`/api/onboarding/cases/${caseId}/verify`, {
      method: "POST", token: tokenRef.current,
      body: JSON.stringify({ channel, code }),
    })
    void load()
    return "Verified — thank you."
  }, [caseId, load])

  const submitGates = async () => {
    setSubmitting(true); setSubmitMsg(null)
    try {
      await api(`/api/onboarding/cases/${caseId}/submit-gates`, { method: "POST", token: tokenRef.current, body: JSON.stringify({}) })
      setSubmitMsg("Submitted — your application is now under review.")
      await load()
    } catch (e) {
      const missing = (e as { data?: { missing?: string[] } }).data?.missing
      setSubmitMsg(
        missing && missing.length > 0
          ? `Still missing: ${missing.join(", ")} — scroll up, complete those answers, and submit again.`
          : e instanceof Error ? e.message : "Submission failed — your answers are saved; try again.",
      )
    } finally { setSubmitting(false) }
  }

  if (error) {
    return (
      <div className="mx-auto w-full max-w-2xl px-5 py-16">
        <Card>
          <CardHeader><CardTitle className="font-display">We couldn&apos;t open this application</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">{error}. The link from your email carries your access — open it again, or start a new application and we&apos;ll pick up where you left off.</p>
            <Button onClick={() => router.push("/onboarding")}>Back to the start</Button>
          </CardContent>
        </Card>
      </div>
    )
  }
  if (!payload || !caseData) {
    return <div className="flex items-center justify-center gap-2 py-24 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /> Loading your application…</div>
  }

  const state = String(caseData.state ?? "DRAFT").toUpperCase()
  const blockedGate = gates.find((g) => g.status === "blocked" || g.status === "failed")

  // ---------- Post-submit / terminal status screen ----------
  if (TERMINAL_FORM_STATES.includes(state)) {
    const portal = portalLinkFor(caseData.type)
    return (
      <div className="mx-auto w-full max-w-2xl px-5 py-16">
        <Card>
          <CardHeader>
            <CardTitle className="font-display text-2xl">
              {state === "ACTIVE" ? "Your portal is ready" : state === "APPROVED" ? "Approved — activation in progress" : state === "REJECTED" ? "Application decision" : state === "RESTRICTED" || state === "SUSPENDED" ? "Account status" : "Application under review"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {state === "ACTIVE" ? (
              <>
                <p className="flex items-center gap-2 text-sm"><PartyPopper className="h-4 w-4 text-primary" /> Every gate is complete and your account is active.</p>
                <Button asChild><Link href={portal.href}>{portal.label}</Link></Button>
              </>
            ) : state === "APPROVED" ? (
              <p className="text-sm leading-relaxed text-muted-foreground">You&apos;re approved. We&apos;re finishing activation — you&apos;ll get an email the moment your portal is ready.</p>
            ) : state === "RESTRICTED" || state === "SUSPENDED" ? (
              <p className="text-sm leading-relaxed text-muted-foreground">Your account is currently {state.toLowerCase()} — usually because a license or insurance document has lapsed. Reply to the email we sent for the exact item to renew, and access is restored as soon as it verifies.</p>
            ) : state === "REJECTED" ? (
              <p className="text-sm leading-relaxed text-muted-foreground">This application was not approved. If you believe this is a mistake, reply to the decision email and our team will re-check the record.</p>
            ) : (
              <p className="text-sm leading-relaxed text-muted-foreground">Your application is with our review team. If anything else is needed, this page will name the exact question to fix — and we&apos;ll email you too.</p>
            )}
            <GateChecklist gates={gates} />
          </CardContent>
        </Card>
      </div>
    )
  }

  // ---------- Group visible questions by gate, blocks in spec order ----------
  const groups: { gate: string; items: OnboardingQuestion[] }[] = []
  for (const q of visible) {
    const g = groups.find((x) => x.gate === q.gate)
    if (g) g.items.push(q)
    else groups.push({ gate: q.gate, items: [q] })
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-10">
      <header className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">All About Pawz · Partner application</p>
        <h1 className="font-display text-3xl font-bold text-stone-950 sm:text-4xl">Your application</h1>
        <p className="text-sm text-muted-foreground">Answers save as you go. You can leave and resume any time from the link in your email.</p>
      </header>

      {state === "NEEDS_INFO" ? (
        <div className="mt-5 flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <Flag className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Our team needs a little more information.</p>
            <p>The questions highlighted below are the exact ones to fix{gates.find((g) => g.message && g.status === "needs_info")?.message ? `: ${gates.find((g) => g.message && g.status === "needs_info")?.message}` : "."}</p>
          </div>
        </div>
      ) : null}
      {state === "BLOCKED_PENDING" ? (
        <div className="mt-5 flex items-start gap-3 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">This application is paused on {blockedGate ? `${blockedGate.gate} — ${GATE_NAMES[blockedGate.gate] ?? blockedGate.name ?? ""}` : "a verification gate"}.</p>
            <p>{blockedGate?.message ?? "A required credential could not be verified. Update the answer below or reply to our email and we'll help you clear it."}</p>
          </div>
        </div>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-[280px_1fr]">
        <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Progress</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              <Progress value={progress} />
              <p className="text-xs text-muted-foreground">{answeredCount} of {requiredVisible.length} required answers · {progress}%{saving ? " · saving…" : ""}</p>
            </CardContent>
          </Card>
          <GateChecklist gates={gates} />
        </aside>

        <div className="space-y-6">
          {groups.map(({ gate, items }) => {
            const g = gateByKey.get(gate)
            return (
              <Card key={gate}>
                <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
                  <CardTitle className="font-display text-xl">{`${gate} · ${GATE_NAMES[gate] ?? g?.name ?? ""}`}</CardTitle>
                  {g ? gateBadge(g.status) : null}
                </CardHeader>
                <CardContent className="space-y-6">
                  {g?.status === "needs_info" && g.message ? (
                    <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">{g.message}</p>
                  ) : null}
                  {items.map((q) => (
                    <div key={q.id} id={`q-${q.id}`}>
                      <QuestionField
                        question={q}
                        value={answers[q.id]}
                        onCommit={commit}
                        onUpload={upload}
                        onVerify={verify}
                        gateStatus={gateByKey.get(q.gate)?.status}
                        gateMessage={gateByKey.get(q.gate)?.message}
                        flagged={flagged.has(q.id)}
                        siblingValue={q.repeatableFrom ? answers[q.repeatableFrom] : undefined}
                        verified={q.id === "U5" ? payload?.verification?.emailVerified : q.id === "U6" ? payload?.verification?.phoneVerified : undefined}
                        verifyNote={q.id === "U6" && payload?.verification?.phonePendingVendor
                          ? "Text-message verification is being connected with our messaging provider — email verification fully covers your account check-in for now."
                          : undefined}
                      />
                    </div>
                  ))}
                </CardContent>
              </Card>
            )
          })}

          {submitMsg ? <p className="text-sm text-muted-foreground">{submitMsg}</p> : null}
          <div className="flex flex-wrap items-center gap-3 pb-10">
            <Button size="lg" disabled={!allRequiredAnswered || submitting} onClick={submitGates}>
              {submitting ? "Submitting…" : "Submit for review"}
            </Button>
            {!allRequiredAnswered ? (
              <p className="text-sm text-muted-foreground">Complete the remaining required answers ({requiredVisible.length - answeredCount} left) to submit.</p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}

function GateChecklist({ gates }: { gates: OnboardingGate[] }) {
  if (gates.length === 0) return null
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">Verification gates</CardTitle></CardHeader>
      <CardContent>
        <ul className="space-y-2.5">
          {gates.map((g) => (
            <li key={g.gate} className="flex items-start justify-between gap-2">
              <span className="flex items-start gap-2 text-sm">
                <span className="mt-0.5">{gateIcon(g.status)}</span>
                <span>
                  <span className="font-medium">{g.gate} · {GATE_NAMES[g.gate] ?? g.name ?? ""}</span>
                  {g.status === "needs_info" && g.message ? <span className="block text-xs text-amber-700">{g.message}</span> : null}
                </span>
              </span>
              {gateBadge(g.status)}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
