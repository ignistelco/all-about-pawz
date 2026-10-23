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
// WRITE LEGS (BL-12): the purchasing acts now run here too, the
// receiving orchestration mirrored statement for statement from the
// admin commerce spine (per-line caps at the ordered quantity, the
// movement recorded at the capped quantity, PO status derived from
// the lines, the stock-projection refresh after) so both doors run
// the SAME receiving rules on the same rows:
//   POST (write) — raise a PO: lines from the SKU picker; unit cost
//     defaults to the SKU's most recent PO-line cost in this tenant
//     and is required when none exists. The PO lands
//     'pending_approval' (the Purchases module rule). The vendor
//     (erp_purchase_orders.vendor_id is NOT NULL) is bound SERVER-side
//     to the tenant's supplier when exactly one active supplier
//     exists; vendor identity never enters this surface's payloads in
//     either direction (R5) — with zero or several active suppliers
//     the raise is refused honestly and the PO is raised on the admin
//     purchasing face, where the supplier is picked.
//   POST /purchasing/[id] { action: 'receive' } (write) and
//   { action: 'transition', status } — the lifecycle transitions of
//   the admin create_po_status map; 'approved' requires full level
//   (approval is the second pair of eyes, as with refunds).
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

      // Write-level payloads for the raise form: the SKU picker (no
      // cost data — a SKU's last PO cost is resolved server-side at
      // raise time) and the supplier COUNT only (never an identity):
      // the desk learns whether a raise can bind its supplier here.
      let skuPicker: unknown[] = [];
      let vendorCount: number | null = null;
      if (levelAtLeast(gate.level, "write")) {
        const sk = await client.query(
          `SELECT s.id::text AS sku_id, s.sku,
                  p.name AS product_name
             FROM public.erp_product_skus s
             JOIN public.erp_products p
               ON p.id = s.product_id AND p.tenant_id = s.tenant_id
            WHERE s.tenant_id = $1 AND s.is_active AND p.is_active
            ORDER BY p.name, s.sku
            LIMIT 500`,
          [tenant],
        );
        skuPicker = sk.rows;
        const vc = await client.query(
          `SELECT COUNT(*)::int AS n FROM public.erp_vendors
            WHERE tenant_id = $1 AND is_active`,
          [tenant],
        );
        vendorCount = (vc.rows[0] as any)?.n ?? 0;
      }

      return NextResponse.json({
        orders: r.rows,
        total: r.rows.length,
        summary: summary.rows[0],
        accessLevel: gate.level,
        skuPicker,
        vendorCount,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/purchasing GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load purchasing" }, { status: 500 });
  }
}

// ---------------------------------------------------------------------------
// POST — raise a purchase order (BL-12). Gate: 'purchasing' write.
// Mirrors the admin create_po statement: 'pending_approval' at birth,
// CURRENT_DATE as the order date, totals from the lines. The vendor is
// bound server-side (see header); created_by is the caller's auth id.
// ---------------------------------------------------------------------------

const isUuid = (v: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v || "");

