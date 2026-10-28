import { NextRequest, NextResponse } from "next/server";
import { sessionForPortal } from "@/lib/portal-session-scope";
import { MASTER_TENANT_ID } from "@/lib/site-tenant-shared";
import { inviteTenantEmployee, listTenantTeam } from "@/lib/tenants/team";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// /api/tenant/team — the Leashed tenant owner's team surface.
// POST: invite an employee into YOUR tenant (portal_users + membership +
// tenant-scoped module grants via lib/tenants/team). GET: the tenant's
// roster. The caller is resolved from the admin-portal session (a tenant
// owner lives in the admin portal); the tenant acted on is the caller's
// home tenant unless an explicit tenantId is passed, and the service
// re-verifies the caller's owner/admin standing inside that tenant — a
// session alone never grants cross-tenant reach. Platform admins
// (master-tenant home) may act in support of any tenant.
// ============================================================================

async function caller() {
  const { user } = await sessionForPortal("admin");
  if (!user) return null;
  return {
    authUserId: user.authUserId,
    homeTenantId: user.homeTenantId || user.tenantId || null,
    isPlatformAdmin:
      user.scope === "admin" &&
      (user.homeTenantId === MASTER_TENANT_ID || user.tenantId === MASTER_TENANT_ID),
  };
}

export async function GET(req: NextRequest) {
  const c = await caller();
  if (!c) return NextResponse.json({ error: "Sign-in required." }, { status: 401 });
  const tenantId = req.nextUrl.searchParams.get("tenantId") || c.homeTenantId;
  if (!tenantId) return NextResponse.json({ error: "No tenant in scope." }, { status: 400 });
  const team = await listTenantTeam(tenantId, c.authUserId, c.isPlatformAdmin);
  if (team === null) {
    return NextResponse.json({ error: "You are not a member of this tenant." }, { status: 403 });
  }
  return NextResponse.json({ ok: true, tenantId, team });
}

export async function POST(req: NextRequest) {
  const c = await caller();
  if (!c) return NextResponse.json({ error: "Sign-in required." }, { status: 401 });
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const tenantId = String(body.tenantId || c.homeTenantId || "");
  if (!tenantId) return NextResponse.json({ error: "No tenant in scope." }, { status: 400 });

  const result = await inviteTenantEmployee({
    tenantId,
    inviterAuthUserId: c.authUserId,
    inviterIsPlatformAdmin: c.isPlatformAdmin,
    name: String(body.name || ""),
    email: String(body.email || ""),
    phone: body.phone ? String(body.phone) : null,
    role: body.role === "manager" ? "manager" : "employee",
    modules: Array.isArray(body.modules) ? body.modules.map(String) : undefined,
  });
  if (!result.ok) {
    const status = result.code === "FORBIDDEN" ? 403 : result.code === "DB_UNAVAILABLE" ? 503 : 422;
    return NextResponse.json({ error: result.error, code: result.code }, { status });
  }
  return NextResponse.json({ ...result, ok: true });
}
