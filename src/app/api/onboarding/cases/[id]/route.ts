import { NextRequest, NextResponse } from "next/server"
import { EngineUnavailable, authorizeCase, publicCaseView, questionsForType, verificationFlags } from "../../_lib"

// GET /api/onboarding/cases/[id] — the applicant reads ONLY their own case:
// pawz-auth session email == case applicant_email, OR the applicant access
// token issued at creation (Authorization: Bearer / x-applicant-token /
// ?access_token=). Returns state + gates + the answers still needed.
export const dynamic = "force-dynamic"

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  try {
    const auth = await authorizeCase(req, id)
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
    const { kase, gates } = auth
    const answered = new Set<string>()
    for (const g of gates) for (const k of Object.keys(g.data?.answers ?? {})) answered.add(k)
    const questions = questionsForType(kase.type)
    const flags = await verificationFlags(id).catch(() => ({ emailVerified: false, phoneVerified: false, phonePendingVendor: false }))
    return NextResponse.json({
      ok: true,
      via: auth.via,
      case: publicCaseView(kase, gates),
      verification: flags,
      questions: questions.map((q) => ({
        id: q.id,
        gate: q.gate,
        type: q.type,
        label: q.label,
        required: q.required,
        options: q.options,
        vendor: q.vendor,
        conditionalOn: q.conditionalOn,
        answered: answered.has(q.id),
      })),
      answersNeeded: questions.filter((q) => q.required && !answered.has(q.id)).map((q) => q.id),
    })
  } catch (e) {
    if (e instanceof EngineUnavailable) return NextResponse.json({ error: e.message }, { status: 503 })
    console.error("[onboarding/cases/[id] GET]", e)
    return NextResponse.json({ error: "Could not load your application right now." }, { status: 500 })
  }
}
