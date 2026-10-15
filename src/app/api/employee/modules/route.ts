import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";

// ============================================================================
// GET /api/employee/modules — B.7.7 Permission-Based Modules, employee side.
//
// The modules an employee can be granted are grant rows in
// platform_module_permissions, assigned per staff member in Admin →
// Staff; the admin APIs enforce them via requireModuleApi. The twelve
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
  const userId = await employeeUserId(searchParams.get("user_id"));
  const staffParam = searchParams.get("staff_id");
  if (!userId && !staffParam) {
    return NextResponse.json({ error: "staff_id or user_id required" }, { status: 400 });
  }
  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);

      let staffId: string | null = staffParam;
      if (staffId) {
        const s = await client.query(
          `SELECT id::text AS id FROM public.crm_staff WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
          [tenant, staffId],
        );
        staffId = s.rows[0]?.id || null;
      } else if (userId) {
        const s = await client.query(
          `SELECT id::text AS id FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
          [tenant, userId],
        );
        staffId = s.rows[0]?.id || null;
      }
      if (!staffId) return NextResponse.json({ modules: [] });

      const codes = EMPLOYEE_MODULES.map((m) => m.code);
      const r = await client.query(
        `SELECT module_code, access_level
           FROM public.platform_module_permissions
          WHERE staff_id = $1::uuid AND module_code = ANY($2::text[])
            AND access_level <> 'none'`,
        [staffId, codes],
      );
      const byCode = new Map(r.rows.map((row: any) => [String(row.module_code), String(row.access_level)]));
      const modules = EMPLOYEE_MODULES
        .filter((m) => byCode.has(m.code))
        .map((m) => ({ code: m.code, label: m.label, accessLevel: byCode.get(m.code) }));
      return NextResponse.json({ modules });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load modules" }, { status: 500 });
  }
}
