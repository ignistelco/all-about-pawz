import { NextRequest, NextResponse } from "next/server";
import { pgQuery } from "@/lib/pg";
import { resolveTenantId } from "@/lib/tenant-id";
import { sessionForPortal } from "@/lib/portal-session-scope";
import { supabaseConfig, supabaseReady } from "@/lib/repo";

// ============================================================================
// /api/customer/learn/files — Learn file uploads (§6.16.10.3) and
// downloads (§6.16.10.1.4).
//   POST (multipart, field "file") → stores the bytes in the
//        `customer-documents` Supabase Storage bucket (the same bucket
//        the customer documents surface uses) under learn/<userId>/,
//        and records the row in lms.file_uploads with its storage_path.
//   GET ?id=<fileId> → owner-checked; 302-redirects to a signed URL
//        for the stored object (or to the stored URL itself when the
//        path is already an http URL).
// The storage_path column arrives with migration 20261081; until it
// exists, uploads answer an honest 501 instead of dropping bytes.
// ============================================================================

const BUCKET = "customer-documents";
const MAX_BYTES = 25 * 1024 * 1024;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}

function storageHeaders(contentType: string): Headers {
  const h = new Headers();
  h.set("apikey", supabaseConfig.key ?? "");
  h.set("Authorization", `Bearer ${supabaseConfig.key ?? ""}`);
  h.set("Content-Type", contentType);
  return h;
}

async function hasStoragePathColumn(): Promise<boolean> {
  const cols = await pgQuery<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'lms' AND table_name = 'file_uploads'
        AND column_name = 'storage_path'`,
    [],
  );
  return cols.length > 0;
}

function categoryFor(mime: string, name: string): string {
  const m = mime.toLowerCase();
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("video/")) return "video";
  if (m.startsWith("audio/")) return "audio";
  if (m === "application/pdf" || m.includes("document") || m.includes("text")) return "document";
  if (m.includes("spreadsheet") || name.toLowerCase().endsWith(".csv")) return "spreadsheet";
  if (m.includes("presentation")) return "presentation";
  return "file";
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await sessionForPortal("customer");
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);
    if (!supabaseReady) return noStore({ error: "storage_unavailable" }, 501);
    if (!(await hasStoragePathColumn())) {
      return noStore({ error: "uploads_not_enabled" }, 501);
    }
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return noStore({ error: "no_file" }, 400);
    if (file.size === 0) return noStore({ error: "empty_file" }, 400);
    if (file.size > MAX_BYTES) return noStore({ error: "file_too_large" }, 413);

    const userId = user.authUserId;
    const safeName = file.name.replace(/[^\w.\-]+/g, "_").slice(0, 120) || "upload";
    const path = `learn/${userId}/${crypto.randomUUID()}-${safeName}`;
    const bytes = await file.arrayBuffer();
    const uploadRes = await fetch(
      `${supabaseConfig.url}/storage/v1/object/${BUCKET}/${path}`,
      {
        method: "POST",
        headers: storageHeaders(file.type || "application/octet-stream"),
        body: bytes,
      },
    );
    if (!uploadRes.ok) {
      console.error("[POST /api/customer/learn/files] storage upload failed", uploadRes.status);
      return noStore({ error: "upload_failed" }, 502);
    }
    const mime = file.type || "application/octet-stream";
    // tenant_id is NOT NULL with no default: omitting it made every upload
    // die on the INSERT (caught as a generic 500) even after the bytes
    // reached storage. storage_bucket is set explicitly so the row names
    // the bucket the bytes actually live in.
    const inserted = await pgQuery<Record<string, any>>(
      `INSERT INTO lms.file_uploads
         (tenant_id, user_id, file_name, file_type, mime_type, file_size_bytes, storage_path, storage_bucket)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [resolveTenantId(), userId, file.name.slice(0, 255), categoryFor(mime, file.name), mime, file.size, path, BUCKET],
    );
    const id = inserted[0]?.id ? String(inserted[0].id) : null;
    if (!id) return noStore({ error: "upload_failed" }, 500);
    return noStore({ ok: true, fileId: id });
  } catch (err) {
    console.error("[POST /api/customer/learn/files]", err);
    return noStore({ error: "upload_failed" }, 500);
  }
}

export async function GET(req: NextRequest) {
  try {
    const { user } = await sessionForPortal("customer");
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);
    const id = String(req.nextUrl.searchParams.get("id") || "");
    if (!UUID_RE.test(id)) return noStore({ error: "file_not_found" }, 404);
    if (!(await hasStoragePathColumn())) {
      return noStore({ error: "file_not_found" }, 404);
    }
    const rows = await pgQuery<Record<string, any>>(
      `SELECT storage_path FROM lms.file_uploads
        WHERE id = $1::uuid AND user_id = $2 LIMIT 1`,
      [id, user.authUserId],
    );
    const path = rows[0]?.storage_path ? String(rows[0].storage_path) : null;
    if (!path) return noStore({ error: "file_not_found" }, 404);
    if (/^https?:\/\//i.test(path)) {
      return NextResponse.redirect(path);
    }
    if (!supabaseReady) return noStore({ error: "storage_unavailable" }, 501);
    const signRes = await fetch(
      `${supabaseConfig.url}/storage/v1/object/sign/${BUCKET}`,
      {
        method: "POST",
        headers: storageHeaders("application/json"),
        body: JSON.stringify({ expiresIn: 300, paths: [path] }),
      },
    );
    if (!signRes.ok) return noStore({ error: "download_failed" }, 502);
    const signed = (await signRes.json().catch(() => null)) as
      | { path?: string; signedURL?: string }[]
      | null;
    const entry = Array.isArray(signed) ? signed.find((s) => s.path === path) : null;
    if (!entry?.signedURL) return noStore({ error: "download_failed" }, 502);
    return NextResponse.redirect(`${supabaseConfig.url}/storage/v1${entry.signedURL}`);
  } catch (err) {
    console.error("[GET /api/customer/learn/files]", err);
    return noStore({ error: "download_failed" }, 500);
  }
}
