import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";
import { orgIdForUser } from "@/lib/ads-server";

export const dynamic = "force-dynamic";

/**
 * /api/ads/markers — audio-visual sync markers (ad_markers, Z7). A
 * marker pins a moment (position seconds) on a piece of content — for
 * ads, the creative id is the content_ref — where the companion visual
 * changes. The table existed live with zero code references; the
 * companion pages were static shells. Reads/writes are scoped to
 * creatives on the org's campaigns.
 */
async function ownsCreative(userId: string, creativeId: string) {
  const organizationId = await orgIdForUser(userId);
  if (!organizationId) return false;
  const rows = await pgQueryStrict<{ id: string }>(
    `SELECT cr.id FROM public.ad_creatives cr
       JOIN public.ad_campaigns c ON c.id = cr.campaign_id
      WHERE cr.id = $1 AND c.organization_id = $2`,
    [creativeId, organizationId],
  );
  return rows.length > 0;
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const contentRef = new URL(req.url).searchParams.get("content_ref");
  if (!contentRef) return NextResponse.json({ error: "content_ref_required" }, { status: 400 });
  try {
    if (!(await ownsCreative(user.id, contentRef)))
      return NextResponse.json({ markers: [] });
    const markers = await pgQueryStrict(
      `SELECT id, content_ref, position, type, duration, enabled, created_at, updated_at
         FROM public.ad_markers
        WHERE content_ref = $1
        ORDER BY position ASC
        LIMIT 200`,
      [contentRef],
    );
    return NextResponse.json({ markers });
  } catch {
    return NextResponse.json({ error: "markers_unavailable" }, { status: 503 });
  }
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const contentRef = String(body.content_ref ?? "");
  const position = Number(body.position);
  if (!contentRef || !Number.isFinite(position) || position < 0)
    return NextResponse.json({ error: "content_ref_and_position_required" }, { status: 400 });
  try {
    if (!(await ownsCreative(user.id, contentRef)))
      return NextResponse.json({ error: "creative_not_found" }, { status: 404 });
    const rows = await pgQueryStrict(
      `INSERT INTO public.ad_markers (content_ref, position, type, duration, enabled)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, content_ref, position, type, duration, enabled, created_at, updated_at`,
      [
        contentRef,
        position,
        body.type ? String(body.type) : "companion_swap",
        body.duration == null ? null : Number(body.duration),
        body.enabled !== false,
      ],
    );
    return NextResponse.json({ marker: rows[0] });
  } catch {
    return NextResponse.json({ error: "marker_create_unavailable" }, { status: 503 });
  }
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id_required" }, { status: 400 });
  try {
    const organizationId = await orgIdForUser(user.id);
    if (!organizationId) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const rows = await pgQueryStrict(
      `DELETE FROM public.ad_markers m
        USING public.ad_creatives cr, public.ad_campaigns c
        WHERE m.id = $1 AND m.content_ref = cr.id AND cr.campaign_id = c.id
          AND c.organization_id = $2
        RETURNING m.id`,
      [id, organizationId],
    );
    if (!rows[0]) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ deleted: true });
  } catch {
    return NextResponse.json({ error: "marker_delete_unavailable" }, { status: 503 });
  }
}
