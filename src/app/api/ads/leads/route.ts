import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { MASTER_TENANT_ID } from "@/lib/site-tenant";
import { getCurrentUser } from "@/lib/auth/server";
import { orgIdForUser } from "@/lib/ads-server";

export const dynamic = "force-dynamic";

/**
 * /api/ads/leads — AA3/AA4.
 * GET: the advertiser-facing lead list (signed-in), newest first, with
 *      campaign names, from public.ad_leads.
 * POST (public): lead capture from a served lead-generation creative —
 *      body { creative_id?, campaign_id?, name?, first_name?, last_name?,
 *      email, phone?, source? }. Inserts the lead (status 'new') and
 *      records a conversion event in ad_analytics. This is the form the
 *      AdSlot renders for lead_generation campaigns.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    // Org-scoped like every other advertiser read (B11.3 discipline):
    // an advertiser sees leads from their own campaigns only.
    const organizationId = await orgIdForUser(user.id);
    if (!organizationId) return NextResponse.json({ leads: [] });
    const leads = await pgQueryStrict(
      `SELECT l.id, l.first_name, l.last_name, l.email, l.phone, l.source,
              l.status, l.created_at, l.campaign_id, c.name AS campaign_name
         FROM public.ad_leads l
         JOIN public.ad_campaigns c ON c.id = l.campaign_id
        WHERE c.tenant_id = $1 AND c.organization_id = $2
        ORDER BY l.created_at DESC
        LIMIT 200`,
      [MASTER_TENANT_ID, organizationId],
    );
    return NextResponse.json({ leads });
  } catch {
    return NextResponse.json({ error: "leads_unavailable" }, { status: 503 });
  }
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return NextResponse.json({ error: "valid_email_required" }, { status: 400 });
  }
  const fullName = String(body.name ?? "").trim();
  const [firstFromName, ...rest] = fullName.split(/\s+/);
  const firstName =
    String(body.first_name ?? "").trim() || firstFromName || null;
  const lastName =
    String(body.last_name ?? "").trim() || rest.join(" ") || null;
  const phone = String(body.phone ?? "").trim() || null;
  const source = String(body.source ?? "ad_form").trim() || "ad_form";
  const creativeId = String(body.creative_id ?? "").trim() || null;
  let campaignId = String(body.campaign_id ?? "").trim() || null;

  try {
    if (!campaignId && creativeId) {
      const rows = await pgQueryStrict<{ campaign_id: string }>(
        `SELECT campaign_id FROM public.ad_creatives WHERE id = $1 LIMIT 1`,
        [creativeId],
      );
      campaignId = rows[0]?.campaign_id ?? null;
    }
    if (!campaignId) {
      return NextResponse.json({ error: "campaign_not_found" }, { status: 404 });
    }
    const inserted = await pgQueryStrict<{ id: string }>(
      `INSERT INTO public.ad_leads
         (campaign_id, first_name, last_name, email, phone, source, status, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, 'new', $7::jsonb)
       RETURNING id`,
      [
        campaignId,
        firstName,
        lastName,
        email,
        phone,
        source,
        JSON.stringify({ creative_id: creativeId }),
      ],
    );
    pgQueryStrict(
      `INSERT INTO public.ad_analytics
         (campaign_id, creative_id, event_type, placement, impressions, clicks, reach, spend, conversions)
       VALUES ($1, $2, 'conversion', $3, 0, 0, 0, 0, 1)`,
      [campaignId, creativeId, source],
    ).catch(() => undefined);
    return NextResponse.json({ ok: true, lead_id: inserted[0]?.id ?? null });
  } catch {
    return NextResponse.json({ error: "lead_capture_unavailable" }, { status: 503 });
  }
}
