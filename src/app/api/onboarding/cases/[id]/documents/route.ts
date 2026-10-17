import { randomUUID } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { pgQueryStrict } from "@/lib/pg"
import { tenantId } from "@/lib/partner-applications"
import { supabaseConfig, supabaseReady } from "@/lib/repo"
import { EngineUnavailable, authorizeCase, caseQuestions, setGate, storeAnswer, vetBranch } from "../../../_lib"

// POST /api/onboarding/cases/[id]/documents — evidence upload for file
// questions, mirroring the partner-applications document pipeline
// (lib/partner-wizard/documents.ts): PRIVATE `partner-documents` bucket
// via the Storage REST API with the service key, row first in
// public.partner_application_documents (application_kind 'onboarding',
// application_id = case id — the table carries no kind CHECK), row deleted
// again if the object write fails. The document id becomes the gate's
// evidence_ref and the file question's stored answer.
// Multipart fields: file, questionId (or docType), gateKey optional.
export const dynamic = "force-dynamic"

const BUCKET = "partner-documents"
const MAX_BYTES = 10 * 1024 * 1024
const ALLOWED_MIME = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
])
const ALLOWED_EXT = new Set(["pdf", "png", "jpg", "jpeg", "doc", "docx", "txt"])

function fileAllowed(file: File): boolean {
  const t = (file.type || "").toLowerCase()
  if (ALLOWED_MIME.has(t) || /^image\/(png|jpe?g)$/.test(t)) return true
  if (!t || t === "application/octet-stream") return ALLOWED_EXT.has((file.name.split(".").pop() || "").toLowerCase())
  return false
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  const form = await req.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: "Invalid upload." }, { status: 400 })
  const file = form.get("file")
  const questionId = String(form.get("questionId") || form.get("docType") || "")
  const gateKeyOverride = String(form.get("gateKey") || "")
  if (!(file instanceof File)) return NextResponse.json({ error: "A file is required." }, { status: 400 })
  if (!questionId) return NextResponse.json({ error: "questionId (or docType) is required." }, { status: 400 })
  if (file.size === 0) return NextResponse.json({ error: "The file is empty." }, { status: 400 })
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "File is too large — documents are capped at 10 MB per file." }, { status: 413 })
  if (!fileAllowed(file)) return NextResponse.json({ error: "This file type is not accepted — upload a PDF, PNG, JPG, DOC, DOCX, or TXT file." }, { status: 415 })
  if (!supabaseReady) return NextResponse.json({ error: "Document uploads are not configured yet. Nothing was recorded." }, { status: 503 })

  try {
    const auth = await authorizeCase(req, id)
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
    const { kase, gates } = auth
    const branch = kase.type === "veterinarian" ? await vetBranch(id).catch(() => null) : null
    const q = caseQuestions(kase, branch).find((x) => x.id === questionId)
    const gateKey = gateKeyOverride || q?.gate || "G3"

    const docId = randomUUID()
    const safeName = file.name.toLowerCase().replace(/[^a-z0-9.-]+/g, "-").replace(/-+/g, "-").slice(0, 80) || "document"
    const storagePath = `${tenantId()}/onboarding/${id}/${docId}-${safeName}`
    const bytes = new Uint8Array(await file.arrayBuffer())

    try {
      await pgQueryStrict(
        `INSERT INTO public.partner_application_documents
           (id, tenant_id, application_kind, application_id, doc_type, file_name, storage_path, mime_type, size_bytes)
         VALUES ($1::uuid, $2::uuid, 'onboarding', $3::uuid, $4, $5, $6, $7, $8)`,
        [docId, tenantId(), id, questionId, file.name, storagePath, file.type || null, file.size],
      )
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (/relation .* does not exist/i.test(msg) || (e as { code?: string })?.code === "42P01") {
        return NextResponse.json({ error: "Document uploads are not configured yet (database migration pending)." }, { status: 503 })
      }
      throw e
    }

    const res = await fetch(`${supabaseConfig.url}/storage/v1/object/${BUCKET}/${storagePath}`, {
      method: "POST",
      headers: { apikey: supabaseConfig.key ?? "", Authorization: `Bearer ${supabaseConfig.key ?? ""}`, "Content-Type": file.type || "application/octet-stream" },
      body: bytes,
    })
    if (!res.ok) {
      await pgQueryStrict(`DELETE FROM public.partner_application_documents WHERE id = $1::uuid`, [docId]).catch(() => {})
      const detail = await res.text().catch(() => "")
      return NextResponse.json({ error: `Document upload failed (${res.status}) ${detail.slice(0, 160)}` }, { status: 502 })
    }

    const evidenceRef = `partner-documents:${docId}`
    if (q) await storeAnswer(id, gates, gateKey, questionId, evidenceRef, { evidenceRef }).catch(() => {})
    else await setGate(id, gateKey, "in_progress", { evidenceRef }).catch(() => {})

    return NextResponse.json({ ok: true, document: { id: docId, docType: questionId, fileName: file.name }, evidenceRef, gate: gateKey })
  } catch (e) {
    if (e instanceof EngineUnavailable) return NextResponse.json({ error: e.message }, { status: 503 })
    console.error("[onboarding/cases/[id]/documents POST]", e)
    return NextResponse.json({ error: "Upload failed. Please try again later." }, { status: 500 })
  }
}
