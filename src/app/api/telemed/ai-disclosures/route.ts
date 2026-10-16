import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { withPg } from "@/lib/crm/enterprise";
import { sessionForSiteFlow } from "@/lib/portal-session-scope";

export const dynamic = "force-dynamic";

// J6 · Telemedicine AI-disclosure acknowledgment — the recording leg for
// telemed actors. The signed-in identity is resolved to its telemed home:
// clinical.veterinarians (vet) or clinical.pharmacy_profiles (pharmacy).
// The record lands in public.telemed_ai_disclosure_acks (migration
// 20261093), once per (actor, feature) — re-posting returns the existing
// record. An identity with no telemed home gets an honest 403.

export async function POST(req: NextRequest) {
  const { user } = await sessionForSiteFlow();
  if (!user) {
    return NextResponse.json({ error: "not_signed_in", code: "NO_SESSION" }, { status: 401 });
  }
  const b = await req.json().catch(() => ({}));
  const feature = String(b.feature || "").trim();
  if (!feature) {
    return NextResponse.json({ error: "feature is required" }, { status: 400 });
  }
  const tenant = resolveTenantId(req);
  const authUserId = String((user as any).authUserId || "");
  if (!authUserId) {
    return NextResponse.json({ error: "no_actor_identity" }, { status: 403 });
  }
  try {
    const out = await withPg(async (c) => {
      let actorType: "vet" | "pharmacy" | null = null;
      const { rows: vet } = await c.query(
        `SELECT id FROM clinical.veterinarians WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
        [tenant, authUserId]
      );
      if (vet[0]) actorType = "vet";
      if (!actorType) {
        const { rows: pharm } = await c.query(
          `SELECT id FROM clinical.pharmacy_profiles WHERE tenant_id = $1 AND portal_user_id = $2::uuid LIMIT 1`,
          [tenant, authUserId]
        );
        if (pharm[0]) actorType = "pharmacy";
      }
      if (!actorType) {
        return NextResponse.json(
          { error: "This identity has no telemedicine actor record (vet or pharmacy)." },
          { status: 403 }
        );
      }
      const existing = await c.query(
        `SELECT id, feature, acknowledged_at FROM public.telemed_ai_disclosure_acks
          WHERE tenant_id = $1 AND user_id = $2::uuid AND feature = $3 LIMIT 1`,
        [tenant, authUserId, feature]
      );
      if (existing.rows[0]) {
        return NextResponse.json({ acknowledgment: existing.rows[0], already: true, actor_type: actorType });
      }
      const { rows } = await c.query(
        `INSERT INTO public.telemed_ai_disclosure_acks (tenant_id, user_id, actor_type, feature, acknowledged_at)
         VALUES ($1, $2::uuid, $3, $4, now())
         RETURNING id, feature, acknowledged_at`,
        [tenant, authUserId, actorType, feature]
      );
      return NextResponse.json({ acknowledgment: rows[0], already: false, actor_type: actorType }, { status: 201 });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  } catch (e: any) {
    return NextResponse.json(
      { error: "acknowledgment failed (is migration 20261093 applied?)" },
      { status: 500 }
    );
  }
}
