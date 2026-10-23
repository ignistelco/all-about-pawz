import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { MASTER_TENANT_ID } from "@/lib/site-tenant";
import { sendAffiliateEvent } from "@/lib/affiliate-hooks";

export const dynamic = "force-dynamic";

/**
 * POST /api/affiliates/apply — public affiliate application.
 *
 * Dual-sided by design: every application lands in TWO places —
 *   1. public.affiliate_profiles (status 'pending') — the affiliate's own
 *      record, claimed by email when they later sign in.
 *   2. public.crm_leads (lead_source 'partner_affiliate', status 'new') —
 *      the global admin's CRM queue, where the team reviews and approves.
 * Approval = flipping affiliate_profiles.status to 'active' (admin side);
 * the affiliate dashboard unlocks on that status.
 */
export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const name = String(body.name ?? "").trim();
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return NextResponse.json(
      { error: "name_and_valid_email_required" },
      { status: 400 },
    );
  }
  const handle = String(body.handle ?? "").trim();
  const platform = String(body.platform ?? "").trim();
  const audience = String(body.audience ?? "").trim();
  const kind = String(body.kind ?? "").trim();
  const about = String(body.about ?? "").trim();
  const niche = [kind, platform].filter(Boolean).join(" · ");

  try {
    const existing = await pgQueryStrict<{ id: string; status: string }>(
      `SELECT id, status FROM public.affiliate_profiles WHERE email = $1 LIMIT 1`,
      [email],
    );
    if (existing.length) {
      // Already on file — answer with the application's REAL status
      // (an approved affiliate re-applying is not "pending", and a
      // rejected applicant is not told their review is still open).
      return NextResponse.json({ ok: true, status: existing[0].status });
    }
    if (!existing.length) {
      const created = await pgQueryStrict<{ id: string }>(
        `INSERT INTO public.affiliate_profiles
           (tenant_id, email, display_name, status, niche, audience_size, bio)
         VALUES ($1, $2, $3, 'pending', $4, $5, $6) RETURNING id`,
        [MASTER_TENANT_ID, email, name, niche || null, audience || null, about || null],
      );
      await pgQueryStrict(
        `INSERT INTO public.crm_leads
           (tenant_id, status, contact_name, email, lead_source, lead_type, notes)
         VALUES ($1, 'new', $2, $3, 'partner_affiliate', 'affiliate', $4)`,
        [
          MASTER_TENANT_ID,
          name,
          email,
          [
            `Affiliate application via /affiliate`,
            handle && `Handle/site: ${handle}`,
            platform && `Platform: ${platform}`,
            audience && `Audience: ${audience}`,
            kind && `Creator type: ${kind}`,
            about && `About: ${about}`,
          ]
            .filter(Boolean)
            .join("\n"),
        ],
      );
      // Webhook emission — fire-and-forget; a brand-new applicant has no
      // subscriptions yet, but the pipeline fires correctly regardless.
      if (created[0]?.id) {
        void sendAffiliateEvent(created[0].id, "application.submitted", {
          email,
          name,
          status: "pending",
          niche: niche || null,
          audience_size: audience || null,
        });
      }
    }
    return NextResponse.json({ ok: true, status: "pending" });
  } catch {
    return NextResponse.json({ error: "apply_unavailable" }, { status: 503 });
  }
}
