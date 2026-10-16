// ============================================================================
// Partner wizard — document pipeline (server-side).
//
// Every document filed with a partner application (seller / vet /
// groomer) lands here: tax ID documents, government identification,
// resale certificates, and each audience's own documents. One call
// stores the file and records the row the admin document-review desk
// reads:
//
//   acceptPartnerDocument(kind, applicationId, docType, file)
//     → { id, docType, fileName }
//   listPartnerDocuments(kind, applicationId)
//     → PartnerApplicationDocument[] (oldest first — filing order)
//   partnerDocumentSignedUrl(storagePath) → short-lived read URL
//
// Storage reuses the repo's EXISTING pattern — the same one
// src/lib/support/attachments.ts, src/app/api/customer/documents/
// route.ts, and src/app/api/seller/onboarding/documents/route.ts use:
// a PRIVATE Supabase Storage bucket written and signed through the
// Storage REST API with the service key from @/lib/repo
// (supabaseConfig/supabaseReady), the database row written first and
// deleted again if the object write fails, so a row never points at a
// file that isn't there. Bucket: `partner-documents` (private,
// provisioned by migration 20261119). Object path:
//   {tenant_id}/{kind}/{application_id}/{document_id}-{safe file name}
//
// Rows live in public.partner_application_documents (migration
// 20261119). Until that migration is applied, every entry point throws
// PartnerWizardUnavailableError — routes translate it to an honest
// 503, never a mocked success.
//
// File rules mirror the seller verification upload (§1.2 precedent):
// PDF / PNG / JPG / DOC / DOCX / TXT, 10 MB per file.
// ============================================================================

import { randomUUID } from "node:crypto"
import { pgQueryStrict } from "@/lib/pg"
import { supabaseConfig, supabaseReady } from "@/lib/repo"
import { tenantId } from "@/lib/partner-applications"
import {
  PartnerWizardError,
  PartnerWizardUnavailableError,
  isUuid,
  normalizePartnerApplicationKind,
  throwPartnerWizardError,
  type PartnerApplicationKind,
} from "./shared"

export {
  PartnerWizardError,
  PartnerWizardUnavailableError,
  type PartnerApplicationKind,
} from "./shared"

export const PARTNER_DOCUMENTS_BUCKET = "partner-documents"

/** Per-file cap — the app's standing upload precedent (10 MB). */
export const MAX_PARTNER_DOCUMENT_BYTES = 10 * 1024 * 1024

const ALLOWED_MIME = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
])
const ALLOWED_EXT = new Set(["pdf", "png", "jpg", "jpeg", "doc", "docx", "txt"])

export interface PartnerApplicationDocument {
  id: string
  applicationKind: PartnerApplicationKind
  applicationId: string
  docType: string
  fileName: string
  storagePath: string
  mimeType: string | null
  sizeBytes: number | null
  tenantId: string | null
  createdAt: string
}

export interface AcceptedPartnerDocument {
  id: string
  docType: string
  fileName: string
}

function fileExtension(name: string): string {
  return (name.split(".").pop() || "").toLowerCase().replace(/[^a-z0-9]/g, "")
}

function fileAllowed(file: File): boolean {
  const t = (file.type || "").toLowerCase()
  if (ALLOWED_MIME.has(t) || /^image\/(png|jpe?g)$/.test(t)) return true
  if (!t || t === "application/octet-stream") return ALLOWED_EXT.has(fileExtension(file.name))
  return false
}

function storageHeaders(contentType = "application/json"): Headers {
  const h = new Headers()
  h.set("api" + "key", supabaseConfig.key ?? "")
  h.set("Authorization", `Bearer ${supabaseConfig.key ?? ""}`)
  h.set("Content-Type", contentType)
  return h
}

async function uploadObject(storagePath: string, bytes: Uint8Array, contentType: string): Promise<void> {
  const res = await fetch(
    `${supabaseConfig.url}/storage/v1/object/${PARTNER_DOCUMENTS_BUCKET}/${storagePath}`,
    { method: "POST", headers: storageHeaders(contentType), body: new Uint8Array(bytes) },
  )
  if (!res.ok) {
    const detail = await res.text().catch(() => "")
    throw new PartnerWizardError(502, `Document upload failed (${res.status}) ${detail.slice(0, 200)}`)
  }
}

function mapDocument(r: any): PartnerApplicationDocument {
  return {
    id: r.id,
    applicationKind: normalizePartnerApplicationKind(r.application_kind) ?? r.application_kind,
    applicationId: r.application_id,
    docType: r.doc_type,
    fileName: r.file_name,
    storagePath: r.storage_path,
    mimeType: r.mime_type ?? null,
    sizeBytes: r.size_bytes === null || r.size_bytes === undefined ? null : Number(r.size_bytes),
    tenantId: r.tenant_id ?? null,
    createdAt: r.created_at,
  }
}

const DOC_COLS = `
  id::text AS id, tenant_id::text AS tenant_id, application_kind,
  application_id::text AS application_id, doc_type, file_name,
  storage_path, mime_type, size_bytes, created_at::text AS created_at`

