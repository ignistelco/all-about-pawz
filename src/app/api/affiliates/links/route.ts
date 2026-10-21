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
      `INSERT INTO public.affiliate_links (tenant_id, affiliate_id, code, destination, label)
       VALUES ($1, $2, $3, $4, $5) RETURNING id, code, destination, label, active, created_at`,
      [MASTER_TENANT_ID, profile.id, code, destination, label || null],
    );
    // Webhook emission — fire-and-forget, the response never waits on hooks.
    const link = rows[0] as
      | { id: string; code: string; destination: string; label: string | null }
      | undefined;
    if (link) {
      void sendAffiliateEvent(profile.id, "link.created", {
        link_id: link.id,
        code: link.code,
        destination: link.destination,
        label: link.label,
      });
    }
    return NextResponse.json({ link: rows[0] });
  } catch {
    return NextResponse.json({ error: "links_unavailable" }, { status: 503 });
  }
}