export async function POST(req: NextRequest) {
  const payload = await req.json().catch(() => null);
  const userId = await employeeUserId(payload?.user_id);
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const rawLines = Array.isArray(payload?.lines) ? payload.lines : [];
  const lines = rawLines
    .map((l: any) => ({
      skuId: String(l?.sku_id || ""),
      quantity: Number(l?.quantity || 0),
      unitCost: l?.unit_cost !== undefined && l?.unit_cost !== null && l?.unit_cost !== "" ? Number(l.unit_cost) : null,
    }))
    .filter((l: any) => isUuid(l.skuId) && l.quantity > 0);
  if (lines.length === 0) {
    return NextResponse.json(
      { error: "A purchase order needs at least one line (SKU + quantity)." },
      { status: 400 },
    );
  }
  if (lines.some((l: any) => l.unitCost !== null && (!Number.isFinite(l.unitCost) || l.unitCost < 0))) {
    return NextResponse.json({ error: "Unit costs must be non-negative numbers" }, { status: 400 });
  }
  const expectedRaw = String(payload?.expected_date || "").trim();
  const expectedDate = /^\d{4}-\d{2}-\d{2}$/.test(expectedRaw) ? expectedRaw : null;

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "write")) return notAssigned();

      // Bind the supplier server-side: exactly one active supplier or
      // the raise belongs on the admin face (identity never crosses).
      const vendors = await client.query(
        `SELECT id::text AS id FROM public.erp_vendors
          WHERE tenant_id = $1 AND is_active`,
        [tenant],
      );
      if (vendors.rows.length !== 1) {
        return NextResponse.json(
          {
            error:
              vendors.rows.length === 0
                ? "This store has no active supplier on file, so a purchase order can't be raised here — it is raised on the admin purchasing face."
                : "This store works with more than one supplier, and the supplier is picked on the admin purchasing face — raise this order there.",
          },
          { status: 400 },
        );
      }
      const vendorId = String((vendors.rows[0] as any).id);

      // The receiving warehouse the PO is addressed to (nullable on
      // the row; the MAIN/active resolution is the platform default).
      const wh = await client.query(
        `SELECT id::text AS id FROM public.erp_warehouses
          WHERE tenant_id = $1 AND is_active
          ORDER BY (code = 'MAIN') DESC, created_at
          LIMIT 1`,
        [tenant],
      );
      const warehouseId = (wh.rows[0] as any)?.id ?? null;

      await client.query("BEGIN");
      try {
        const resolvedLines: Array<{ skuId: string; description: string | null; quantity: number; unitCost: number; lineTotal: number }> = [];
        for (const l of lines) {
          const sku = await client.query(
            `SELECT s.sku, p.name AS product_name
               FROM public.erp_product_skus s
               JOIN public.erp_products p
                 ON p.id = s.product_id AND p.tenant_id = s.tenant_id
              WHERE s.tenant_id = $1 AND s.id = $2::uuid
              LIMIT 1`,
            [tenant, l.skuId],
          );
          const skuRow = sku.rows[0] as any;
          if (!skuRow) {
            await client.query("ROLLBACK");
            return NextResponse.json({ error: "One of the picked SKUs is no longer in the catalog." }, { status: 400 });
          }
          let unitCost = l.unitCost;
          if (unitCost === null) {
            const last = await client.query(
              `SELECT unit_cost::float8 AS unit_cost FROM public.erp_purchase_order_lines
                WHERE tenant_id = $1 AND sku_id = $2::uuid
                ORDER BY created_at DESC
                LIMIT 1`,
              [tenant, l.skuId],
            );
            unitCost = (last.rows[0] as any)?.unit_cost ?? null;
          }
          if (unitCost === null || !Number.isFinite(unitCost)) {
            await client.query("ROLLBACK");
            return NextResponse.json(
              { error: `No cost on file for ${skuRow.sku} and none was entered — enter the unit cost for that line.` },
              { status: 400 },
            );
          }
          resolvedLines.push({
            skuId: l.skuId,
            description: skuRow.product_name ? `${skuRow.product_name} (${skuRow.sku})` : String(skuRow.sku),
            quantity: l.quantity,
            unitCost,
            lineTotal: Math.round(l.quantity * unitCost * 100) / 100,
          });
        }
        const subtotal = resolvedLines.reduce((s, l) => s + l.lineTotal, 0);
        const poNumber = `PO-${Date.now().toString(36).toUpperCase()}`;
        const head = await client.query(
          `INSERT INTO public.erp_purchase_orders
             (id, tenant_id, po_number, vendor_id, warehouse_id, status, order_date,
              expected_date, currency, subtotal, tax_total, shipping_total, total,
              notes, created_by, created_at, updated_at)
           VALUES (gen_random_uuid(), $1, $2, $3::uuid, $4::uuid, 'pending_approval', CURRENT_DATE,
                   $5, 'USD', $6, 0, 0, $6, NULL, $7::uuid, now(), now())
           RETURNING id::text AS id`,
          [tenant, poNumber, vendorId, warehouseId, expectedDate, subtotal, userId],
        );
        const poId = String((head.rows[0] as any).id);
        for (const l of resolvedLines) {
          await client.query(
            `INSERT INTO public.erp_purchase_order_lines
               (id, tenant_id, purchase_order_id, sku_id, description,
                quantity_ordered, quantity_received, unit_cost, tax_amount, line_total, created_at)
             VALUES (gen_random_uuid(), $1, $2::uuid, $3::uuid, $4, $5, 0, $6, 0, $7, now())`,
            [tenant, poId, l.skuId, l.description, l.quantity, l.unitCost, l.lineTotal],
          );
        }
        await client.query("COMMIT");
        return NextResponse.json(
          { ok: true, poId, poNumber, total: subtotal, status: "pending_approval", lineCount: resolvedLines.length },
          { status: 201 },
        );
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      }
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/purchasing POST]", e.message);
    return NextResponse.json({ error: e.message || "Failed to raise the purchase order" }, { status: 500 });
  }
}
