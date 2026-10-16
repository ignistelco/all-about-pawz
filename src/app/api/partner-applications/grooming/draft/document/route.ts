import { NextRequest, NextResponse } from "next/server"
import { isMissingTable, tenantId } from "@/lib/partner-applications"
import { loadDraft } from "@/lib/partner-wizard/groomer-draft"
import { PartnerDocError, uploadPartnerDocument } from "@/lib/partner-wizard/groomer-documents"

export const dynamic = "force-dynamic"

// POST /api/partner-applications/grooming/draft/document — multipart upload
// inside the wizard. Fields: id, token, step, docType, file.

const DOC_TYPES = new Set([
  "tax_id",
  "government_id",
  "resale_certificate",
  "groomer_certification",
  "insurance_certificate",
  "financials",
  "territory",
])

export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: "Invalid upload." }, { status: 400 })
  const id = String(form.get("id") || "")
  const token = String(form.get("token") || "")
  const step = Number(form.get("step"))
  const docType = String(form.get("docType") || "")
  const file = form.get("file")
  if (!id || !token || !DOC_TYPES.has(docType) || !(file instanceof File)) {
    return NextResponse.json({ error: "id, token, a valid docType and a file are required." }, { status: 400 })
  }
  try {
    const draft = await loadDraft("groomer", id, token)
    if (!draft) return NextResponse.json({ error: "Draft not found." }, { status: 404 })
    if (draft.status !== "draft") {
      return NextResponse.json({ error: "This application has already been submitted." }, { status: 409 })
    }
    const bytes = Buffer.from(await file.arrayBuffer())
    const doc = await uploadPartnerDocument({
      tenantId: tenantId(),
      kind: "groomer",
      applicationId: id,
      step: Number.isInteger(step) && step >= 1 && step <= 10 ? step : 4,
      docType,
      filename: file.name || "document",
      mimeType: file.type || null,
      bytes,
    })
    return NextResponse.json({ ok: true, document: doc })
  } catch (e) {
    if (e instanceof PartnerDocError) {
      return NextResponse.json({ error: e.message }, { status: e.status })
    }
    console.error("[partner-applications/grooming/draft/document]", e)
    if (isMissingTable(e)) {
      return NextResponse.json(
        { error: "Document uploads are not configured yet. Please contact us directly." },
        { status: 503 },
      )
    }
    return NextResponse.json({ error: "Upload failed. Please try again later." }, { status: 500 })
  }
}
