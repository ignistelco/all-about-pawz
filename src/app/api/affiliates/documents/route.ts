import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { pgQueryStrict } from "@/lib/pg";
import { MASTER_TENANT_ID } from "@/lib/site-tenant";
import { getCurrentUser } from "@/lib/auth/server";
import { supabaseConfig, supabaseReady } from "@/lib/repo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// §11 Docs Vault — the affiliate's document store: identity, tax,
// business, agreements, statements, invoices, program and compliance
// documents. Files live in the private `affiliate-documents` storage
// bucket (same pattern as the CRM customer-documents vault);
// affiliate_documents holds the record (category, version, expiration,
// status) and reads resolve storage paths to short-lived signed URLs.
// Downloads go through /api/affiliates/documents/[id]/download, which
// writes the §11.06 access log before redirecting to the signed URL.
// ============================================================================

const BUCKET = "affiliate-documents";
const MAX_BYTES = 15 * 1024 * 1024; // 15 MB
export const DOC_CATEGORIES = [
  "identity",
  "tax",
  "business",
  "agreements",
  "statements",
  "invoices",
  "program",
  "compliance",
  "contracts",
] as const;

const ALLOWED_EXT = new Set([
  "pdf", "png", "jpg", "jpeg", "gif", "webp",
  "doc", "docx", "xls", "xlsx", "txt", "csv",
]);

async function ownProfile(email: string) {
  const rows = await pgQueryStrict<{ id: string; status: string }>(
    `SELECT id, status FROM public.affiliate_profiles WHERE email = $1 LIMIT 1`,
    [email.toLowerCase()],
  );
  return rows[0] ?? null;
}

