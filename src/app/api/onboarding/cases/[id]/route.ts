import { NextRequest, NextResponse } from "next/server"
import { EngineUnavailable, authorizeCase, caseQuestions, caseSteps, needsInfoDetail, publicCaseView, verificationFlags, vetBranch } from "../../_lib"

// GET /api/onboarding/cases/[id] — the applicant reads ONLY their own case:
// pawz-auth session email == case applicant_email, OR the applicant access
// token issued at creation (Authorization: Bearer / x-applicant-token /
// ?access_token=). Returns state + gates + the case's STEP PLAN: the
// questions for this case's type (and vet branch), grouped per gate in
// gate order, computed server-side from the case itself
// (src/lib/onboarding/steps.ts). The client renders exactly these steps —
// no other question can appear on this case's application.
export const dynamic = "force-dynamic"

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  try {
    const auth = await authorizeCase(req, id)
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
    const { kase, gates } = auth
    const answered = new Set<string>()
    for (const g of gates) for (const k of Object.keys(g.data?.answers ?? {})) answered.add(k)
    const flags = await verificationFlags(id).catch(() => ({ emailVerified: false, phoneVerified: false, phonePendingVendor: false }))
    // Vet branch (E4 getVetPath + capabilities rows): which of the vet
    // path's blocks this case follows. The plan below already reflects it —
    // the fields are returned so the UI can explain the branch in plain
    // language. NEEDS_INFO detail (reviewer message + flagged questions)
    // returns the applicant to the exact outstanding questions.
    const branch = kase.type === "veterinarian" ? await vetBranch(id).catch(() => null) : null
    // NEEDS_INFO is computed BEFORE the steps: a question the reviewer
    // flagged is exempt from the session-fact filter — a flagged name or
    // email must stay visible and repairable even on a bound case.
    const needsInfo = await needsInfoDetail(id, kase, gates).catch(() => null)
    const steps = caseSteps(kase, branch, answered, {
      exemptIds: new Set(needsInfo?.flaggedQuestions ?? []),
    })
    const questions = caseQuestions(kase, branch)
    const caseView = {
      ...publicCaseView(kase, gates),
      ...(branch ? { vetPath: branch.vetPath, capabilities: branch.capabilities } : {}),
      ...(needsInfo ? { needsInfo } : {}),
    }
    return NextResponse.json({
      ok: true,
      via: auth.via,
      case: caseView,
      ...(branch ? { vetPath: branch.vetPath, vetPathEvaluated: branch.evaluated, vetPathStates: branch.states, capabilities: branch.capabilities } : {}),
      ...(needsInfo ? { needsInfo } : {}),
      verification: flags,
      steps,
      answersNeeded: questions.filter((q) => q.required && !answered.has(q.id)).map((q) => q.id),
    })
  } catch (e) {
    if (e instanceof EngineUnavailable) return NextResponse.json({ error: e.message }, { status: 503 })
    console.error("[onboarding/cases/[id] GET]", e)
    return NextResponse.json({ error: "Could not load your application right now." }, { status: 500 })
  }
}
