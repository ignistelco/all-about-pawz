import { NextRequest, NextResponse } from "next/server"
import { isMissingTable, partnerAppRateLimited } from "@/lib/partner-applications"
import { createDraft, loadDraft } from "@/lib/partner-wizard/groomer-draft"
import { listPartnerDocumentsSoft } from "@/lib/partner-wizard/groomer-documents"

export const dynamic = "force-dynamic"

// POST /api/partner-applications/grooming/draft — start a wizard draft.
// GET  ?id=&token= — resume a draft (steps + documents so far).

function unavailable(e: unknown) {
  console.error("[partner-applications/grooming/draft]", e)
  if (isMissingTable(e) || /column .* does not exist/i.test(e instanceof Error ? e.message : "")) {
    return NextResponse.json(
      { error: "Partner applications are not configured yet. Please contact us directly." },
      { status: 503 },
    )
  }
  return NextResponse.json({ error: "Could not continue right now. Please try again later." }, { status: 500 })
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  if (partnerAppRateLimited(ip)) {
    return NextResponse.json({ error: "Too many requests. Please try again shortly." }, { status: 429 })
  }
  const b = await req.json().catch(() => null)
  const partnerType = b?.partnerType === "franchise" ? "franchise" : "lead_only"
  try {
    const draft = await createDraft("groomer", partnerType)
    return NextResponse.json({ ok: true, id: draft.id, resumeToken: draft.resumeToken, currentStep: 1, steps: {} })
  } catch (e) {
    return unavailable(e)
  }
}

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id") || ""
  const token = req.nextUrl.searchParams.get("token") || ""
  if (!id || !token) return NextResponse.json({ error: "id and token are required." }, { status: 400 })
  try {
    const draft = await loadDraft("groomer", id, token)
    if (!draft) return NextResponse.json({ error: "Draft not found." }, { status: 404 })
    const documents = await listPartnerDocumentsSoft("groomer", id)
    return NextResponse.json({ ok: true, ...draft, documents })
  } catch (e) {
    return unavailable(e)
  }
}
