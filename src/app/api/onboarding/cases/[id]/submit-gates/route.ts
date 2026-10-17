import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import {
  EngineUnavailable,
  authorizeCase,
  caseQuestions,
  gatesForType,
  runVetEligibility,
  setGate,
  transition,
  vetBranch,
  type QuestionDef,
} from "../../../_lib"

// POST /api/onboarding/cases/[id]/submit-gates — the applicant declares
// their answers complete. The backend re-validates completeness against
// TYPE_GATES + QUESTIONS_BY_TYPE (conditionals honored; pharmacy P19–P31
// are a later phase and never block Phase 1; V31 is a platform
// determination, not an applicant answer), then:
//   ACCOUNT_VERIFIED → IN_GATES, submitted gates marked in_progress, and
//   → READY_FOR_REVIEW exactly when every gate is passed / pending_vendor /
//   fully answered by the applicant / has no applicant questions at all —
//   i.e. all APPLICANT-actionable work is done and the rest (manual gates
//   G5/G6/G7/G8) await E3's admin decision. Nothing here passes a manual
//   gate; only an admin decision can.
export const dynamic = "force-dynamic"

/** Manual-verification gates: pass only via admin decision (E3 console). */
const MANUAL_GATES = new Set(["G5", "G6", "G7", "G8"])

function conditionMet(q: QuestionDef, answers: Map<string, unknown>): boolean {
  if (!q.conditionalOn || !q.conditionalOn.questionId) return true
  const dep = answers.get(q.conditionalOn.questionId)
  if (q.conditionalOn.equals !== undefined) return dep === q.conditionalOn.equals
  if (q.conditionalOn.includes !== undefined) return Array.isArray(dep) && dep.includes(q.conditionalOn.includes)
  return dep !== undefined && dep !== null && dep !== "" && dep !== false
}

function isLaterPhaseOrPlatform(q: QuestionDef, caseType: string): boolean {
  if (caseType === "pharmacy" && /^P(\d+)$/.test(q.id)) {
    const n = parseInt(q.id.slice(1), 10)
    if (n >= 19 && n <= 31) return true // P19–P31 due-diligence survey: later phase (spec §5)
  }
  if (q.id === "V31") return true // platform determination + basis, never an applicant checkbox
  return false
}

async function ensureVetCapabilities(caseId: string, states: unknown): Promise<void> {
  if (!Array.isArray(states)) return
  const exists = await pgQuery<{ n: number }>(
    `select count(*)::int as n from information_schema.tables where table_schema='public' and table_name='capabilities'`,
  )
  if ((exists[0]?.n ?? 0) === 0) return
  for (const s of states) {
    const jurisdiction = typeof s === "string" ? s.trim().toUpperCase() : ""
    if (!/^[A-Z]{2}$/.test(jurisdiction)) continue
    await pgQuery(
      `insert into public.capabilities (case_id, capability, jurisdiction, status)
       values ($1::uuid, 'telemedicine', $2, 'UNVERIFIED') on conflict do nothing`,
      [caseId, jurisdiction],
    ).catch(() => {})
  }
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  try {
    const auth = await authorizeCase(req, id)
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
    const { kase, gates } = auth

    if (kase.state === "READY_FOR_REVIEW" || kase.state === "UNDER_REVIEW") {
      return NextResponse.json({ ok: true, alreadySubmitted: true, state: kase.state })
    }
    if (kase.state !== "ACCOUNT_VERIFIED" && kase.state !== "IN_GATES") {
      return NextResponse.json(
        { error: "Your account must be verified before you can submit. Please confirm your email address and set your password first." },
        { status: 409 },
      )
    }

    // Answers as stored on the gates.
    const answers = new Map<string, unknown>()
    for (const g of gates) for (const [k, v] of Object.entries(g.data?.answers ?? {})) answers.set(k, v)

    // Completeness is judged against the case's own step plan — the same
    // questions the applicant was served (block conditions included), so a
    // question the applicant never saw can never be "missing".
    const branch = kase.type === "veterinarian" ? await vetBranch(id).catch(() => null) : null
    const questions = caseQuestions(kase, branch).filter((q) => !isLaterPhaseOrPlatform(q, kase.type))
    const applicable = questions.filter((q) => conditionMet(q, answers))
    const missing = applicable.filter((q) => q.required && !answers.has(q.id)).map((q) => q.id)
    if (missing.length) {
      return NextResponse.json({ ok: false, error: "Some required answers are still missing.", missing }, { status: 422 })
    }

    // Vet branch seam: capabilities per licensed state exist before the
    // eligibility branch runs; E4's evaluateVetEligibility is authoritative
    // when present — intake-time legacy conversions never decide this.
    if (kase.type === "veterinarian" && answers.has("V1")) {
      const elig = await runVetEligibility(id)
      if (!elig) await ensureVetCapabilities(id, answers.get("V1"))
    }

    if (kase.state === "ACCOUNT_VERIFIED") {
      await transition(id, "IN_GATES", "Applicant submitted gates")
      kase.state = "IN_GATES"
    }

    // Mark every gate the applicant has fully answered as in_progress
    // (awaiting vendor/admin) — never passed from here.
    const typeGates = gatesForType(kase.type)
    const gateStatus = new Map(gates.map((g) => [g.key, g.status]))
    for (const gateKey of typeGates) {
      const qs = applicable.filter((q) => q.gate === gateKey)
      const status = gateStatus.get(gateKey) ?? "not_started"
      if (qs.length && qs.every((q) => answers.has(q.id) || !q.required) && status !== "passed" && status !== "pending_vendor") {
        await setGate(id, gateKey, "in_progress").catch(() => {})
        gateStatus.set(gateKey, "in_progress")
      }
    }

    // READY_FOR_REVIEW rule (exact): every required gate is passed, or
    // pending_vendor, or fully applicant-answered (awaits review), or has
    // no applicant questions (pure manual/vendor gate, e.g. G13/G14).
    const ready = typeGates.every((gateKey) => {
      const status = gateStatus.get(gateKey) ?? "not_started"
      if (status === "passed" || status === "pending_vendor" || status === "pending_manual") return true
      const qs = applicable.filter((q) => q.gate === gateKey)
      if (!qs.length) return true
      return qs.every((q) => answers.has(q.id) || !q.required)
    })

    let state = kase.state
    if (ready) {
      await transition(id, "READY_FOR_REVIEW", "All applicant-actionable gates complete; manual gates await review")
      state = "READY_FOR_REVIEW"
    }
    const manualAwaiting = typeGates.filter((g) => MANUAL_GATES.has(g) && gateStatus.get(g) !== "passed")
    return NextResponse.json({ ok: true, state, readyForReview: ready, manualGatesAwaitingReview: manualAwaiting })
  } catch (e) {
    if (e instanceof EngineUnavailable) return NextResponse.json({ error: e.message }, { status: 503 })
    console.error("[onboarding/cases/[id]/submit-gates POST]", e)
    return NextResponse.json({ error: "Could not submit right now. Please try again later." }, { status: 500 })
  }
}
