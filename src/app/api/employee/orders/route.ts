import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";

// ============================================================================
// GET /api/employee/orders — C1 · Order Oversight, the EMPLOYEE read leg of
// the Admin Data Graph (C1 fans out Seller + Customer + Employee, all three
// reading the same order state). Admin writes commerce_orders through
// Orders & POS; this route reads those exact rows back for the shop floor:
// the order queue, honest status groupings, and order search (id / buyer
// email / tracking number).
//
// TENANT SCOPING (the customer-api-scoping standard): the tenant resolved
// from the request is a WHERE predicate in every statement below — orders
// are never listed whole and filtered in memory (commerce_orders has RLS
// disabled; the query predicate is the isolation). The caller must hold a
// crm_staff row in that tenant (the same staff resolution every other
// /api/employee route uses); anyone else gets an honest empty queue.
//
// PERMISSION GATE (Sunny, 2026-10-14; folded 2026-10-14 07:02 CDT):
// holding a staff row is identity, not entitlement — the order queue is
// BEYOND the employee shell's native functions, so it additionally
// requires an admin-granted module permission. There is no separate
// employee orders grant: the order read rides under §7.8 Inventory —
// an employee granted Inventory gets the orders table. The check
// mirrors the platform gate (requireModuleApi in
// src/lib/admin/modules.ts) over the same store the admin grant flow
// writes (POST /api/admin/permissions → portal_module_permissions, M3):
// a grant row for this staff member with module_code 'inventory' at
// read level or above ('none' is not a grant); an 'owner' staff record
// is full access, as in requireModuleApi. Staff without the Inventory
// grant get a 403 and no order data — never an empty queue dressed as
// entitlement. (An 'orders'-code grant alone does NOT open this route.)
//
// READ-ONLY by design: interventions (C2 force cancel / force refund /
// reroute) stay admin-side. SLA-breach thresholds are NOT computed here —
// no SLA config store exists for orders, and an invented threshold would
// be fiction; the groupings below are pure derivations of stored values.
// ============================================================================

const VIEWS = ["all", "unpaid", "to_fulfill", "shipped", "draft"] as const;
type View = (typeof VIEWS)[number];

const VIEW_SQL: Record<View, string> = {
  all: "TRUE",
  unpaid:
    "lower(o.payment_status) = 'unpaid' AND lower(o.status) NOT IN ('cancelled', 'cancelled_refunded')",
  to_fulfill:
    "lower(o.fulfillment_status) IN ('pending', 'unfulfilled') AND lower(o.status) NOT IN ('draft', 'cancelled', 'cancelled_refunded')",
  shipped: "lower(o.fulfillment_status) = 'shipped' OR lower(o.status) = 'shipped'",
  draft: "lower(o.status) = 'draft'",
};

