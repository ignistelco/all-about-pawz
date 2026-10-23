import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME, verifySessionToken, sessionFromPayload } from "@/lib/pawz-auth";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { featureFlagsForAudience } from "@/lib/admin/feature-flags";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/customer/flags — K5 · Feature Flags, the CUSTOMER PORTAL
// consumer. The admin desk records per-tenant flags in
// platform_feature_flags (audience 'customer'); until this route
// existed nothing in the customer portal ever read them — a customer
// flag could be set and change nothing (census K5). This endpoint
// resolves the tenant's customer flags (the tenant's 'global' rows
// fall back per key — the tree's "Global features → all four portals"
// leaf rides the same read) for the signed-in customer. Absence reads
// OFF: a key an admin never recorded is simply absent.
//
// Auth: pawz_session cookie (the customer account pattern, same as
// /api/customer/preferences).
// ============================================================================

async function sessionUser() {
  const cookieStore = await cookies();
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (payload) return sessionFromPayload(payload);
  return null;
}

export async function GET(req: NextRequest) {
  try {
    const user = await sessionUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    const tenant = resolveTenantId(req);

    const flags = await withPg(async (c) => featureFlagsForAudience(c, tenant, "customer"));
    if (!flags) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json({ audience: "customer", flags });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load feature flags" },
      { status: 500 },
    );
  }
}
