import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";
import { orgIdForUser } from "@/lib/ads-server";

export const dynamic = "force-dynamic";

/**
 * /api/ads/creatives/[id] — single-creative writes (Z6/Z7). The
 * creatives route only ever listed and created; the library detail,
 * companion editor, and bulk tools had nothing to write to. PATCH
 * covers the creative's own fields (headline/body/cta/link, image,
 * audio, companion image, AV-sync flag, status); DELETE removes the
 * creative (splits referencing it are cleaned up by the splits route's
 * replace semantics; analytics history stays, keyed by creative id).
 */
async function loadOwned(userId: string, id: string) {
  const organizationId = await orgIdForUser(userId);
  if (!organizationId) return null;
  const rows = await pgQueryStrict<{ id: string }>(
    `SELECT cr.id FROM public.ad_creatives cr
       JOIN public.ad_campaigns c ON c.id = cr.campaign_id
      WHERE cr.id = $1 AND c.organization_id = $2`,
    [id, organizationId],
  );
  return rows[0] ?? null;
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const FIELDS = [
    "headline",
    "body",
    "cta",
    "link_url",
    "destination_url",
    "image_url",
    "audio_url",
    "companion_image",
    "logo",
    "status",
  ] as const;
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const f of FIELDS) {
    if (body[f] !== undefined) {
      values.push(body[f] === null ? null : String(body[f]));
      sets.push(`${f} = $${values.length}`);
    }
  }
  if (body.av_sync !== undefined) {
    values.push(body.av_sync === true);
    sets.push(`av_sync = $${values.length}`);
  }
  if (body.companion_creative_id !== undefined) {
    values.push(body.companion_creative_id === null ? null : String(body.companion_creative_id));
    sets.push(`companion_creative_id = $${values.length}`);
  }
  if (!sets.length) return NextResponse.json({ error: "nothing_to_update" }, { status: 400 });
  try {
    if (!(await loadOwned(user.id, id)))
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    values.push(id);
    const rows = await pgQueryStrict(
      `UPDATE public.ad_creatives SET ${sets.join(", ")}, updated_at = now()
        WHERE id = $${values.length}
        RETURNING id, campaign_id, headline, body, cta, link_url, destination_url,
                  image_url, audio_url, companion_image, companion_creative_id,
                  av_sync, logo, status, impressions, clicks, created_at, updated_at`,
      values,
    );
    return NextResponse.json({ creative: rows[0] });
  } catch {
    return NextResponse.json({ error: "creative_update_unavailable" }, { status: 503 });
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  try {
    if (!(await loadOwned(user.id, id)))
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    await pgQueryStrict(`DELETE FROM public.ad_campaign_splits WHERE creative_id = $1`, [id]);
    await pgQueryStrict(`DELETE FROM public.ad_creatives WHERE id = $1`, [id]);
    return NextResponse.json({ deleted: true });
  } catch {
    return NextResponse.json({ error: "creative_delete_unavailable" }, { status: 503 });
  }
}
