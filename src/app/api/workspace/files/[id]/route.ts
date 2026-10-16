import { NextRequest, NextResponse } from "next/server";
import { pgQuery } from "@/lib/pg";
import { supabaseConfig, supabaseReady } from "@/lib/repo";
import { classroomLearner } from "@/lib/lms/classroom";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/workspace/files/[id] — serves a canvas workspace file:
// owner-checked against lms.file_uploads, then a 302 to a signed URL
// for the stored object — the same storage_path convention as
// /api/customer/learn/files (bytes live in the customer-documents
// bucket; file_uploads.storage_path arrives with migration 20261098).

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const learner = await classroomLearner();
  if (!learner) return new NextResponse("Not signed in", { status: 401 });
  const { id } = await params;
  if (!UUID_RE.test(id)) return new NextResponse("Not found", { status: 404 });

  const cols = await pgQuery<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'lms' AND table_name = 'file_uploads'
        AND column_name = 'storage_path'`,
    [],
  ).catch(() => [] as { column_name: string }[]);
  if (!cols.length) return new NextResponse("Not found", { status: 404 });

  const rows = await pgQuery<{ storage_path: string | null }>(
    `SELECT storage_path FROM lms.file_uploads
      WHERE id = $1::uuid AND user_id = $2 LIMIT 1`,
    [id, learner.userId],
  ).catch(() => [] as { storage_path: string | null }[]);
  const path = rows[0]?.storage_path ? String(rows[0].storage_path) : null;
  if (!path) return new NextResponse("Not found", { status: 404 });
  if (/^https?:\/\//i.test(path)) return NextResponse.redirect(path);
  if (!supabaseReady) return new NextResponse("Storage unavailable", { status: 501 });

  const signRes = await fetch(
    `${supabaseConfig.url}/storage/v1/object/sign/customer-documents`,
    {
      method: "POST",
      headers: {
        apikey: supabaseConfig.key ?? "",
        Authorization: `Bearer ${supabaseConfig.key ?? ""}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ expiresIn: 300, paths: [path] }),
    },
  );
  if (!signRes.ok) return new NextResponse("Download failed", { status: 502 });
  const signed = (await signRes.json().catch(() => null)) as
    | { path?: string; signedURL?: string }[]
    | null;
  const entry = Array.isArray(signed) ? signed.find((s) => s.path === path) : null;
  if (!entry?.signedURL) return new NextResponse("Download failed", { status: 502 });
  return NextResponse.redirect(`${supabaseConfig.url}/storage/v1${entry.signedURL}`);
}
