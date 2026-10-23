import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

/**
 * PUT /api/affiliates/profile — the affiliate edits their own profile:
 * display name, bio, niche (creator type / platform as declared at
 * application), audience size. Status and tier are program decisions
 * and are NOT writable here — they change at the admin desk.
 */
export async function PUT(req: Request) {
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
  const clean = (v: unknown, max: number) => {
    const s = String(v ?? "").trim().slice(0, max);
    return s || null;
  };
  const displayName = clean(body.display_name, 120);
  const bio = clean(body.bio, 1000);
  const niche = clean(body.niche, 200);
  const audienceSize = clean(body.audience_size, 120);
  try {
    const rows = await pgQueryStrict(
      `UPDATE public.affiliate_profiles
          SET display_name = COALESCE($1, display_name),
              bio = $2,
              niche = COALESCE($3, niche),
              audience_size = $4,
              updated_at = now()
        WHERE email = $5
        RETURNING id, email, display_name, status, tier, niche, audience_size, bio, created_at`,
      [displayName, bio, niche, audienceSize, user.email.toLowerCase()],
    );
    if (!rows.length) {
      return NextResponse.json({ error: "no_application" }, { status: 403 });
    }
    return NextResponse.json({ profile: rows[0] });
  } catch {
    return NextResponse.json({ error: "profile_unavailable" }, { status: 503 });
  }
}
