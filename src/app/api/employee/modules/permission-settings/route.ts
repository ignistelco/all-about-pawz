import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import { builtSurfaceFor } from "@/lib/employee/module-surfaces";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/employee/modules/permission-settings — §7.13 Permission
// Settings, the EMPLOYEE scoped surface (Sunny, 2026-10-14: employees
// get scoped surfaces in their own portal; they never enter admin
// doors, so this route never calls an admin route).
//
// §7.13 carries M4 — the same grant machinery whose ADMIN face is
// Admin → Staff / Users & Access (the writers of
// portal_module_permissions live there: /api/admin/permissions — M3
// survivor name; the platform_module_permissions name is a view over
// it, and this route reads the surviving store directly).
// This surface is the employee's OWN view of that state, and only
// that: which parts of the portal are theirs, which §7 modules they
// hold and at what level (none | read | write | full — the store's
// own vocabulary), and who assigned each grant and when, where the
// store carries it.
//
// READ-ONLY BY CONSTRUCTION: this module exports GET and nothing
// else. There is no request flow and no self-service editor — an
// employee can never raise their own access from here; assignments
// change only on the admin side. (No access-request store exists in
// the platform; the tree's leaf names none.)
//
// NOT GRANT-GATED: 'permission_settings' is not a grant code (the
// store's module_code CHECK carries no such code) — a person cannot
// be assigned the right to see their own assignments. The gate is
// staff identity alone: the caller's crm_staff row IN THE RESOLVED
// TENANT (the B.7 resolution every /api/employee route uses). No
// staff row → no picture at all.
//
// PRIVACY OF THE PICTURE: every statement is predicated on the
// resolved tenant AND the caller's own staff id. Another person's
// grants are never selected — the query cannot see them.
//
// OWNER PARITY: an 'owner' staff record holds every module at full
// (module-gate semantics, mirroring requireModuleApi); the response
// says so per module instead of pretending a grant row exists.
// ============================================================================

// The assignable §7 modules — the same list GET /api/employee/modules
// resolves (Master Tree B.7.7's twelve + the support desk's code).
const EMPLOYEE_MODULES: { code: string; label: string }[] = [
  { code: "customers", label: "Customers" },
  { code: "appointments", label: "Appointments" },
  { code: "payments", label: "Payments" },
  { code: "invoices", label: "Invoices" },
  { code: "deposits", label: "Deposits" },
  { code: "refunds_disputes", label: "Refunds & Disputes" },
  { code: "gift_cards_credits", label: "Gift Cards & Credits" },
  { code: "inventory", label: "Inventory" },
  { code: "products_services", label: "Products & Services" },
  { code: "purchasing", label: "Purchasing" },
  { code: "communications", label: "Communications" },
  { code: "reports", label: "Reports" },
  { code: "support", label: "Support" },
];

// The native shell (employee tree §§1–6): the person's own station
// tools. These are not grants and never appear in the grant store —
// they are part of the portal for every staff member.
const NATIVE_SHELL: { code: string; label: string }[] = [
  { code: "dashboard", label: "Dashboard" },
  { code: "schedule", label: "My Schedule" },
  { code: "customers_pets", label: "Customers / Pets" },
  { code: "appointments_native", label: "Appointments — check-in & status work" },
  { code: "notes_incidents", label: "Notes & Incidents" },
  { code: "hr", label: "HR — documents, performance, pay, time clock" },
];

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);

      const s = await client.query(
        `SELECT id::text AS id, display_name, role
           FROM public.crm_staff
          WHERE tenant_id = $1 AND user_id = $2::uuid
          LIMIT 1`,
        [tenant, userId],
      );
      const staff = s.rows[0];
      if (!staff) {
        return NextResponse.json(
          {
            error:
              "No staff record for you at this shop, so there is no permission picture to show.",
            staff: null,
          },
          { status: 403 },
        );
      }
      const staffId = String(staff.id);
      const ownerRole = staff.role === "owner";

      // M3: grants live in portal_module_permissions (module_key,
      // permission_level 'all' == 'full'); the granter is an auth id
      // there, so the display name resolves through portal_users, not
      // through a staff FK that never held auth ids.
      const g = await client.query(
        `SELECT p.module_key AS module_code,
                CASE p.permission_level WHEN 'all' THEN 'full' ELSE p.permission_level END AS access_level,
                p.created_at::text AS granted_at,
                gb.display_name AS granted_by_name
           FROM public.portal_module_permissions p
           JOIN public.portal_users pu
             ON pu.id = p.portal_user_id AND pu.tenant_id = p.tenant_id
           JOIN public.crm_staff s2 ON s2.user_id = pu.user_id AND s2.tenant_id = p.tenant_id
           LEFT JOIN public.portal_users gb ON gb.user_id = p.granted_by AND gb.tenant_id = p.tenant_id
          WHERE p.tenant_id = $1 AND s2.id = $2::uuid`,
        [tenant, staffId],
      );
      const byCode = new Map(
        g.rows.map((row: any) => [
          String(row.module_code),
          {
            accessLevel: String(row.access_level),
            grantedAt: row.granted_at ? String(row.granted_at) : null,
            grantedByName: row.granted_by_name ? String(row.granted_by_name) : null,
          },
        ]),
      );

      const modules = EMPLOYEE_MODULES.map((m) => {
        const grant = byCode.get(m.code) ?? null;
        const storedLevel = grant ? grant.accessLevel : null;
        // 'none' rows are stored decisions, not grants (gate rule).
        const assigned = !!grant && storedLevel !== "none";
        const effectiveLevel = ownerRole
          ? "full"
          : assigned
            ? (storedLevel as string)
            : "none";
        return {
          code: m.code,
          label: m.label,
          href: builtSurfaceFor(m.code)?.href ?? null,
          assigned,
          storedLevel,
          effectiveLevel,
          grantedAt: grant?.grantedAt ?? null,
          grantedByName: grant?.grantedByName ?? null,
        };
      });

      return NextResponse.json({
        staff: {
          id: staffId,
          name: staff.display_name ? String(staff.display_name) : null,
          role: staff.role ? String(staff.role) : null,
        },
        ownerRole,
        nativeShell: NATIVE_SHELL,
        modules,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/permission-settings GET]", e.message);
    return NextResponse.json(
      { error: e.message || "Failed to load permission settings" },
      { status: 500 },
    );
  }
}
