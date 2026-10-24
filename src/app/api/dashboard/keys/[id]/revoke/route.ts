import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { createServerSupabase } from "@/lib/auth/server";

/**
 * POST /api/dashboard/keys/[id]/revoke
 * Marks the key as revoked (soft delete — kept for audit). The hashed_key
 * stays in the table so the gateway can still recognize attempts to use a
 * revoked key and reject them with a clear error.
 *
 * RLS policy `api_keys_update_own` ensures we can only update rows where
 * userId = auth.uid(). If the caller tries to revoke someone else's key,
 * the update affects 0 rows and we return 404.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id } = await params;

  const supabase = await createServerSupabase();

  // Check the key exists + belongs to the caller (RLS scopes the query)
  const { data: key, error: findErr } = await supabase
    .from("api_keys")
    .select("id, revoked, revoked_at, label")
    .eq("id", id)
    .maybeSingle();

  if (findErr) { console.error("[dashboard] request failed:", findErr); return NextResponse.json({ error: "Something went wrong on our end. Please try again." }, { status: 500 }); }
  if (!key) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (key.revoked) return NextResponse.json({ ok: true }); // idempotent

  const { error: updateErr } = await supabase
    .from("api_keys")
    .update({ revoked: true, revoked_at: new Date().toISOString() })
    .eq("id", id);

  if (updateErr) { console.error("[dashboard] request failed:", updateErr); return NextResponse.json({ error: "Something went wrong on our end. Please try again." }, { status: 500 }); }

  return NextResponse.json({ ok: true });
}
