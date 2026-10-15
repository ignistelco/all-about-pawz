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
// /api/employee/modules/inventory — §7.8 Inventory, the EMPLOYEE scoped
// surface (Sunny, 2026-10-14: scoped surfaces in the employee portal —
// never the admin doors; gate semantics applied on the employee side via
// src/lib/employee/module-gate.ts). The same 'inventory' grant also
// carries the employee order read (the C1 fold) — one grant, two
// surfaces, no second orders door.
//
// WHO IT IS FOR: the inventory person — what do we have, where is it,
// what is running low, and the shelf count when they count it.
//
// READS come from erp_stock_levels, the movement-ledger projection the
// admin inventory face reads (the ledger, erp_inventory_movements, is
// the one stock system: POS, catalog, and exports all derive from it).
// Rows are per-SKU aggregates across the tenant's locations, with the
// bin codes holding nonzero stock. Stock state is honest arithmetic:
// out = on hand 0; low = on hand at or under the product's reorder
// point. The platform never blocks a sale on stock (the register warns
// instead) and this surface invents no blocking rule either.
//
// FIELD SET: product name, SKU, brand (the product's own brand), unit
// price, on hand / reserved / available, reorder point, bin codes.
// Deliberately NOT carried: supplier identity in any form — no vendor
// names, no supplier ids, no fulfillment sourcing (supplier names are
// internal-only, R5); no standard cost (margin data, not floor data);
// no movement internals beyond the count write below.
//
// THE ONE WRITE — record a stock count (grant at write or above),
// through the platform's own spine: the admin set_stock action's ledger
// shape, statement for statement. A count is ONE movement against the
// ledger at the tenant's main warehouse (positive delta as
// 'count_adjustment'; a negative delta as a positive-quantity removal
// under 'sale' — movements.quantity has CHECK > 0 and direction lives
// in movement_type) followed by erp_rebuild_stock_balances, so this
// door and the admin door can never disagree about what is on the
// shelf. The movement is attributed: source_type 'employee',
// performed_by the counter's own user id, reason naming this portal.
// Reorder points are planning settings and stay with the admin catalog;
// this surface counts, it does not re-plan. Tenant is a WHERE
// predicate in every statement.
// ============================================================================

const MODULE_CODE = "inventory";

