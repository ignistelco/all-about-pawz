import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import {
  levelAtLeast,
  resolveEmployeeModule,
} from "@/lib/employee/module-gate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/employee/modules/purchasing — §7.10 Purchasing, the EMPLOYEE
// scoped surface (Sunny, 2026-10-14: scoped surfaces in the employee
// portal — never the admin doors; gate semantics applied on the
// employee side via src/lib/employee/module-gate.ts).
//
// WHO IT IS FOR: staff tracking what the store has on order — which
// purchase orders are open, what is on them, how much has arrived.
// The store is erp_purchase_orders ⋈ erp_purchase_order_lines, the
// same registry the admin purchasing face reads.
//
// READ-ONLY, BY CENSUS: creating and approving POs and receiving
// against them run on the admin commerce spine, whose receiving
// orchestration (per-line caps at the ordered quantity, PO status
// derived from the lines, the stock-projection refresh) lives inline
// in that route — it is not a shared library function a second door
// can call. A parallel employee implementation would fork those
// receiving rules across two doors, so this surface takes no
// purchasing action; the disposition is reported, not silently
// bounded. (The inventory surface's stock count is the receiving
// floor's write: a counted shelf, recorded on the same ledger.)
//
// FIELD SET: PO number, status (the live erp_procurement_status
// vocabulary: draft / pending_approval / approved / sent /
// partially_received / received / closed / cancelled), order and
// expected dates, total, and per-PO line aggregates (lines, units
// ordered, units received). Deliberately NOT carried: the vendor —
// no vendor name, no vendor id (supplier names are internal-only,
// R5); the PO notes (free text that can carry supplier detail);
// created_by and every audit internal. Tenant is a WHERE predicate
// in every statement.
// ============================================================================

const MODULE_CODE = "purchasing";

const ilikeLiteral = (s: string) => `%${s.replace(/[%_\\]/g, "\\$&")}%`;

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Purchasing area is not assigned to you. Management sets the areas in each person's role.",
      granted: false,
    },
    { status: 403 },
  );

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const q = (searchParams.get("q") || "").trim();
  const status = (searchParams.get("status") || "").trim();

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      const summary = await client.query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE status NOT IN ('received','closed','cancelled'))::int AS open_count,
                COALESCE(SUM(total) FILTER (WHERE status NOT IN ('received','closed','cancelled')), 0)::float8 AS open_value,
                COUNT(*) FILTER (WHERE status IN ('received','closed'))::int AS received_count
           FROM public.erp_purchase_orders
          WHERE tenant_id = $1`,
        [tenant],
      );

      const params: unknown[] = [tenant];
      let where = "po.tenant_id = $1";
      if (status) {
        params.push(status);
        where += ` AND po.status::text = $${params.length}`;
      }
      if (q) {
        params.push(ilikeLiteral(q));
        where += ` AND po.po_number ILIKE $${params.length}`;
      }

      const r = await client.query(
        `SELECT po.id::text AS id, po.po_number, po.status::text AS status,
                po.order_date::text AS order_date, po.expected_date::text AS expected_date,
                po.currency, po.total::float8 AS total,
                COUNT(l.id)::int AS line_count,
                COALESCE(SUM(l.quantity_ordered), 0)::float8 AS qty_ordered,
                COALESCE(SUM(l.quantity_received), 0)::float8 AS qty_received
           FROM public.erp_purchase_orders po
           LEFT JOIN public.erp_purchase_order_lines l
             ON l.purchase_order_id = po.id AND l.tenant_id = po.tenant_id
          WHERE ${where}
          GROUP BY po.id
          ORDER BY po.order_date DESC NULLS LAST, po.created_at DESC
          LIMIT 200`,
        params,
      );

      return NextResponse.json({
        orders: r.rows,
        total: r.rows.length,
        summary: summary.rows[0],
        accessLevel: gate.level,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/purchasing GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load purchasing" }, { status: 500 });
  }
}
