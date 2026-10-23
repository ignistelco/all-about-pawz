import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import { featureFlagsForAudience } from "@/lib/admin/feature-flags";

export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/employee/flags — K5 · Feature Flags, the EMPLOYEE PORTAL
// consumer. The admin desk records per-tenant flags in
// platform_feature_flags (audience 'employee'); until this route
// existed nothing in the employee portal ever read them — an employee
// flag could be set and change nothing (census K5). This endpoint
// resolves the tenant's employee flags (the tenant's 'global' rows
// fall back per key — the tree's "Global features → all four portals"
// leaf rides the same read) for the signed-in staff member. Absence
// reads OFF: a key an admin never recorded is simply absent.
//
// Auth + tenant follow the employee modules endpoint's pattern
// (/api/employee/modules): the staff session resolves the user, and
// the tenant resolves from the signed session / bound selection.
// ============================================================================

export async function GET(req: NextRequest) {
  try {
    const userId = await employeeUserId();
    if (!userId) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    const tenant = resolveTenantId(req);

    const flags = await withPg(async (c) => featureFlagsForAudience(c, tenant, "employee"));
    if (!flags) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json({ audience: "employee", flags });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load feature flags" },
      { status: 500 },
    );
  }
}
