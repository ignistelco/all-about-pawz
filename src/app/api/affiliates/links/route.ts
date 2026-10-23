import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { pgQueryStrict } from "@/lib/pg";
import { MASTER_TENANT_ID } from "@/lib/site-tenant";
import { getCurrentUser } from "@/lib/auth/server";
import { sendAffiliateEvent } from "@/lib/affiliate-hooks";

export const dynamic = "force-dynamic";

/** POST /api/affiliates/links — create a tracking link for the signed-in affiliate. */
export async function POST(req: Request) {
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
  const destination = String(body.destination ?? "").trim();
  const label = String(body.label ?? "").trim();
  const subId = String(body.sub_id ?? "").trim().slice(0, 64);
  if (!destination.startsWith("/") && !/^https?:\/\//i.test(destination)) {
    return NextResponse.json({ error: "destination_required" }, { status: 400 });
  }
  try {
    const profiles = await pgQueryStrict<{ id: string; status: string }>(
      `SELECT id, status FROM public.affiliate_profiles WHERE email = $1 LIMIT 1`,
      [user.email.toLowerCase()],
    );
    const profile = profiles[0];
    if (!profile) return NextResponse.json({ error: "no_application" }, { status: 403 });
    if (profile.status !== "active" && profile.status !== "approved") {
      return NextResponse.json({ error: "not_approved" }, { status: 403 });
    }
    const code = randomBytes(5).toString("hex");
    const rows = await pgQueryStrict(
      `INSERT INTO public.affiliate_links (tenant_id, affiliate_id, code, destination, label, sub_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, code, destination, label, sub_id, active, created_at`,
      [MASTER_TENANT_ID, profile.id, code, destination, label || null, subId || null],
    );
    // Webhook emission — fire-and-forget, the response never waits on hooks.
    const link = rows[0] as
      | { id: string; code: string; destination: string; label: string | null; sub_id: string | null }
      | undefined;
    if (link) {
      void sendAffiliateEvent(profile.id, "link.created", {
        link_id: link.id,
        code: link.code,
        destination: link.destination,
        label: link.label,
        sub_id: link.sub_id,
      });
    }
    return NextResponse.json({ link: rows[0] });
  } catch {
    return NextResponse.json({ error: "links_unavailable" }, { status: 503 });
  }
}

async function ownApprovedProfile(email: string) {
  const profiles = await pgQueryStrict<{ id: string; status: string }>(
    `SELECT id, status FROM public.affiliate_profiles WHERE email = $1 LIMIT 1`,
    [email.toLowerCase()],
  );
  return profiles[0] ?? null;
}

/**
 * PATCH /api/affiliates/links — edit one of the affiliate's own links:
 * label, sub_id, active. The code and destination are the link's
 * identity and do not change; a new destination means a new link.
 */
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
  try {
    const profile = await ownApprovedProfile(user.email);
    if (!profile) return NextResponse.json({ error: "no_application" }, { status: 403 });
    const rows = await pgQueryStrict(
      `UPDATE public.affiliate_links
          SET label = CASE WHEN $1::boolean THEN $2 ELSE label END,
              sub_id = CASE WHEN $3::boolean THEN $4 ELSE sub_id END,
              active = CASE WHEN $5::boolean THEN $6 ELSE active END
        WHERE id = $7 AND affiliate_id = $8
        RETURNING id, code, destination, label, sub_id, active, created_at`,
      [
        "label" in body,
        "label" in body ? String(body.label ?? "").trim() || null : null,
        "sub_id" in body,
        "sub_id" in body ? String(body.sub_id ?? "").trim().slice(0, 64) || null : null,
        "active" in body,
        "active" in body ? Boolean(body.active) : null,
        id,
        profile.id,
      ],
    );
    if (!rows.length) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ link: rows[0] });
  } catch {
    return NextResponse.json({ error: "links_unavailable" }, { status: 503 });
  }
}

/**
 * DELETE /api/affiliates/links?id= — retire one of the affiliate's own
 * links. A link with clicks is deactivated (its click history is the
 * attribution record and stays); a link with no clicks is deleted.
 */
export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id_required" }, { status: 400 });
  try {
    const profile = await ownApprovedProfile(user.email);
    if (!profile) return NextResponse.json({ error: "no_application" }, { status: 403 });
    const clicks = await pgQueryStrict<{ n: number }>(
      `SELECT count(*)::int AS n FROM public.affiliate_clicks WHERE link_id = $1`,
      [id],
    );
    if ((clicks[0]?.n ?? 0) > 0) {
      await pgQueryStrict(
        `UPDATE public.affiliate_links SET active = false WHERE id = $1 AND affiliate_id = $2`,
        [id, profile.id],
      );
      return NextResponse.json({ ok: true, deactivated: true });
    }
    await pgQueryStrict(
      `DELETE FROM public.affiliate_links WHERE id = $1 AND affiliate_id = $2`,
      [id, profile.id],
    );
    return NextResponse.json({ ok: true, deleted: true });
  } catch {
    return NextResponse.json({ error: "links_unavailable" }, { status: 503 });
  }
}