function fileExt(name: string): string {
  return (name.split(".").pop() || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

// Batch-sign object paths in the private bucket (CRM documents pattern).
async function signPaths(paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!supabaseReady || paths.length === 0) return out;
  try {
    const res = await fetch(`${supabaseConfig.url}/storage/v1/object/sign/${BUCKET}`, {
      method: "POST",
      headers: {
        apikey: supabaseConfig.key!,
        Authorization: `Bearer ${supabaseConfig.key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ expiresIn: 3600, paths }),
    });
    if (!res.ok) return out;
    const rows = (await res.json()) as { path?: string; signedURL?: string }[];
    for (const r of rows || []) {
      if (r?.path && r?.signedURL) {
        out.set(String(r.path), `${supabaseConfig.url}/storage/v1${r.signedURL}`);
      }
    }
  } catch {
    /* signing is best-effort; the record still lists without a URL */
  }
  return out;
}

/**
 * GET /api/affiliates/documents — own documents with signed read URLs,
 * computed expiry state, and per-document download counts (§11.06).
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const profile = await ownProfile(user.email);
    if (!profile) return NextResponse.json({ error: "no_application" }, { status: 403 });
    const docs = await pgQueryStrict<Record<string, unknown>>(
      `SELECT d.id, d.category, d.name, d.storage_path, d.source, d.version,
              d.expires_at, d.status, d.notes, d.created_at, d.updated_at,
              COALESCE(a.downloads, 0)::int AS downloads,
              a.last_accessed_at
         FROM public.affiliate_documents d
         LEFT JOIN (
           SELECT document_id, count(*) AS downloads, max(created_at) AS last_accessed_at
             FROM public.affiliate_document_access_log
            WHERE action = 'download' GROUP BY document_id
         ) a ON a.document_id = d.id
        WHERE d.affiliate_id = $1
        ORDER BY d.created_at DESC LIMIT 200`,
      [profile.id],
    );
    const paths = docs
      .map((d) => d.storage_path)
      .filter((p): p is string => typeof p === "string" && p.length > 0);
    const signed = await signPaths(paths);
    const now = Date.now();
    const out = docs.map((d) => ({
      ...d,
      storage_path: undefined,
      url: d.storage_path ? signed.get(String(d.storage_path)) ?? null : null,
      expired:
        d.status === "active" &&
        d.expires_at !== null &&
        new Date(String(d.expires_at)).getTime() < now,
    }));
    return NextResponse.json({ documents: out, categories: DOC_CATEGORIES });
  } catch {
    return NextResponse.json({ error: "documents_unavailable" }, { status: 503 });
  }
}

/**
 * POST /api/affiliates/documents — multipart upload: file + category +
 * name? + expires_at? + version? + notes?. The file goes to the private
 * bucket under the affiliate's own prefix; the record lands here.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "multipart_required" }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "file_required" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "file_too_large" }, { status: 413 });
  }
  const ext = fileExt(file.name);
  if (!ALLOWED_EXT.has(ext)) {
    return NextResponse.json({ error: "file_type_not_allowed" }, { status: 400 });
  }
  const categoryRaw = String(form.get("category") ?? "business");
  const category = (DOC_CATEGORIES as readonly string[]).includes(categoryRaw)
    ? categoryRaw
    : "business";
  const name = String(form.get("name") ?? "").trim().slice(0, 160) || file.name.slice(0, 160);
  const notes = String(form.get("notes") ?? "").trim().slice(0, 500) || null;
  const versionRaw = Number(form.get("version") ?? 1);
  const version = Number.isFinite(versionRaw) && versionRaw >= 1 ? Math.floor(versionRaw) : 1;
  let expiresAt: string | null = null;
  const expRaw = String(form.get("expires_at") ?? "");
  if (expRaw) {
    const d = new Date(expRaw);
    if (!Number.isNaN(d.getTime())) expiresAt = d.toISOString();
  }
  try {
    const profile = await ownProfile(user.email);
    if (!profile) return NextResponse.json({ error: "no_application" }, { status: 403 });
    if (!supabaseReady) {
      return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
    }
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-80);
    const storagePath = `${profile.id}/${randomUUID()}-${safeName}`;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const upRes = await fetch(
      `${supabaseConfig.url}/storage/v1/object/${BUCKET}/${storagePath}`,
      {
        method: "POST",
        headers: {
          apikey: supabaseConfig.key!,
          Authorization: `Bearer ${supabaseConfig.key}`,
          "Content-Type": file.type || "application/octet-stream",
          "x-upsert": "false",
        },
        body: bytes,
      },
    );
    if (!upRes.ok) {
      return NextResponse.json({ error: "upload_failed" }, { status: 502 });
    }
    const rows = await pgQueryStrict(
      `INSERT INTO public.affiliate_documents
         (tenant_id, affiliate_id, category, name, storage_path, source, version, expires_at, notes)
       VALUES ($1, $2, $3, $4, $5, 'upload', $6, $7, $8)
       RETURNING id, category, name, source, version, expires_at, status, created_at`,
      [MASTER_TENANT_ID, profile.id, category, name, storagePath, version, expiresAt, notes],
    );
    return NextResponse.json({ document: rows[0] });
  } catch {
    return NextResponse.json({ error: "documents_unavailable" }, { status: 503 });
  }
}

/** PATCH /api/affiliates/documents — rename, re-version, archive/reactivate own doc. */
export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const id = String(body.id ?? "");
  if (!id) return NextResponse.json({ error: "id_required" }, { status: 400 });
  const sets: string[] = [];
  const vals: unknown[] = [];
  const push = (col: string, v: unknown) => {
    vals.push(v);
    sets.push(`${col} = $${vals.length}`);
  };
  if (typeof body.name === "string" && body.name.trim()) push("name", body.name.trim().slice(0, 160));
  if (typeof body.category === "string" && (DOC_CATEGORIES as readonly string[]).includes(body.category)) {
    push("category", body.category);
  }
  if (body.status === "active" || body.status === "archived") push("status", body.status);
  if (typeof body.version === "number" && body.version >= 1) push("version", Math.floor(body.version));
  if (body.expires_at === null) push("expires_at", null);
  else if (body.expires_at) {
    const d = new Date(String(body.expires_at));
    if (!Number.isNaN(d.getTime())) push("expires_at", d.toISOString());
  }
  if (!sets.length) return NextResponse.json({ error: "nothing_to_update" }, { status: 400 });
  try {
    const profile = await ownProfile(user.email);
    if (!profile) return NextResponse.json({ error: "no_application" }, { status: 403 });
    vals.push(id, profile.id);
    const rows = await pgQueryStrict(
      `UPDATE public.affiliate_documents
          SET ${sets.join(", ")}, updated_at = now()
        WHERE id = $${vals.length - 1} AND affiliate_id = $${vals.length}
        RETURNING id, name, category, version, status, expires_at`,
      vals,
    );
    if (!rows.length) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ document: rows[0] });
  } catch {
    return NextResponse.json({ error: "documents_unavailable" }, { status: 503 });
  }
}

/** DELETE /api/affiliates/documents?id= — remove own doc record + stored file. */
export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!id) return NextResponse.json({ error: "id_required" }, { status: 400 });
  try {
    const profile = await ownProfile(user.email);
    if (!profile) return NextResponse.json({ error: "no_application" }, { status: 403 });
    const rows = await pgQueryStrict<{ storage_path: string | null }>(
      `SELECT storage_path FROM public.affiliate_documents WHERE id = $1 AND affiliate_id = $2`,
      [id, profile.id],
    );
    if (!rows.length) return NextResponse.json({ error: "not_found" }, { status: 404 });
    await pgQueryStrict(
      `DELETE FROM public.affiliate_document_access_log WHERE document_id = $1`,
      [id],
    );
    await pgQueryStrict(
      `DELETE FROM public.affiliate_documents WHERE id = $1 AND affiliate_id = $2`,
      [id, profile.id],
    );
    const path = rows[0].storage_path;
    if (path && supabaseReady) {
      await fetch(`${supabaseConfig.url}/storage/v1/object/${BUCKET}`, {
        method: "DELETE",
        headers: {
          apikey: supabaseConfig.key!,
          Authorization: `Bearer ${supabaseConfig.key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ prefixes: [path] }),
      }).catch(() => undefined);
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "documents_unavailable" }, { status: 503 });
  }
}
