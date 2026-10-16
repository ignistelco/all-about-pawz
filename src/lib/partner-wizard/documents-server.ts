// ---------------------------------------------------------------------------
// partner-wizard/documents-server.ts — server half of the document
// pipeline contract (see documents.ts). Records one uploaded partner
// document in partner_application_documents.
//
// FAIL-SOFT BY DESIGN: the table arrives with migration 20261120 and
// schema applies happen in Supabase on Sunny's approval, so until it is
// applied this insert must never fail an upload whose file is already
// stored and whose verification_tasks row (the admin desk's store) is
// already written. A missing table / DB error returns null and the
// caller proceeds; any other outcome returns the new row id.
// ---------------------------------------------------------------------------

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
}

export async function recordPartnerDocument(
  c: PgQueryClient,
  input: RecordPartnerDocumentInput,
): Promise<string | null> {
  try {
    const res = await c.query(
      `INSERT INTO public.partner_application_documents
         (tenant_id, application_kind, application_id, seller_id, document_kind,
          file_name, mime_type, size_bytes, bucket, storage_path, verification_task_id)
       VALUES ($1, $2, $3::uuid, $4::uuid, $5, $6, $7, $8, $9, $10, $11::uuid)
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
      ],
    );
    return res.rows[0] ? String(res.rows[0].id) : null;
  } catch {
    // Store not applied yet (or DB degraded): the verification_tasks
    // row remains the desk-visible record. Never fail the upload.
    return null;
  }
}

/** The seller's recorded partner documents, newest first. Fail-soft:
 *  an unapplied table reads as an honest empty list, never an error. */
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
  } catch {
    return [];
  }
}
