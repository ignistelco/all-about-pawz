import { NextResponse } from "next/server";
import { sessionForPortal } from "@/lib/portal-session-scope";
import { tenantSubscriptionState } from "@/lib/tenants/provision";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// /api/tenant/subscription — the enforcement read for the Leashed
// subscription lockout. Resolves the signed-in user's home tenant (admin
// portal first — tenant owners live there — then employee) and reports
// tenants.subscription_status + the lock verdict from the one shared
// reader (lib/tenants/provision tenantSubscriptionState): locked only
// when a subscription is on record and not active/trialing.
// ============================================================================

export async function GET() {
  let user: { homeTenantId?: string | null; tenantId?: string | null } | null = null;
  const admin = await sessionForPortal("admin");
  if (admin.user) user = admin.user as any;
  if (!user) {
    const employee = await sessionForPortal("employee");
    if (employee.user) user = employee.user as any;
  }
  if (!user) return NextResponse.json({ error: "Sign-in required." }, { status: 401 });
  const tenantId = user.homeTenantId || user.tenantId || null;
  if (!tenantId) return NextResponse.json({ ok: true, tenantId: null, status: null, locked: false });
  const state = await tenantSubscriptionState(tenantId);
  return NextResponse.json({ ok: true, tenantId, status: state.status, locked: state.locked });
}
