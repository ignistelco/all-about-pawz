import { NextResponse } from "next/server";
import { sessionForSiteFlow } from "@/lib/portal-session-scope";
import { resolveTelemedContext } from "@/lib/telemed/server";
import { withPg } from "@/lib/crm/enterprise";
import { featureFlagsForAudience } from "@/lib/admin/feature-flags";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/telemed/flags — K5 · Feature Flags, the TELEMEDICINE PORTAL
// consumer. The admin desk records per-tenant flags in
// platform_feature_flags (audience 'vet'); until this route existed
// nothing in the telemedicine portal ever read them — a vet flag
// could be set and change nothing (census K5). This endpoint resolves
// the tenant's vet flags (the tenant's 'global' rows fall back per
// key — the tree's "Global features → all four portals" leaf rides
// the same read) for the signed-in portal user. Absence reads OFF: a
// key an admin never recorded is simply absent.
//
// Identity + tenant follow the telemed modules endpoint's pattern
// (/api/telemed/modules): the portal session resolves the user, and
// resolveTelemedContext resolves their telemedicine tenant.
// ============================================================================

export async function GET() {
  try {
    const { user } = await sessionForSiteFlow();
    if (!user) {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    }
    const ctx = await resolveTelemedContext(user);

    const flags = await withPg(async (c) => featureFlagsForAudience(c, ctx.tenantId, "vet"));
    if (!flags) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json({ audience: "vet", flags });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load feature flags" },
      { status: 500 },
    );
  }
}
