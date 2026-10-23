// ---------------------------------------------------------------------------
// partner-wizard/documents-server.ts — server half of the document
// pipeline contract (see documents.ts). Records one uploaded partner
// document in partner_application_documents.
//
// The row is written in BOTH column dialects of the union table
// (migration 20261123): the seller dialect (document_kind / file_name,
// read back by the seller's own onboarding GET) and the admin desk
// dialect (doc_type / filename / step, the columns the admin seller
// review queue selects — the same snake_case vocabulary the vet and
// groomer step-4 uploads file under, e.g. doc_type 'government_id').
// Without the desk columns populated, a seller's step-4 packet —
// government ID included — reached the review queue as blank rows.
//
// FAIL-SOFT BY DESIGN: the table arrives with migration 20261123 and
// schema applies happen in Supabase on Sunny's approval, so until it is
// applied this insert must never fail an upload whose file is already
// stored and whose verification_tasks row (the admin desk's store) is
// already written. A missing table / DB error returns null and the
// caller proceeds; any other outcome returns the new row id.
// ---------------------------------------------------------------------------

/**
 * Step-4 document kinds (seller dialect, kebab-case) → the doc_type
 * vocabulary the admin desk reads (snake_case — the vet wizard's
 * step-4 terms, which the groomer wizard shares for government_id /
 * resale_certificate). Unknown kinds fall back to a mechanical
 * kebab→snake conversion so a future kind still files readably.
 */
const SELLER_DOCUMENT_DOC_TYPES: Record<string, string> = {
  "tax-id-document": "tax_id_document",
  "government-id": "government_id",
  "resale-certificate": "resale_certificate",
  "business-registration": "business_registration",
};

export function sellerDocumentDocType(documentKind: string): string {
  return SELLER_DOCUMENT_DOC_TYPES[documentKind] ?? documentKind.replace(/-/g, "_");
}

/** Minimal pg client surface (withPg hands a pg.Client). */
export interface PgQueryClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
}

export interface RecordPartnerDocumentInput {
  tenantId: string;
  applicationKind: "seller";
  /** seller_partner_applications id (matched by email), when one exists. */
  applicationId: string | null;
  sellerId: string;
  documentKind: string;
  fileName: string;
  mimeType: string | null;
  sizeBytes: number;
  bucket: string;
  storagePath: string;
  verificationTaskId: string | null;
  /** Wizard step the document was filed at (Step 4 for the §1.2 packet). */
  step?: number | null;
}

export async function recordPartnerDocument(
  c: PgQueryClient,
  input: RecordPartnerDocumentInput,
): Promise<string | null> {
  try {
    const step = typeof input.step === "number" ? input.step : null;
    const res = await c.query(
      `INSERT INTO public.partner_application_documents
         (tenant_id, application_kind, application_id, seller_id, document_kind,
          file_name, mime_type, size_bytes, bucket, storage_path, verification_task_id,
          doc_type, filename, step, wizard_step)
       VALUES ($1, $2, $3::uuid, $4::uuid, $5, $6, $7, $8, $9, $10, $11::uuid,
               $12, $13, $14, $15)
       RETURNING id`,
      [
        input.tenantId,
        input.applicationKind,
        input.applicationId,
        input.sellerId,
        input.documentKind,
        input.fileName,
        input.mimeType,
        input.sizeBytes,
        input.bucket,
        input.storagePath,
        input.verificationTaskId,
        sellerDocumentDocType(input.documentKind),
        input.fileName,
        step,
        step,
      ],
    );
    return res.rows[0] ? String(res.rows[0].id) : null;
  } catch {
    // Store not applied yet (or DB degraded): the verification_tasks
    // row remains the desk-visible record. Never fail the upload.
    return null;
  }
}

/** True when the failure is only that the documents table/columns are
 *  not applied yet (schema applies land in Supabase on the owner's
 *  approval) — the one case that may read as an honest empty list. */
function isPartnerDocsSchemaMissing(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code
  const msg = e instanceof Error ? e.message : String(e)
  return code === "42703" || code === "42P01" || /column .* does not exist/i.test(msg) || /relation .* does not exist/i.test(msg)
}

/** The seller's recorded partner documents, newest first. Fail-soft ONLY
 *  for a not-yet-applied table (an honest empty list); every other failure
 *  throws to the caller instead of masquerading as "no documents". */
export async function listPartnerDocuments(
  c: PgQueryClient,
  tenantId: string,
  sellerId: string,
): Promise<Record<string, unknown>[]> {
  try {
    const res = await c.query(
      `SELECT id, application_kind, application_id, document_kind, file_name,
              mime_type, size_bytes, bucket, storage_path, verification_task_id, created_at
         FROM public.partner_application_documents
        WHERE tenant_id = $1 AND seller_id = $2::uuid AND application_kind = 'seller'
        ORDER BY created_at DESC
        LIMIT 100`,
      [tenantId, sellerId],
    );
    return res.rows;
  } catch (e) {
    if (isPartnerDocsSchemaMissing(e)) return [];
    throw e;
  }
}