// ILIKE pattern for a literal substring search — user input never becomes
// pattern syntax.
const ilikeLiteral = (s: string) => `%${s.replace(/[%_\\]/g, "\\$&")}%`;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const viewParam = (searchParams.get("view") || "all").toLowerCase();
  const view: View = (VIEWS as readonly string[]).includes(viewParam)
    ? (viewParam as View)
    : "all";
  const q = (searchParams.get("q") || "").trim();

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);

      // Gate, leg 1 — identity: the caller is staff of THIS tenant
      // (session-authoritative id, resolved to the tenant's own crm_staff
      // row — the B.7 pattern). The same statement resolves leg 2's inputs:
      // the staff role and whether an 'inventory' grant row exists at read
      // level or above (the requireModuleApi join, anchored on staff_id —
      // the grant readers never tenant-filter the join; the staff row
      // above is already tenant-predicated).
      const s = await client.query(
        `SELECT s.id::text AS id, s.role,
                EXISTS (
                  SELECT 1 FROM public.portal_module_permissions p
                    JOIN public.portal_users pu
                      ON pu.id = p.portal_user_id AND pu.tenant_id = s.tenant_id
                   WHERE pu.user_id = s.user_id AND p.module_key = 'inventory'
                     AND p.permission_level IN ('read', 'write', 'all')
                ) AS inventory_granted
           FROM public.crm_staff s
          WHERE s.tenant_id = $1 AND s.user_id = $2::uuid
          LIMIT 1`,
        [tenant, userId],
      );
      if (!s.rows[0]) {
        return NextResponse.json({
          orders: [],
          counts: { total: 0, unpaid: 0, to_fulfill: 0, shipped: 0, draft: 0 },
        });
      }

      // Gate, leg 2 — entitlement: an admin-granted Inventory module
      // permission (§7.8 — the orders table rides under it; there is no
      // separate employee orders grant) ('owner' staff records are full
      // access, mirroring requireModuleApi). No grant → 403 with an
      // honest body and NO order data in the payload.
      const staffRow = s.rows[0];
      if (staffRow.role !== "owner" && staffRow.inventory_granted !== true) {
        return NextResponse.json(
          {
            error:
              "The orders table comes with the Inventory module, which is not granted to you. An admin can grant it from Admin → Staff.",
            granted: false,
          },
          { status: 403 },
        );
      }

      const counts = await client.query(
        `SELECT
           count(*)::int AS total,
           count(*) FILTER (WHERE ${VIEW_SQL.unpaid})::int AS unpaid,
           count(*) FILTER (WHERE ${VIEW_SQL.to_fulfill})::int AS to_fulfill,
           count(*) FILTER (WHERE ${VIEW_SQL.shipped})::int AS shipped,
           count(*) FILTER (WHERE ${VIEW_SQL.draft})::int AS draft
         FROM public.commerce_orders o
         WHERE o.tenant_id = $1`,
        [tenant],
      );

      const params: unknown[] = [tenant];
      let searchSql = "";
      if (q) {
        params.push(ilikeLiteral(q));
        const p = `$${params.length}`;
        searchSql = `AND (o.id ILIKE ${p} OR o.customer_email ILIKE ${p} OR o.email ILIKE ${p} OR o.tracking_number ILIKE ${p})`;
      }

      const r = await client.query(
        `SELECT o.id, o.status, o.payment_status, o.fulfillment_status,
                o.fulfillment_method, o.subtotal, o.total_amount,
                COALESCE(o.customer_email, o.email) AS buyer_email,
                o.tracking_number, o.carrier, o.tracking_status,
                o.created_at
           FROM public.commerce_orders o
          WHERE o.tenant_id = $1
            AND (${VIEW_SQL[view]})
            ${searchSql}
          ORDER BY o.created_at DESC
          LIMIT 100`,
        params,
      );
      const orders = r.rows as Record<string, unknown>[];

      // Items for exactly the scoped orders above — order_id + tenant are
      // predicates in this statement too; the items table never leaves the
      // data layer whole. (Supplier columns exist on items and are NOT
      // selected — supplier identity is internal admin data, R5.)
      if (orders.length) {
        const ids = orders.map((o) => String(o.id));
        const items = await client.query(
          `SELECT id, order_id, name, quantity, unit_price
             FROM public.commerce_order_items
            WHERE tenant_id = $1 AND order_id = ANY($2::text[])
            ORDER BY created_at ASC`,
          [tenant, ids],
        );
        const byOrder = new Map<string, Record<string, unknown>[]>();
        for (const it of items.rows as Record<string, unknown>[]) {
          const list = byOrder.get(String(it.order_id)) ?? [];
          list.push({
            id: it.id,
            name: it.name,
            quantity: it.quantity,
            unitPrice: it.unit_price,
          });
          byOrder.set(String(it.order_id), list);
        }
        for (const o of orders) {
          o.items = byOrder.get(String(o.id)) ?? [];
        }
      }

      return NextResponse.json({
        orders: orders.map((o) => ({
          id: o.id,
          status: o.status,
          paymentStatus: o.payment_status,
          fulfillmentStatus: o.fulfillment_status,
          fulfillmentMethod: o.fulfillment_method,
          subtotal: o.subtotal,
          total: o.total_amount,
          buyerEmail: o.buyer_email,
          trackingNumber: o.tracking_number,
          carrier: o.carrier,
          trackingStatus: o.tracking_status,
          placedAt: o.created_at,
          items: o.items ?? [],
        })),
        counts: counts.rows[0],
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/orders GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load orders" }, { status: 500 });
  }
}
