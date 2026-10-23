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

// ---------------------------------------------------------------------------
// POST — the receiving floor's acts on one PO (BL-12).
//   { action: 'receive', received_items: [{ line_id, quantity }] } —
//     the admin commerce receive, mirrored inside one transaction:
//     per-line caps at the ordered quantity (the MOVEMENT is recorded
//     at the capped quantity, never the requested one), movements into
//     erp_inventory_movements at the tenant's MAIN warehouse / DEFAULT
//     bin, PO status derived from the lines after (never regressing
//     past what the lines show), and the stock-projection refresh for
//     each received SKU after commit.
//   { action: 'transition', status } — the admin create_po_status
//     transition map, verbatim; 'approved' requires full level.
// Gate: 'purchasing' write (approve: full). Tenant predicated
// throughout; the vendor is never read or returned (R5).
// ---------------------------------------------------------------------------

const PO_TRANSITIONS: Record<string, string[]> = {
  draft: ["pending_approval", "cancelled"],
  pending_approval: ["approved", "cancelled", "draft"],
  approved: ["sent", "cancelled"],
  sent: ["partially_received", "received", "cancelled"],
  partially_received: ["received", "cancelled"],
  received: ["closed"],
  closed: [],
  cancelled: [],
};

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(id)) {
    return NextResponse.json({ error: "Invalid purchase order id" }, { status: 400 });
  }
  const payload = await req.json().catch(() => null);
  const userId = await employeeUserId(payload?.user_id);
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const action = String(payload?.action || "").trim().toLowerCase();
  if (action !== "receive" && action !== "transition") {
    return NextResponse.json({ error: "action must be 'receive' or 'transition'" }, { status: 400 });
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "write")) return notAssigned();

      const head = await client.query(
        `SELECT status::text AS status FROM public.erp_purchase_orders
          WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
        [tenant, id],
      );
      const po = head.rows[0] as any;
      if (!po) {
        return NextResponse.json({ error: "Purchase order not found" }, { status: 404 });
      }
      const currentStatus = String(po.status);

      if (action === "transition") {
        const target = String(payload?.status || "").trim().toLowerCase();
        const allowed = PO_TRANSITIONS[currentStatus] || [];
        if (!allowed.includes(target)) {
          return NextResponse.json(
            { error: `Cannot transition PO from '${currentStatus}' to '${target}'` },
            { status: 400 },
          );
        }
        if (target === "approved" && !levelAtLeast(gate.level, "full")) {
          return NextResponse.json(
            { error: "Approving a purchase order needs the full level — a second pair of eyes, like a refund approval." },
            { status: 403 },
          );
        }
        await client.query(
          `UPDATE public.erp_purchase_orders SET status = $1, updated_at = now()
            WHERE tenant_id = $2 AND id = $3::uuid`,
          [target, tenant, id],
        );
        return NextResponse.json({ ok: true, status: target });
      }

      // ── receive ──────────────────────────────────────────────────
      const receivedItems = (Array.isArray(payload?.received_items) ? payload.received_items : [])
        .map((ri: any) => ({
          lineId: String(ri?.line_id || ""),
          skuId: String(ri?.sku_id || ""),
          quantity: Number(ri?.quantity || 0),
        }))
        .filter((ri: any) => (ri.lineId || ri.skuId) && ri.quantity > 0);
      if (receivedItems.length === 0) {
        return NextResponse.json(
          { ok: false, error: "No items to receive — receiving needs per-line quantities" },
          { status: 400 },
        );
      }

      const wh = await client.query(
        `SELECT id::text AS id FROM public.erp_warehouses
          WHERE tenant_id = $1 AND is_active
          ORDER BY (code = 'MAIN') DESC, created_at
          LIMIT 1`,
        [tenant],
      );
      const warehouseId = (wh.rows[0] as any)?.id ?? null;
      if (!warehouseId) {
        return NextResponse.json(
          { ok: false, error: "No active warehouse found for this store — receiving needs a warehouse" },
          { status: 400 },
        );
      }
      const bin = await client.query(
        `SELECT id::text AS id FROM public.erp_warehouse_locations
          WHERE tenant_id = $1 AND warehouse_id = $2::uuid AND code = 'DEFAULT' AND is_active
          LIMIT 1`,
        [tenant, warehouseId],
      );
      const binId = (bin.rows[0] as any)?.id ?? null;
      if (!binId) {
        return NextResponse.json(
          { ok: false, error: "The receiving warehouse has no DEFAULT bin — receiving needs one" },
          { status: 400 },
        );
      }

      const receivedSkuIds = new Set<string>();
      const result = await (async () => {
        await client.query("BEGIN");
        try {
          const lineRows = await client.query(
            `SELECT id::text AS id, sku_id::text AS sku_id,
                    quantity_ordered::float8 AS quantity_ordered,
                    quantity_received::float8 AS quantity_received,
                    unit_cost::float8 AS unit_cost
               FROM public.erp_purchase_order_lines
              WHERE tenant_id = $1 AND purchase_order_id = $2::uuid`,
            [tenant, id],
          );
          const lineById = new Map<string, any>(lineRows.rows.map((l: any) => [l.id, l]));
          const lineBySku = new Map<string, any>(lineRows.rows.map((l: any) => [l.sku_id, l]));
          let movementCount = 0;
          let skippedOver = 0;
          for (const ri of receivedItems) {
            const line = (ri.lineId ? lineById.get(ri.lineId) : undefined) || (ri.skuId ? lineBySku.get(ri.skuId) : undefined);
            if (!line) { skippedOver++; continue; }
            const remaining = Number(line.quantity_ordered) - Number(line.quantity_received);
            const appliedQty = Math.min(ri.quantity, Math.max(remaining, 0));
            if (appliedQty <= 0) { skippedOver++; continue; }
            await client.query(
              `UPDATE public.erp_purchase_order_lines
                  SET quantity_received = quantity_received + $1
                WHERE id = $2::uuid AND tenant_id = $3 AND purchase_order_id = $4::uuid`,
              [appliedQty, line.id, tenant, id],
            );
            line.quantity_received = Number(line.quantity_received) + appliedQty;
            await client.query(
              `INSERT INTO public.erp_inventory_movements
                 (id, tenant_id, movement_type, sku_id, warehouse_id, to_location_id,
                  quantity, unit_cost, source_type,
                  reference, reason, metadata, performed_by, occurred_at, created_at)
               VALUES (gen_random_uuid(), $1, 'purchase_receipt', $2::uuid, $3::uuid, $4::uuid, $5, $6,
                       'purchase_order', $7, 'PO receipt', '{}'::jsonb, $8::uuid, now(), now())`,
              [tenant, line.sku_id, warehouseId, binId, appliedQty, Number(line.unit_cost) || 0, id, userId],
            );
            movementCount++;
            receivedSkuIds.add(String(line.sku_id));
          }
          if (movementCount === 0) {
            await client.query("ROLLBACK");
            return NextResponse.json(
              { ok: false, error: skippedOver > 0 ? "Nothing was received — every requested line is already fully received on this PO" : "Nothing was received — the receipt could not be recorded" },
              { status: 400 },
            );
          }
          // Status from the lines themselves; never regress.
          let newStatus = currentStatus;
          if (lineRows.rows.length > 0) {
            const ordered = lineRows.rows.reduce((s: number, l: any) => s + Number(l.quantity_ordered), 0);
            const received = lineRows.rows.reduce((s: number, l: any) => s + Number(l.quantity_received), 0);
            if (ordered > 0 && received >= ordered) newStatus = "received";
            else if (received > 0) newStatus = "partially_received";
          } else {
            newStatus = "received";
          }
          if (newStatus !== currentStatus) {
            await client.query(
              `UPDATE public.erp_purchase_orders SET status = $1, updated_at = now()
                WHERE tenant_id = $2 AND id = $3::uuid`,
              [newStatus, tenant, id],
            );
          }
          await client.query("COMMIT");
          return NextResponse.json({
            ok: true, poId: id, status: newStatus, movementCount,
            skippedOverReceived: skippedOver,
          });
        } catch (e) {
          await client.query("ROLLBACK").catch(() => {});
          throw e;
        }
      })();

      // Best-effort projection refresh, after the receipt commits —
      // the erp_stock_levels view is the truth regardless.
      if ((result as any)?.ok) {
        for (const sid of receivedSkuIds) {
          await client.query(
            `SELECT public.erp_rebuild_stock_balances($1::uuid, $2::uuid, $3::uuid)`,
            [tenant, sid, warehouseId],
          ).catch(() => {});
        }
      }
      return result;
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/purchasing/[id] POST]", e.message);
    return NextResponse.json({ error: e.message || "Failed to update the purchase order" }, { status: 500 });
  }
}
