import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { supabaseConfig, supabaseReady } from "@/lib/repo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/seller/governance/appeals/evidence (§13.2, quick action
// M.5) — REAL upload of an appeal evidence file (an invoice, a
// shipping record, a screenshot) to the private `seller-documents`
// Supabase Storage bucket, under governance-appeals/<tenant>/<seller>/.
// The returned storage path is what the appeals form submits in
// evidence_urls on the seller_appeals row — the file itself is the
// evidence, not a pasted link the seller may not have. Same storage
// pattern (and failure honesty) as the onboarding documents route:
// unconfigured storage → 503 before anything is recorded; a failed
// upload → 502 and NO path is returned, so an appeal can never cite
// a file that isn't there.

const BUCKET = "seller-documents";
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB — same cap as onboarding documents
const ALLOWED_MIME = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "text/csv",
]);
const ALLOWED_EXT = new Set(["pdf", "png", "jpg", "jpeg", "doc", "docx", "txt", "csv"]);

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
      headers: { apikey: supabaseConfig.key as string, Authorization: `Bearer ${supabaseConfig.key}` },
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
  const denied = await sellerSectionGuard("governance");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    if (!supabaseReady) {
      return NextResponse.json(
        {
          error:
            "Evidence upload requires Supabase storage, which is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY). Nothing was recorded.",
          code: "storage_unconfigured",
        },
        { status: 503 },
      );
    }

    const form = await req.formData().catch(() => null);
    if (!form) return NextResponse.json({ error: "Expected multipart/form-data" }, { status: 400 });
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "No 'file' field provided" }, { status: 400 });
    if (file.size === 0) return NextResponse.json({ error: "File is empty" }, { status: 400 });
    if (file.size > MAX_BYTES) return NextResponse.json({ error: "File too large (10 MB max)" }, { status: 413 });
    if (!fileAllowed(file)) {
      return NextResponse.json(
        { error: "Unsupported file type. Use a PDF, PNG/JPG image, Word document, CSV, or text file." },
        { status: 415 },
      );
    }

    const safeName =
      file.name.toLowerCase().replace(/[^a-z0-9.-]+/g, "-").replace(/-+/g, "-").slice(0, 80) ||
      `evidence.${fileExt(file.name) || "pdf"}`;
    const storagePath = `governance-appeals/${tenant}/${sellerId}/${randomUUID()}-${safeName}`;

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
    const upRes = await fetch(`${supabaseConfig.url}/storage/v1/object/${BUCKET}/${storagePath}`, {
      method: "POST",
      headers: {
        apikey: supabaseConfig.key as string,
        Authorization: `Bearer ${supabaseConfig.key}`,
        "Content-Type": file.type || "application/octet-stream",
        "x-upsert": "true",
      },
      body: buf,
    });
    if (!upRes.ok) {
      return NextResponse.json(
        { error: "The upload failed on the storage service. Nothing was recorded — please try again.", code: "storage_upload_failed" },
        { status: 502 },
      );
    }

    return NextResponse.json(
      { ok: true, path: `${BUCKET}/${storagePath}`, fileName: file.name, size: file.size },
      { status: 201 },
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to upload evidence" },
      { status: 500 },
    );
  }
}
