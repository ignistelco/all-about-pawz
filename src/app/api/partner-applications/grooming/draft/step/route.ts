import { NextRequest, NextResponse } from "next/server"
import { isMissingTable } from "@/lib/partner-applications"
import { loadDraft, saveStep } from "@/lib/partner-wizard/groomer-draft"

export const dynamic = "force-dynamic"

// POST /api/partner-applications/grooming/draft/step — save one wizard step.
// Body: { id, token, step, payload }

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null)
  const id = typeof b?.id === "string" ? b.id : ""
  const token = typeof b?.token === "string" ? b.token : ""
  const step = Number(b?.step)
  const payload = b?.payload && typeof b.payload === "object" ? (b.payload as Record<string, unknown>) : null
  if (!id || !token || !Number.isInteger(step) || step < 1 || step > 10 || !payload) {
    return NextResponse.json({ error: "id, token, step (1–10) and payload are required." }, { status: 400 })
  }
  try {
    const existing = await loadDraft("groomer", id, token)
    if (!existing) return NextResponse.json({ error: "Draft not found." }, { status: 404 })
    if (existing.status !== "draft") {
      return NextResponse.json({ error: "This application has already been submitted." }, { status: 409 })
    }
    const saved = await saveStep("groomer", id, token, step, payload)
    if (!saved) return NextResponse.json({ error: "Draft not found." }, { status: 404 })
    return NextResponse.json({ ok: true, currentStep: saved.currentStep, steps: saved.steps })
  } catch (e) {
    console.error("[partner-applications/grooming/draft/step]", e)
    if (isMissingTable(e)) {
      return NextResponse.json(
        { error: "Partner applications are not configured yet. Please contact us directly." },
        { status: 503 },
      )
    }
    return NextResponse.json({ error: "Could not save right now. Please try again later." }, { status: 500 })
  }
}
