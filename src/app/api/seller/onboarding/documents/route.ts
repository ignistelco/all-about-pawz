import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";
import { recordPartnerDocument } from "@/lib/partner-wizard/seller-documents-server";
import { supabaseConfig, supabaseReady } from "@/lib/repo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/seller/onboarding/documents (§1.2) — REAL upload of a
// business-verification document, replacing name/size/type-only
// recording.
//
// Storage follows the repo's established pattern (the admin CRM
// documents route): a service-key REST upload to a PRIVATE Supabase
// Storage bucket, with the object path recorded on the database row.
// Bucket: `seller-documents` (private — these are KYC documents).
// Object path: <tenant>/<seller>/<documentId>-<uuid>-<safe name>.
//
// The real storage path lands in BOTH places the review reads:
//   · a verification_tasks row (task_type 'business_verification',
//     status 'pending', evidence_url = the storage path, notes naming
//     the document) — the admin verification queue's own store, and
//   · the step-4 seller_onboarding_state.data.documents entry for
//     that document id (merged with fileName/size/type/storagePath).
//
// Failure honesty: if Supabase storage is not configured this answers
// 503 before anything is recorded; if the bucket is missing the route
// tries to create it once via the Storage API (service role), and if
// the upload still fails it answers 502 and records NOTHING — a
// document row never points at a file that isn't there.

const BUCKET = "seller-documents";
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB — same cap as CRM documents
const DOCUMENT_IDS = [
  "tax-id-document",
  "government-id",
  "resale-certificate",
  "business-registration",
  // A2 · Insurance certificate — files under insurance_verification so
  // the desk sees the insurance check as its own task type.
  "insurance-certificate",
  // Step 9's Form W-9 (§1.3) — files under tax_verification and the
  // step-9 state row instead of the Step 4 business packet.
  "w9",
] as const;
const ALLOWED_MIME = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
]);
const ALLOWED_EXT = new Set(["pdf", "png", "jpg", "jpeg", "doc", "docx", "txt"]);

