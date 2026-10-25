import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";

// ============================================================================
// GET /api/employee/modules — B.7.7 Permission-Based Modules, employee side.
//
// The modules an employee can be granted are grant rows in
// portal_module_permissions (M3 survivor name), assigned per staff
// member in Admin → Staff; the admin APIs enforce them via
// requireModuleApi. This route reads the surviving store through the
// staff member's portal identity ('all' surfaces as 'full'). The twelve
// below are Master Tree B.7.7's; 'support' rides the same store under
// the platform's own module code (the desk's code) — Sunny's §7 doors
// ruling (2026-10-14) puts the support WORK surface in this portal for
// assigned staff, so its assignment resolves here too. This endpoint is
// the employee's own view of that truth: which modules they hold, and
// at what level. Additive model — an ungranted module is simply absent,
// and 'none' rows are not grants. This surface never invents access the
// grant store doesn't hold. There is no separate employee 'orders'
// entry: the employee Orders surface (Admin Data Graph C1) rides under
// §7.8 Inventory (Sunny, folded 2026-10-14) — it keys off the
// 'inventory' grant in this view, and /api/employee/orders enforces
// that same grant server-side.
// ============================================================================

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

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  // Identity is the caller's own staff record, resolved from the
  // session-authoritative user id (employeeUserId) — never a
  // client-supplied staff_id. A staff_id parameter was previously
  // honoured here and let any caller read another staff member's
  // assignment list by id; no client ever used it (both doors send
  // user_id), so it is gone.
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);

      const s = await client.query(
        `SELECT id::text AS id, role FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
        [tenant, userId],
      );
      const staffId: string | null = s.rows[0]?.id || null;
      const isOwner = s.rows[0]?.role === "owner";
      if (!staffId) {
        // Not staff in this tenant: the tree still renders (owner's
        // full-tree doctrine) with every module unassigned/locked.
        return NextResponse.json({
          modules: [],
          allModules: EMPLOYEE_MODULES.map((m) => ({
            code: m.code, label: m.label, assigned: false, accessLevel: "none",
          })),
        });
      }

      const codes = EMPLOYEE_MODULES.map((m) => m.code);
      const r = await client.query(
        `SELECT p.module_key AS module_code,
                CASE p.permission_level WHEN 'all' THEN 'full' ELSE p.permission_level END AS access_level
           FROM public.portal_module_permissions p
           JOIN public.portal_users pu
             ON pu.id = p.portal_user_id AND pu.tenant_id = $1
          WHERE pu.user_id = (SELECT user_id FROM public.crm_staff WHERE id = $2::uuid)
            AND p.module_key = ANY($3::text[])
            AND p.permission_level <> 'none'`,
        [tenant, staffId, codes],
      );
      const byCode = new Map(r.rows.map((row: any) => [String(row.module_code), String(row.access_level)]));
      const modules = EMPLOYEE_MODULES
        .filter((m) => byCode.has(m.code) || isOwner)
        .map((m) => ({ code: m.code, label: m.label, accessLevel: isOwner ? "full" : byCode.get(m.code) }));
      // Full tree (owner doctrine 2026-10-24, portals.md §7): every module
      // is listed always; a grant controls whether it OPENS, never whether
      // it shows. Ungranted modules carry assigned:false + level 'none' and
      // render locked in the portal.
      const allModules = EMPLOYEE_MODULES.map((m) => {
        const granted = byCode.has(m.code);
        return {
          code: m.code,
          label: m.label,
          assigned: granted || isOwner,
          accessLevel: isOwner ? "full" : granted ? byCode.get(m.code) : "none",
        };
      });
      return NextResponse.json({ modules, allModules });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load modules" }, { status: 500 });
  }
}
