import { NextResponse } from "next/server";
import { sessionForSiteFlow } from "@/lib/portal-session-scope";
import { resolveTelemedContext } from "@/lib/telemed/server";
import { telemedSections } from "@/lib/telemed/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/telemed/modules — the telemedicine portal's DB-driven nav +
// role source (Telemedicine Portal tree §1.1/§1.6).
//
// The portal resolves who the signed-in person is from their records —
// portal_users role + grants, the veterinarians roster row, the partner
// profiles, and the partner applications under their email of record —
// and returns the role, the records, the join-track stages, and the
// section list the shell renders. An account with no telemedicine
// footprint resolves role "none": it sees the overview and the join
// tracks, nothing partner-only. The session cookie is portal-agnostic
// (any door's sign-in carries it); access to data is scoped here, by
// identity, at the query level.
// ============================================================================

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}

export async function GET() {
  try {
    const { user } = await sessionForSiteFlow();
    if (!user) return noStore({ error: "Sign in required." }, 401);

    const ctx = await resolveTelemedContext(user);
    return noStore({
      role: ctx.role,
      scope: ctx.scope,
      email: ctx.email,
      tenantId: ctx.tenantId,
      portalUser: ctx.portalUser
        ? {
            id: ctx.portalUser.id,
            roleType: ctx.portalUser.role_type,
            portal: ctx.portalUser.portal,
            displayName: ctx.portalUser.display_name,
          }
        : null,
      grants: ctx.grants,
      actions: ctx.actions,
      veterinarian: ctx.veterinarian,
      vetProfile: ctx.vetProfile,
      pharmacyProfile: ctx.pharmacyProfile,
      vetApplication: ctx.vetApplication,
      pharmacyApplication: ctx.pharmacyApplication,
      vetStage: ctx.vetStage,
      pharmacyStage: ctx.pharmacyStage,
      sections: telemedSections(ctx.role),
    });
  } catch (e) {
    console.error("[telemed/modules GET]", e);
    return noStore({ error: "Failed to load telemedicine portal state." }, 500);
  }
}