const ilikeLiteral = (s: string) => `%${s.replace(/[%_\\]/g, "\\$&")}%`;

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Inventory area is not assigned to you. Management sets the areas in each person's role.",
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
  const state = (searchParams.get("state") || "").trim(); // '' | 'in' | 'low' | 'out'

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      const summary = await client.query(
        `WITH per_sku AS (
           SELECT sl.sku_id,
                  SUM(sl.on_hand) AS on_hand,
                  MAX(p.reorder_point) AS reorder_point
             FROM public.erp_stock_levels sl
             JOIN public.erp_product_skus s
               ON s.id = sl.sku_id AND s.tenant_id = sl.tenant_id
             JOIN public.erp_products p
               ON p.id = s.product_id AND p.tenant_id = sl.tenant_id
            WHERE sl.tenant_id = $1
            GROUP BY sl.sku_id
         )
         SELECT (SELECT COUNT(*)::int FROM public.erp_stock_levels WHERE tenant_id = $1) AS stock_rows,
                (SELECT COUNT(*)::int FROM per_sku) AS stocked_skus,
                (SELECT COALESCE(SUM(on_hand), 0)::float8 FROM public.erp_stock_levels WHERE tenant_id = $1) AS total_on_hand,
                (SELECT COUNT(*)::int FROM per_sku WHERE on_hand = 0) AS out_count,
                (SELECT COUNT(*)::int FROM per_sku
                  WHERE on_hand > 0 AND reorder_point > 0 AND on_hand <= reorder_point) AS low_count`,
        [tenant],
      );

      const params: unknown[] = [tenant];
      let searchSql = "";
      if (q) {
        params.push(ilikeLiteral(q));
        const p = `$${params.length}`;
        searchSql = `AND (p.name ILIKE ${p} OR s.sku ILIKE ${p} OR p.brand ILIKE ${p})`;
      }
      let stateSql = "";
      if (state === "out") stateSql = "AND agg.on_hand = 0";
      else if (state === "low")
        stateSql = "AND agg.on_hand > 0 AND p.reorder_point > 0 AND agg.on_hand <= p.reorder_point";
      else if (state === "in") stateSql = "AND agg.on_hand > 0 AND (p.reorder_point IS NULL OR p.reorder_point = 0 OR agg.on_hand > p.reorder_point)";

      const r = await client.query(
        `SELECT p.id::text AS product_id, s.id::text AS sku_id, s.sku,
                p.name, p.brand, s.unit_price::float8 AS unit_price,
                agg.on_hand::float8 AS on_hand, agg.reserved::float8 AS reserved,
                (agg.on_hand - agg.reserved)::float8 AS available,
                p.reorder_point::float8 AS reorder_point,
                agg.bin_locations
           FROM public.erp_products p
           JOIN public.erp_product_skus s
             ON s.product_id = p.id AND s.tenant_id = p.tenant_id
           JOIN LATERAL (
             SELECT SUM(sl.on_hand) AS on_hand, SUM(sl.reserved) AS reserved,
                    string_agg(DISTINCT loc.code, ', ' ORDER BY loc.code)
                      FILTER (WHERE sl.on_hand <> 0) AS bin_locations
               FROM public.erp_stock_levels sl
               LEFT JOIN public.erp_warehouse_locations loc
                 ON loc.id = sl.location_id AND loc.tenant_id = sl.tenant_id
              WHERE sl.sku_id = s.id AND sl.tenant_id = s.tenant_id
           ) agg ON agg.on_hand IS NOT NULL
          WHERE p.tenant_id = $1 AND p.is_active AND s.is_active
            ${searchSql} ${stateSql}
          ORDER BY p.name, s.sku
          LIMIT 200`,
        params,
      );

      return NextResponse.json({
        items: r.rows,
        total: r.rows.length,
        summary: summary.rows[0],
        accessLevel: gate.level,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/inventory GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load inventory" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const userId = await employeeUserId((body as any).user_id);
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const skuId = String((body as any).skuId || "");
  const countedRaw = Number((body as any).counted);
  if (!skuId) {
    return NextResponse.json({ error: "skuId is required" }, { status: 400 });
  }
  if (!Number.isFinite(countedRaw) || countedRaw < 0) {
    return NextResponse.json({ error: "Counted quantity must be 0 or more" }, { status: 400 });
  }
  const counted = Math.round(countedRaw * 1000) / 1000;

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "write")) return notAssigned();

      const sku = (
        await client.query(
          `SELECT id::text AS id, product_id::text AS product_id
             FROM public.erp_product_skus
            WHERE tenant_id = $1 AND id = $2::uuid AND is_active
            LIMIT 1`,
          [tenant, skuId],
        )
      ).rows[0];
      if (!sku) return NextResponse.json({ error: "SKU not found" }, { status: 404 });

      // Counts land at the tenant's main warehouse, exactly as the
      // admin set_stock resolves it; the bin is that warehouse's
      // DEFAULT location.
      const wh = (
        await client.query(
          `SELECT id::text AS id, code FROM public.erp_warehouses
            WHERE tenant_id = $1 AND is_active
            ORDER BY (code = 'MAIN') DESC, created_at
            LIMIT 1`,
          [tenant],
        )
      ).rows[0];
      if (!wh) {
        return NextResponse.json({ error: "No active warehouse for this store" }, { status: 400 });
      }
      const whBin = (
        await client.query(
          `SELECT id::text AS id FROM public.erp_warehouse_locations
            WHERE tenant_id = $1 AND warehouse_id = $2::uuid AND code = 'DEFAULT' AND is_active
            LIMIT 1`,
          [tenant, wh.id],
        )
      ).rows[0];

      await client.query("BEGIN");
      try {
        const cur = (
          await client.query(
            `SELECT COALESCE(SUM(on_hand), 0)::float8 AS qty
               FROM public.erp_stock_levels
              WHERE tenant_id = $1 AND sku_id = $2::uuid AND warehouse_id = $3::uuid`,
            [tenant, sku.id, wh.id],
          )
        ).rows[0];
        const previous = Number(cur?.qty || 0);
        const delta = Math.round((counted - previous) * 1000) / 1000;
        if (delta !== 0) {
          const removal = delta < 0;
          await client.query(
            `INSERT INTO public.erp_inventory_movements
               (tenant_id, movement_type, sku_id, warehouse_id, from_location_id, to_location_id,
                quantity, unit_cost, source_type, reason, performed_by, occurred_at)
             VALUES ($1, $2, $3::uuid, $4::uuid, $5, $6, $7, 0, 'employee', $8, $9::uuid, now())`,
            [
              tenant,
              removal ? "sale" : "count_adjustment",
              sku.id,
              wh.id,
              removal ? (whBin?.id ?? null) : null,
              removal ? null : (whBin?.id ?? null),
              Math.abs(delta),
              removal
                ? "Stock count correction (employee portal): negative count recorded as a sale-type removal — quantity is always positive, direction lives in movement_type"
                : "Stock count correction (employee portal)",
              userId,
            ],
          );
        }
        await client
          .query(`SELECT public.erp_rebuild_stock_balances($1::uuid, $2::uuid, $3::uuid)`, [
            tenant,
            sku.id,
            wh.id,
          ])
          .catch(() => null);
        await client.query("COMMIT");
        return NextResponse.json({
          ok: true,
          skuId: sku.id,
          warehouseCode: wh.code,
          previousOnHand: previous,
          counted,
          delta,
        });
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      }
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/inventory POST]", e.message);
    return NextResponse.json({ error: e.message || "Failed to record the count" }, { status: 500 });
  }
}
