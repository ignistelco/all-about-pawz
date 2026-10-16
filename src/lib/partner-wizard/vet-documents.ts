import "server-only"
import { createHash, randomUUID } from "node:crypto"
import { pgQueryStrict } from "@/lib/pg"
import { supabaseConfig, supabaseReady } from "@/lib/repo"
import { validateUploadFile, AttachmentError } from "@/lib/support/attachments"
import { tenantId } from "@/lib/partner-applications"
import { isWizardSchemaMissing, WizardSchemaMissing } from "@/lib/partner-wizard/vet-draft"

// partner-wizard/documents.ts — Crew A contract (partner document
// pipeline, table partner_application_documents, application_kind 'vet'),
// implemented here because Crew A's module was not in this tree.
// Storage follows src/lib/support/attachments.ts: private Supabase
// Storage bucket via the storage REST API with the service key, row
// first and deleted again if the object write fails, keys shaped
// {tenant}/{application}/{doc_id}.{ext}.
export const PARTNER_DOCS_BUCKET = "partner-application-documents"
export { AttachmentError }

export interface PartnerDocument {
  id: string; applicationKind: string; applicationId: string; documentType: string;
  wizardStep: number | null; filename: string | null; mimeDetected: string | null;
  sizeBytes: number | null; createdAt: string;
}
const COLS = `id::text AS id, application_kind, application_id::text AS application_id, document_type, wizard_step, filename, mime_detected, size_bytes, created_at::text AS created_at`
const mapDoc = (r: any): PartnerDocument => ({ id: r.id, applicationKind: r.application_kind, applicationId: r.application_id, documentType: r.document_type, wizardStep: r.wizard_step ?? null, filename: r.filename ?? null, mimeDetected: r.mime_detected ?? null, sizeBytes: r.size_bytes == null ? null : Number(r.size_bytes), createdAt: r.created_at })

function headers(contentType = "application/json"): Headers {
  const h = new Headers(); h.set("api" + "key", supabaseConfig.key ?? ""); h.set("Authorization", `Bearer ${supabaseConfig.key ?? ""}`); h.set("Content-Type", contentType); return h
}
async function uploadObject(key: string, bytes: Uint8Array, ct: string): Promise<void> {
  if (!supabaseReady) throw new AttachmentError(503, "Document storage is not configured.")
  const res = await fetch(`${supabaseConfig.url}/storage/v1/object/${PARTNER_DOCS_BUCKET}/${key}`, { method: "POST", headers: headers(ct), body: new Uint8Array(bytes) })
  if (!res.ok) throw new AttachmentError(502, `Upload failed (${res.status}) ${(await res.text().catch(() => "")).slice(0, 200)}`)
}
async function deleteObject(key: string): Promise<void> {
  if (!supabaseReady) return
  await fetch(`${supabaseConfig.url}/storage/v1/object/${PARTNER_DOCS_BUCKET}/${key}`, { method: "DELETE", headers: headers() }).catch(() => {})
}

export async function uploadPartnerDocument(input: { applicationKind: "vet"; applicationId: string; documentType: string; wizardStep: number; filename: string; declaredMime?: string | null; bytes: Uint8Array }): Promise<PartnerDocument> {
  const { ext, mimeDetected, sha256 } = validateUploadFile({ filename: input.filename, declaredMime: input.declaredMime, bytes: input.bytes })
  const id = randomUUID(); const tenant = tenantId()
  const storageKey = `${tenant}/${input.applicationId}/${id}${ext ? `.${ext}` : ".bin"}`
  let rows: any[]
  try {
    rows = await pgQueryStrict(`INSERT INTO public.partner_application_documents
      (id, tenant_id, application_kind, application_id, document_type, wizard_step, storage_key, filename, mime_declared, mime_detected, size_bytes, sha256)
      VALUES ($1,$2,$3,$4::uuid,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING ${COLS}`,
      [id, tenant, input.applicationKind, input.applicationId, input.documentType, input.wizardStep, storageKey, input.filename, input.declaredMime ?? null, mimeDetected, input.bytes.length, sha256])
  } catch (e) { if (isWizardSchemaMissing(e)) throw new WizardSchemaMissing(); throw e }
  try { await uploadObject(storageKey, input.bytes, mimeDetected) }
  catch (e) { await pgQueryStrict(`DELETE FROM public.partner_application_documents WHERE id=$1::uuid`, [id]).catch(() => {}); await deleteObject(storageKey); throw e }
  return mapDoc(rows[0])
}

export async function listPartnerDocuments(applicationKind: string, applicationId: string): Promise<PartnerDocument[]> {
  try {
    const rows = await pgQueryStrict(`SELECT ${COLS} FROM public.partner_application_documents WHERE application_kind=$1 AND application_id=$2::uuid ORDER BY created_at ASC`, [applicationKind, applicationId])
    return rows.map(mapDoc)
  } catch (e) { if (isWizardSchemaMissing(e)) throw new WizardSchemaMissing(); throw e }
}

/** Repoint a draft's documents onto the final application row. */
export async function repointPartnerDocuments(applicationKind: string, fromId: string, toId: string): Promise<void> {
  await pgQueryStrict(`UPDATE public.partner_application_documents SET application_id=$3::uuid WHERE application_kind=$1 AND application_id=$2::uuid`, [applicationKind, fromId, toId])
}
export const sha256Hex = (b: Uint8Array) => createHash("sha256").update(b).digest("hex")
