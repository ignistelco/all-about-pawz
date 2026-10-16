import { NextRequest, NextResponse } from "next/server"
import { loadDraft, WizardSchemaMissing } from "@/lib/partner-wizard/vet-draft"
import { listPartnerDocuments, uploadPartnerDocument, AttachmentError } from "@/lib/partner-wizard/vet-documents"

// /api/partner-applications/vet/draft/documents — wizard uploads
// (steps 4–6) via the partner document pipeline (application_kind 'vet',
// application_id = draft id until finalize repoints to the final row).
// POST multipart {id, resumeToken, documentType, wizardStep, file} ·
// GET ?id&token lists the draft's documents. Honest 503 on unapplied
// migration / unconfigured storage.
export const dynamic = "force-dynamic"
const DOC_TYPES = new Set(["tax_id_document", "government_id", "license_document", "insurance_document", "certification_document"])
export async function POST(req: NextRequest) {
  try {
    const form = await req.formData()
    const id = String(form.get("id") ?? ""), token = String(form.get("resumeToken") ?? "")
    const documentType = String(form.get("documentType") ?? ""), wizardStep = Number(form.get("wizardStep") ?? 0)
    const file = form.get("file")
    if (!DOC_TYPES.has(documentType)) return NextResponse.json({ error: "Unknown document type." }, { status: 400 })
    if (!(file instanceof File)) return NextResponse.json({ error: "A file is required." }, { status: 400 })
    const draft = await loadDraft(id, token); if (!draft) return NextResponse.json({ error: "Draft not found or already submitted." }, { status: 404 })
    const bytes = new Uint8Array(await file.arrayBuffer())
    const doc = await uploadPartnerDocument({ applicationKind: "vet", applicationId: draft.id, documentType, wizardStep, filename: file.name, declaredMime: file.type || null, bytes })
    return NextResponse.json({ ok: true, document: doc })
  } catch (e) {
    if (e instanceof WizardSchemaMissing) return NextResponse.json({ error: "Document uploads are not configured yet (database migration pending).", code: "WIZARD_SCHEMA_MISSING" }, { status: 503 })
    if (e instanceof AttachmentError) return NextResponse.json({ error: e.message }, { status: e.status })
    console.error("[vet/draft/documents POST]", e); return NextResponse.json({ error: "Upload failed." }, { status: 500 })
  }
}
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id") ?? "", token = req.nextUrl.searchParams.get("token") ?? ""
  try { const draft = await loadDraft(id, token); if (!draft) return NextResponse.json({ error: "Draft not found." }, { status: 404 })
    return NextResponse.json({ ok: true, documents: await listPartnerDocuments("vet", draft.id) }) }
  catch (e) { if (e instanceof WizardSchemaMissing) return NextResponse.json({ error: "Documents are not configured yet.", code: "WIZARD_SCHEMA_MISSING" }, { status: 503 }); console.error("[vet/draft/documents GET]", e); return NextResponse.json({ error: "Could not load documents." }, { status: 500 }) }
}
