import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";
import { supabaseConfig, supabaseReady } from "@/lib/repo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// §11.06 Document access log — every download of a vault document writes
// an affiliate_document_access_log row BEFORE the redirect to a fresh
// signed URL, so the vault carries a real access history (who, what,
// when) rather than silent file reads.
// ============================================================================

const BUCKET = "affiliate-documents";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  try {
    const profiles = await pgQueryStrict<{ id: string }>(
      `SELECT id FROM public.affiliate_profiles WHERE email = $1 LIMIT 1`,
      [user.email.toLowerCase()],
    );
    const profile = profiles[0];
    if (!profile) return NextResponse.json({ error: "no_application" }, { status: 403 });
    const docs = await pgQueryStrict<{ storage_path: string | null }>(
      `SELECT storage_path FROM public.affiliate_documents
        WHERE id = $1 AND affiliate_id = $2 LIMIT 1`,
      [id, profile.id],
    );
    const doc = docs[0];
    if (!doc?.storage_path) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }
    if (!supabaseReady) {
      return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
    }
    const res = await fetch(`${supabaseConfig.url}/storage/v1/object/sign/${BUCKET}`, {
      method: "POST",
      headers: {
        apikey: supabaseConfig.key!,
        Authorization: `Bearer ${supabaseConfig.key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ expiresIn: 600, paths: [doc.storage_path] }),
    });
    if (!res.ok) {
      return NextResponse.json({ error: "sign_failed" }, { status: 502 });
    }
    const rows = (await res.json()) as { signedURL?: string }[];
    const signed = rows?.[0]?.signedURL;
    if (!signed) {
      return NextResponse.json({ error: "sign_failed" }, { status: 502 });
    }
    await pgQueryStrict(
      `INSERT INTO public.affiliate_document_access_log (document_id, affiliate_id, action)
       VALUES ($1, $2, 'download')`,
      [id, profile.id],
    );
    const url = `${supabaseConfig.url}/storage/v1${signed}`;
    return NextResponse.redirect(new URL(url, req.url), 302);
  } catch {
    return NextResponse.json({ error: "documents_unavailable" }, { status: 503 });
  }
}
