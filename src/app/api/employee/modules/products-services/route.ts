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
// GET /api/employee/modules/products-services — §7.9 Products &
// Services, the EMPLOYEE scoped surface (Sunny, 2026-10-14: scoped
// surfaces in the employee portal — never the admin doors; gate
// semantics applied on the employee side via
// src/lib/employee/module-gate.ts).
//
// WHO IT IS FOR: staff who need the floor's two catalogs in one place —
// what we sell (products, from erp_products ⋈ erp_product_skus, the
// merged catalog) and what we do (services, from crm_services, the same
// rows the register reads for its service prices and durations).
//
// READ-ONLY, BY CENSUS: catalog and service authoring (names, prices,
// durations, activation) are admin catalog writes — the data graph's
// catalog contract has Seller + Admin as its writers, and no employee
// source names a catalog edit for this role. This surface answers; it
// does not author. The disposition is stated here, not silently
// bounded.
//
// FIELD SET (products): name, SKU, brand (the product's own brand),
// unit price, active flags, and whether the SKU carries stock
// anywhere in this tenant. Deliberately NOT carried: supplier identity
// in any form — no vendor names, no supplier ids, no sourcing or
// fulfillment-type internals (supplier names are internal-only, R5) —
// and no standard cost (margin data, not floor data).
// FIELD SET (services): name, category, duration, price, deposit
// requirement, add-on / bookable flags, active. Tenant is a WHERE
// predicate in every statement.
// ============================================================================

const MODULE_CODE = "products_services";

const ilikeLiteral = (s: string) => `%${s.replace(/[%_\\]/g, "\\$&")}%`;

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Products & Services area is not assigned to you. Management sets the areas in each person's role.",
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
  const tab = searchParams.get("tab") === "services" ? "services" : "products";

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      if (tab === "services") {
        const summary = await client.query(
          `SELECT COUNT(*)::int AS total,
                  COUNT(*) FILTER (WHERE is_active)::int AS active
             FROM public.crm_services
            WHERE tenant_id = $1`,
          [tenant],
        );
        const params: unknown[] = [tenant];
        let searchSql = "";
        if (q) {
          params.push(ilikeLiteral(q));
          searchSql = `AND (name ILIKE $2 OR code ILIKE $2 OR category ILIKE $2)`;
        }
        const r = await client.query(
          `SELECT id::text AS id, name, code, category, service_category,
                  default_duration_minutes, default_price::float8 AS default_price,
                  deposit_required, default_deposit_amount::float8 AS default_deposit_amount,
                  is_add_on, bookable_online, is_active
             FROM public.crm_services
            WHERE tenant_id = $1 ${searchSql}
            ORDER BY name
            LIMIT 200`,
          params,
        );
        return NextResponse.json({
          tab,
          services: r.rows,
          total: r.rows.length,
          summary: summary.rows[0],
          accessLevel: gate.level,
        });
      }

      const summary = await client.query(
        `SELECT (SELECT COUNT(*)::int FROM public.erp_products WHERE tenant_id = $1) AS products_total,
                (SELECT COUNT(*)::int FROM public.erp_products WHERE tenant_id = $1 AND is_active) AS products_active,
                (SELECT COUNT(*)::int FROM public.erp_product_skus WHERE tenant_id = $1) AS skus_total`,
        [tenant],
      );
      const params: unknown[] = [tenant];
      let searchSql = "";
      if (q) {
        params.push(ilikeLiteral(q));
        const p = `$${params.length}`;
        searchSql = `AND (p.name ILIKE ${p} OR s.sku ILIKE ${p} OR p.brand ILIKE ${p})`;
      }
      const r = await client.query(
        `SELECT p.id::text AS product_id, s.id::text AS sku_id, s.sku,
                p.name, p.brand, s.unit_price::float8 AS unit_price,
                p.is_active AS product_active, s.is_active AS sku_active,
                EXISTS (SELECT 1 FROM public.erp_stock_levels sl
                         WHERE sl.sku_id = s.id AND sl.tenant_id = s.tenant_id) AS stocked
           FROM public.erp_products p
           JOIN public.erp_product_skus s
             ON s.product_id = p.id AND s.tenant_id = p.tenant_id
          WHERE p.tenant_id = $1 ${searchSql}
          ORDER BY p.name, s.sku
          LIMIT 200`,
        params,
      );
      return NextResponse.json({
        tab,
        products: r.rows,
        total: r.rows.length,
        summary: summary.rows[0],
        accessLevel: gate.level,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/products-services GET]", e.message);
    return NextResponse.json(
      { error: e.message || "Failed to load products & services" },
      { status: 500 },
    );
  }
}
