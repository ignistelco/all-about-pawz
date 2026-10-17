import { NextRequest, NextResponse } from "next/server"
import { isMissingTable } from "@/lib/partner-applications"
import { loadDraft, saveStep } from "@/lib/partner-wizard/groomer-draft"
import { finalizeGroomerDraft } from "@/lib/partner-wizard/groomer"
import { attachIntakeCase } from "@/app/api/onboarding/_lib"

export const dynamic = "force-dynamic"

// POST /api/partner-applications/grooming/draft/finalize — step 10 submit.
// Body: { id, token, payload } — payload is the step-10 placement
// declaration, saved first, then the draft finalizes (follow-up fires
// once, inside finalizeGroomerDraft, guarded on the draft→submitted flip).

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null)
  const id = typeof b?.id === "string" ? b.id : ""
  const token = typeof b?.token === "string" ? b.token : ""
  if (!id || !token) return NextResponse.json({ error: "id and token are required." }, { status: 400 })
  try {
    const draft = await loadDraft("groomer", id, token)
    if (!draft) return NextResponse.json({ error: "Draft not found." }, { status: 404 })
    if (draft.status !== "draft") {
      return NextResponse.json({ ok: true, alreadySubmitted: true })
    }
    if (b?.payload && typeof b.payload === "object") {
      await saveStep("groomer", id, token, 10, b.payload as Record<string, unknown>)
    }
    const result = await finalizeGroomerDraft(id)
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
    // Onboarding engine: the draft FINALIZE is the grooming submit point —
    // finalizeGroomerDraft validated the packet and flipped draft→submitted
    // exactly once, so the case attaches here (never at draft create/step),
    // and only on the real flip. partner_type 'franchise' maps to engine
    // type 'franchise', not 'groomer'. Failure-isolated.
    let onboardingCaseId: string | null = null
    if (!result.alreadySubmitted) {
      const submitted = await loadDraft("groomer", id, token).catch(() => null)
      const email = submitted?.steps?.["3"]?.email
      if (typeof email === "string" && email) {
        onboardingCaseId = await attachIntakeCase({
          kind: "grooming",
          applicationId: id,
          email,
          partnerType: submitted?.partnerType ?? null,
        })
      }
    }
    return NextResponse.json({ ok: true, alreadySubmitted: result.alreadySubmitted, ...(onboardingCaseId ? { onboardingCaseId } : {}) })
  } catch (e) {
    console.error("[partner-applications/grooming/draft/finalize]", e)
    if (isMissingTable(e)) {
      return NextResponse.json(
        { error: "Partner applications are not configured yet. Please contact us directly." },
        { status: 503 },
      )
    }
    return NextResponse.json({ error: "Could not submit right now. Please try again later." }, { status: 500 })
  }
}