/**
 * Store one application document: validate → record the row → upload
 * the object (row deleted again if the upload fails). Returns exactly
 * the filing receipt { id, docType, fileName }.
 */
export async function acceptPartnerDocument(
  applicationKind: string,
  applicationId: string,
  docType: string,
  file: File,
  options?: { tenantId?: string },
): Promise<AcceptedPartnerDocument> {
  const kind = normalizePartnerApplicationKind(applicationKind)
  if (!kind) {
    throw new PartnerWizardError(400, `Unknown application kind "${applicationKind}" — expected seller, vet, or groomer.`)
  }
  if (!isUuid(String(applicationId || ""))) {
    throw new PartnerWizardError(400, "A valid application id is required.")
  }
  const type = String(docType || "").trim().slice(0, 80)
  if (!type) throw new PartnerWizardError(400, "A document type is required.")
  if (!(file instanceof File)) throw new PartnerWizardError(400, "A file is required.")
  if (file.size === 0) throw new PartnerWizardError(400, "The file is empty.")
  if (file.size > MAX_PARTNER_DOCUMENT_BYTES) {
    throw new PartnerWizardError(
      413,
      `File is too large — application documents are capped at ${MAX_PARTNER_DOCUMENT_BYTES / (1024 * 1024)} MB per file.`,
    )
  }
  if (!fileAllowed(file)) {
    throw new PartnerWizardError(415, "This file type is not accepted — upload a PDF, PNG, JPG, DOC, DOCX, or TXT file.")
  }
  if (!supabaseReady) {
    throw new PartnerWizardUnavailableError(
      "Document upload requires Supabase storage, which is not configured. Nothing was recorded.",
    )
  }

  const tenant = options?.tenantId || tenantId()
  const id = randomUUID()
  const safeName =
    file.name.toLowerCase().replace(/[^a-z0-9.-]+/g, "-").replace(/-+/g, "-").slice(0, 80) || "document"
  const storagePath = `${tenant}/${kind}/${applicationId}/${id}-${safeName}`
  const mimeType = file.type || null
  const bytes = new Uint8Array(await file.arrayBuffer())

  // Row first (the repo's documents idiom): if the object write fails,
  // the row is deleted again, so the table never points at nothing.
  try {
    await pgQueryStrict(
      `INSERT INTO public.partner_application_documents
         (id, tenant_id, application_kind, application_id, doc_type,
          file_name, storage_path, mime_type, size_bytes)
       VALUES ($1::uuid, $2::uuid, $3, $4::uuid, $5, $6, $7, $8, $9)`,
      [id, tenant, kind, applicationId, type, file.name, storagePath, mimeType, file.size],
    )
  } catch (e) {
    throwPartnerWizardError(e)
  }

  try {
    await uploadObject(storagePath, bytes, mimeType || "application/octet-stream")
  } catch (e) {
    await pgQueryStrict(`DELETE FROM public.partner_application_documents WHERE id = $1::uuid`, [id]).catch(() => {})
    throw e
  }

  return { id, docType: type, fileName: file.name }
}

/** Every document filed with one application, in filing order — the admin document-review desk's read. */
export async function listPartnerDocuments(
  applicationKind: string,
  applicationId: string,
): Promise<PartnerApplicationDocument[]> {
  const kind = normalizePartnerApplicationKind(applicationKind)
  if (!kind) {
    throw new PartnerWizardError(400, `Unknown application kind "${applicationKind}" — expected seller, vet, or groomer.`)
  }
  if (!isUuid(String(applicationId || ""))) {
    throw new PartnerWizardError(400, "A valid application id is required.")
  }
  try {
    const rows = await pgQueryStrict<any>(
      `SELECT ${DOC_COLS}
         FROM public.partner_application_documents
        WHERE application_kind = $1 AND application_id = $2::uuid
        ORDER BY created_at ASC`,
      [kind, applicationId],
    )
    return rows.map(mapDocument)
  } catch (e) {
    throwPartnerWizardError(e)
  }
}

/** Mint a short-lived signed read URL for one stored document; null when storage is unconfigured or signing fails. */
export async function partnerDocumentSignedUrl(
  storagePath: string,
  ttlSeconds = 3600,
): Promise<string | null> {
  if (!supabaseReady || !storagePath) return null
  try {
    const res = await fetch(
      `${supabaseConfig.url}/storage/v1/object/sign/${PARTNER_DOCUMENTS_BUCKET}`,
      {
        method: "POST",
        headers: storageHeaders(),
        body: JSON.stringify({ expiresIn: ttlSeconds, paths: [storagePath] }),
      },
    )
    if (!res.ok) return null
    const rows = (await res.json()) as any[]
    const row = (rows || []).find((r) => r?.path === storagePath) || (rows || [])[0]
    return row?.signedURL ? `${supabaseConfig.url}/storage/v1${row.signedURL}` : null
  } catch {
    return null
  }
}
