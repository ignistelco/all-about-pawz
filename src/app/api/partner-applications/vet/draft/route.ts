import { NextRequest, NextResponse } from "next/server"
import { partnerAppRateLimited, str } from "@/lib/partner-applications"
import { createDraft, loadDraft, saveStep, WizardSchemaMissing } from "@/lib/partner-wizard/vet-draft"

// /api/partner-applications/vet/draft — wizard draft lifecycle.
// POST create (first persisted save, step 2 identity known) · GET load
// by id+resume token · PATCH save one step. While migration 20261119/
// 20261120 is unapplied: honest 503, never a faked draft.
export const dynamic = "force-dynamic"
const schema503 = () => NextResponse.json({ error: "Wizard drafts are not configured yet (database migration pending). Your entries stay on this page — please try again later.", code: "WIZARD_SCHEMA_MISSING" }, { status: 503 })
function guard(e: unknown) { if (e instanceof WizardSchemaMissing) return schema503(); console.error("[vet/draft]", e); return NextResponse.json({ error: "Draft could not be saved right now." }, { status: 500 }) }

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  if (partnerAppRateLimited(ip)) return NextResponse.json({ error: "Too many requests. Please try again shortly." }, { status: 429 })
  const b = await req.json().catch(() => null); if (!b) return NextResponse.json({ error: "Invalid request" }, { status: 400 })
  const partnerType = b.partnerType === "telemedicine" ? "telemedicine" : "lead_only"
  const practiceName = str(b.practiceName, 160), contactName = str(b.contactName, 120), email = str(b.email, 200)
  if (!practiceName || !contactName || !email) return NextResponse.json({ error: "Practice name, contact name and email are needed to start a saved draft." }, { status: 400 })
  try {
    const d = await createDraft({ partnerType, practiceName, contactName, email, steps: (b.steps ?? {}) as any, currentStep: Number(b.currentStep ?? 2) })
    return NextResponse.json({ ok: true, id: d.id, resumeToken: d.resumeToken, currentStep: d.currentStep, steps: d.steps })
  } catch (e) { return guard(e) }
}
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id") ?? ""; const token = req.nextUrl.searchParams.get("token") ?? ""
  try { const d = await loadDraft(id, token); if (!d) return NextResponse.json({ error: "Draft not found or already submitted." }, { status: 404 })
    return NextResponse.json({ ok: true, id: d.id, currentStep: d.currentStep, steps: d.steps, partnerType: d.partnerType }) }
  catch (e) { return guard(e) }
}
export async function PATCH(req: NextRequest) {
  const b = await req.json().catch(() => null); if (!b?.id || !b?.resumeToken) return NextResponse.json({ error: "Draft id and resume token are required." }, { status: 400 })
  try { const d = await loadDraft(String(b.id), String(b.resumeToken)); if (!d) return NextResponse.json({ error: "Draft not found or already submitted." }, { status: 404 })
    const step = Number(b.step); if (!(step >= 1 && step <= 10)) return NextResponse.json({ error: "Invalid step." }, { status: 400 })
    const saved = await saveStep(d, step, (b.data ?? {}) as Record<string, unknown>)
    return NextResponse.json({ ok: true, id: saved.id, currentStep: saved.currentStep, steps: saved.steps }) }
  catch (e) { return guard(e) }
}