function fileExt(name: string): string {
  return (name.split(".").pop() || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function fileAllowed(file: File): boolean {
  const t = (file.type || "").toLowerCase();
  if (ALLOWED_MIME.has(t) || /^image\/(png|jpe?g)$/.test(t)) return true;
  if (!t || t === "application/octet-stream") return ALLOWED_EXT.has(fileExt(file.name));
  return false;
}

async function ensureBucket(): Promise<boolean> {
  try {
    const res = await fetch(`${supabaseConfig.url}/storage/v1/bucket/${BUCKET}`, {
      headers: {
        apikey: supabaseConfig.key as string,
        Authorization: `Bearer ${supabaseConfig.key}`,
      },
    });
    if (res.ok) return true;
    const created = await fetch(`${supabaseConfig.url}/storage/v1/bucket`, {
      method: "POST",
      headers: {
        apikey: supabaseConfig.key as string,
        Authorization: `Bearer ${supabaseConfig.key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false }),
    });
    return created.ok;
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId, seller } = sc.ctx;

    if (!supabaseReady) {
      return NextResponse.json(
        {
          error:
            "Document upload requires Supabase storage, which is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY). Nothing was recorded.",
          code: "storage_unconfigured",
        },
        { status: 503 },
      );
    }

    const form = await req.formData().catch(() => null);
    if (!form) {
      return NextResponse.json({ error: "Expected multipart/form-data" }, { status: 400 });
    }
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No 'file' field provided" }, { status: 400 });
    }
    if (file.size === 0) return NextResponse.json({ error: "File is empty" }, { status: 400 });
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: "File too large (10 MB max)" }, { status: 413 });
    }
    if (!fileAllowed(file)) {
      return NextResponse.json(
        { error: "Unsupported file type. Use a PDF, PNG/JPG image, Word document, or text file." },
        { status: 415 },
      );
    }
    const documentId = String(form.get("document_id") || "");
    if (!(DOCUMENT_IDS as readonly string[]).includes(documentId)) {
      return NextResponse.json(
        { error: `document_id must be one of: ${DOCUMENT_IDS.join(", ")}` },
        { status: 400 },
      );
    }

    const safeName =
      file.name.toLowerCase().replace(/[^a-z0-9.-]+/g, "-").replace(/-+/g, "-").slice(0, 80) ||
      `document.${fileExt(file.name) || "pdf"}`;
    const storagePath = `${tenant}/${sellerId}/${documentId}-${randomUUID()}-${safeName}`;

    if (!(await ensureBucket())) {
      return NextResponse.json(
        {
          error: `Storage bucket '${BUCKET}' does not exist and could not be created. Nothing was recorded.`,
          code: "storage_bucket_missing",
        },
        { status: 503 },
      );
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const upRes = await fetch(
      `${supabaseConfig.url}/storage/v1/object/${BUCKET}/${storagePath}`,
      {
        method: "POST",
        headers: {
          apikey: supabaseConfig.key as string,
          Authorization: `Bearer ${supabaseConfig.key}`,
          "Content-Type": file.type || "application/octet-stream",
          "x-upsert": "true",
        },
        body: buf,
      },
    );
    if (!upRes.ok) {
      const t = await upRes.text().catch(() => upRes.statusText);
      return NextResponse.json(
        { error: `Upload failed (${upRes.status}): ${t}. Nothing was recorded.` },
        { status: 502 },
      );
    }

    // The file is stored — now record the real path where the review
    // reads it: a verification_tasks row (evidence_url) and the
    // onboarding-state documents entry for the step the document
    // belongs to (Step 4's business packet, or Step 9's W-9).
    const isW9 = documentId === "w9";
    const stateStep = isW9 ? "step-9" : "step-4";
    const taskType = isW9
      ? "tax_verification"
      : documentId === "insurance-certificate"
        ? "insurance_verification"
        : "business_verification";
    const stepNumber = isW9 ? 9 : 4;
    const out = await withPg(async (c) => {
      const task = await c.query(
        `INSERT INTO public.verification_tasks
           (tenant_id, seller_id, task_type, status, evidence_url, notes)
         VALUES ($1, $2::uuid, $3, 'pending', $4, $5)
         RETURNING id`,
        [
          tenant,
          sellerId,
          taskType,
          storagePath,
          `Verification document uploaded from seller onboarding Step ${stepNumber}.\nDocument: ${documentId}\nFile: ${file.name} (${file.type || "unknown type"}, ${file.size} bytes)\nStorage: ${BUCKET}/${storagePath}`,
        ],
      );

      const stateRes = await c.query(
        `SELECT id, data FROM public.seller_onboarding_state
          WHERE tenant_id = $1 AND seller_id = $2::uuid AND step = $3
          LIMIT 1`,
        [tenant, sellerId, stateStep],
      );
      const entry = {
        id: documentId,
        fileName: file.name,
        size: file.size,
        type: file.type || null,
        storagePath,
        bucket: BUCKET,
      };
      if (stateRes.rows[0]) {
        const data =
          stateRes.rows[0].data && typeof stateRes.rows[0].data === "object"
            ? (stateRes.rows[0].data as Record<string, unknown>)
            : {};
        const docs = Array.isArray(data.documents) ? [...data.documents] : [];
        const idx = docs.findIndex(
          (d) => d && typeof d === "object" && (d as Record<string, unknown>).id === documentId,
        );
        if (idx >= 0) docs[idx] = { ...(docs[idx] as Record<string, unknown>), ...entry };
        else docs.push(entry);
        await c.query(
          `UPDATE public.seller_onboarding_state SET data = $1::jsonb, updated_at = now()
            WHERE id = $2::uuid`,
          [JSON.stringify({ ...data, documents: docs }), String(stateRes.rows[0].id)],
        );
      } else {
        await c.query(
          `INSERT INTO public.seller_onboarding_state (tenant_id, seller_id, step, status, data)
           VALUES ($1, $2::uuid, $3, 'in_progress', $4::jsonb)`,
          [tenant, sellerId, stateStep, JSON.stringify({ documents: [entry] })],
        );
      }

      // The seller's own tax-document register (census G.10): a filed
      // W-9 is a tax document ON the seller's account, not only a desk
      // task — upsert the seller_tax_documents row the Payments → Tax
      // documents surface reads, pointing at the stored file. One row
      // per seller per tax year; a re-upload replaces the file.
      if (isW9) {
        const taxYear = new Date().getFullYear();
        const existingDoc = await c.query(
          `SELECT id FROM public.seller_tax_documents
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND doc_type = 'W-9' AND tax_year = $3
            LIMIT 1`,
          [tenant, sellerId, taxYear],
        );
        if (existingDoc.rows[0]) {
          await c.query(
            `UPDATE public.seller_tax_documents
                SET document_url = $1, status = 'submitted'
              WHERE id = $2::uuid`,
            [storagePath, String((existingDoc.rows[0] as { id: string }).id)],
          );
        } else {
          await c.query(
            `INSERT INTO public.seller_tax_documents
               (tenant_id, seller_id, doc_type, tax_year, document_url, status)
             VALUES ($1, $2::uuid, 'W-9', $3, $4, 'submitted')`,
            [tenant, sellerId, taxYear, storagePath],
          );
        }
      }

      // The partner-wizard document record (Crew A pipeline contract):
      // partner_application_documents with application_kind 'seller' and
      // application_id = the seller_partner_applications id matched by
      // the seller's email of record. Fail-soft (see documents-server):
      // until migration 20261123 is applied this returns null and the
      // verification_tasks row above remains the desk-visible record.
      // Filed at the document's own step (Step 4 for the §1.2 packet,
      // Step 9 for the W-9) in the
      // admin desk's doc_type vocabulary — government-id lands as
      // doc_type 'government_id', alongside the rest of the packet.
      const appRes = await c.query(
        `SELECT id FROM public.seller_partner_applications
          WHERE tenant_id = $1 AND email = $2
          ORDER BY created_at DESC LIMIT 1`,
        [tenant, seller.email],
      );
      const documentRecordId = await recordPartnerDocument(c, {
        tenantId: tenant,
        applicationKind: "seller",
        applicationId: appRes.rows[0] ? String((appRes.rows[0] as { id: string }).id) : null,
        sellerId,
        documentKind: documentId,
        fileName: file.name,
        mimeType: file.type || null,
        sizeBytes: file.size,
        bucket: BUCKET,
        storagePath,
        verificationTaskId: String(task.rows[0].id),
        step: stepNumber,
      });

      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "onboarding.document_uploaded",
        entityType: "verification_tasks",
        entityId: String(task.rows[0].id),
        afterState: { document_id: documentId, storage_path: storagePath, bucket: BUCKET },
        ipAddress: requestIp(req),
      });
      return { taskId: String(task.rows[0].id), documentRecordId };
    });

    if (!out) {
      return NextResponse.json(
        {
          error:
            "The file was stored but its record could not be written (database unavailable). Retry the upload — it will replace this copy.",
          code: "record_write_failed",
          storagePath,
        },
        { status: 503 },
      );
    }
    return NextResponse.json(
      {
        ok: true,
        document_id: documentId,
        storagePath,
        bucket: BUCKET,
        taskId: out.taskId,
        documentRecordId: out.documentRecordId,
      },
      { status: 201 },
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to upload document" },
      { status: 500 },
    );
  }
}
