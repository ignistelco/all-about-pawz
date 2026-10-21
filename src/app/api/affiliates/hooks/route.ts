import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { pgQueryStrict } from "@/lib/pg";
import { MASTER_TENANT_ID } from "@/lib/site-tenant";
import { getCurrentUser } from "@/lib/auth/server";
import { AFFILIATE_EVENTS } from "@/lib/affiliate-hooks";

export const dynamic = "force-dynamic";

async function ownProfile(email: string) {
  const rows = await pgQueryStrict<{ id: string; status: string }>(
    `SELECT id, status FROM public.affiliate_profiles WHERE email = $1 LIMIT 1`,
    [email.toLowerCase()],
  );
  return rows[0] ?? null;
}

/**
 * GET /api/affiliates/hooks — the signed-in affiliate's webhook
 * subscriptions (secret withheld here; it is returned once at creation)
 * plus their last 20 deliveries across all subscriptions.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const profile = await ownProfile(user.email);
    if (!profile) return NextResponse.json({ error: "no_application" }, { status: 403 });
    const [subscriptions, deliveries] = await Promise.all([
      pgQueryStrict(
        `SELECT id, url, events, active, created_at
           FROM public.affiliate_webhook_subscriptions
          WHERE affiliate_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [profile.id],
      ),
      pgQueryStrict(
        `SELECT d.id, d.subscription_id, d.event, d.status, d.response_code, d.error, d.created_at
           FROM public.affiliate_webhook_deliveries d
           JOIN public.affiliate_webhook_subscriptions s ON s.id = d.subscription_id
          WHERE s.affiliate_id = $1 ORDER BY d.created_at DESC LIMIT 20`,
        [profile.id],
      ),
    ]);
    return NextResponse.json({ subscriptions, deliveries });
  } catch {
    return NextResponse.json({ error: "hooks_unavailable" }, { status: 503 });
  }
}

/**
 * POST /api/affiliates/hooks — register a webhook subscription.
 * Body { url, events[] }. The signing secret is generated server-side
 * and returned in this response; it is not exposed again by GET.
 */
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
  const url = String(body.url ?? "").trim();
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return NextResponse.json({ error: "valid_url_required" }, { status: 400 });
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return NextResponse.json({ error: "valid_url_required" }, { status: 400 });
  }
  const requested = Array.isArray(body.events)
    ? body.events.map((e) => String(e))
    : [];
  const events = requested.filter((e) =>
    (AFFILIATE_EVENTS as readonly string[]).includes(e),
  );
  if (requested.length && !events.length) {
    return NextResponse.json({ error: "invalid_events" }, { status: 400 });
  }
  const finalEvents = events.length ? events : [...AFFILIATE_EVENTS];
  try {
    const profile = await ownProfile(user.email);
    if (!profile) return NextResponse.json({ error: "no_application" }, { status: 403 });
    const secret = `whsec_${randomBytes(24).toString("hex")}`;
    const rows = await pgQueryStrict(
      `INSERT INTO public.affiliate_webhook_subscriptions
         (tenant_id, affiliate_id, url, events, secret)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, url, events, secret, active, created_at`,
      [MASTER_TENANT_ID, profile.id, url, finalEvents, secret],
    );
    return NextResponse.json({ subscription: rows[0] });
  } catch {
    return NextResponse.json({ error: "hooks_unavailable" }, { status: 503 });
  }
}

/** DELETE /api/affiliates/hooks?id= — remove one of the affiliate's own subscriptions. */
export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id_required" }, { status: 400 });
  try {
    const profile = await ownProfile(user.email);
    if (!profile) return NextResponse.json({ error: "no_application" }, { status: 403 });
    // Deliveries go with the subscription (log rows are meaningless orphaned).
    await pgQueryStrict(
      `DELETE FROM public.affiliate_webhook_deliveries
        WHERE subscription_id IN (
          SELECT id FROM public.affiliate_webhook_subscriptions
           WHERE id = $1 AND affiliate_id = $2)`,
      [id, profile.id],
    );
    await pgQueryStrict(
      `DELETE FROM public.affiliate_webhook_subscriptions
        WHERE id = $1 AND affiliate_id = $2`,
      [id, profile.id],
    );
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "hooks_unavailable" }, { status: 503 });
  }
}
