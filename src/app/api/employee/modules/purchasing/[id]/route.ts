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
// GET /api/employee/modules/purchasing/[id] — one purchase order and
// its lines, for the §7.10 scoped surface (see the list route for the
// model). Lines carry the product facts a receiving floor works from:
// SKU, product name, the line's own description, units ordered and
// received, unit cost and line total (the PO's own figures — this
// role's document). The vendor is never selected, in any form
// (supplier names are internal-only, R5); PO notes and audit
// internals stay out for the same reason as on the list. Tenant is a
// WHERE predicate in every statement; another tenant's PO is a 404,
// not an empty 200.
// ============================================================================

const MODULE_CODE = "purchasing";

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Purchasing area is not assigned to you. Management sets the areas in each person's role.",
      granted: false,
    },
    { status: 403 },
  );

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(id)) {
    return NextResponse.json({ error: "Invalid purchase order id" }, { status: 400 });
  }
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      const head = await client.query(
        `SELECT po.id::text AS id, po.po_number, po.status::text AS status,
                po.order_date::text AS order_date, po.expected_date::text AS expected_date,
                po.currency, po.subtotal::float8 AS subtotal,
                po.tax_total::float8 AS tax_total,
                po.shipping_total::float8 AS shipping_total,
                po.total::float8 AS total
           FROM public.erp_purchase_orders po
          WHERE po.tenant_id = $1 AND po.id = $2::uuid
          LIMIT 1`,
        [tenant, id],
      );
      const order = head.rows[0];
      if (!order) {
        return NextResponse.json({ error: "Purchase order not found" }, { status: 404 });
      }

      const lines = await client.query(
        `SELECT l.id::text AS id, l.sku_id::text AS sku_id, s.sku,
                p.name AS product_name, l.description,
                l.quantity_ordered::float8 AS quantity_ordered,
                l.quantity_received::float8 AS quantity_received,
                l.unit_cost::float8 AS unit_cost,
                l.line_total::float8 AS line_total
           FROM public.erp_purchase_order_lines l
           LEFT JOIN public.erp_product_skus s
             ON s.id = l.sku_id AND s.tenant_id = l.tenant_id
           LEFT JOIN public.erp_products p
             ON p.id = s.product_id AND p.tenant_id = l.tenant_id
          WHERE l.tenant_id = $1 AND l.purchase_order_id = $2::uuid
          ORDER BY l.created_at, l.id`,
        [tenant, id],
      );

      return NextResponse.json({
        order,
        lines: lines.rows,
        accessLevel: gate.level,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/purchasing/[id] GET]", e.message);
    return NextResponse.json(
      { error: e.message || "Failed to load purchase order" },
      { status: 500 },
    );
  }
}
