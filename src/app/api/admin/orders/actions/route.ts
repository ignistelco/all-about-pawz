// ---------------------------------------------------------------------------
// /api/admin/orders/actions/route.ts
//
// Order & Inventory + Fulfillment quick actions — FULL_FEATURE_TREE.txt
// Sections 4 and 5.
//
// Actions:
//   ORDERS: create_order, resend_alert, export_csv, review_return,
//           track_return, view_return, create_return
//   FULFILLMENT: advance_stage, batch_packing_slips, print_postage_label
//
// Packing slip / shipping label return structured data for the UI to
// render/print — they are data actions, not stubs.
//
// Tables: commerce_orders, commerce_order_items, erp_fulfillment_orders,
// customer_return_requests.
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server";
import { adminGet, adminCreate, adminUpdate, adminList, adminQuery, resolveTenantId} from "@/lib/admin-api";
import type { ShippoLabel } from "@/lib/shippo";
import { pgExec, pgQuery } from "@/lib/pg";
import { existingOrderLabel, logOrderEvent } from "@/lib/orders/lifecycle";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const T = {
  orders: "commerce_orders",
  orderItems: "commerce_order_items",
  fulfillment: "erp_fulfillment_orders",
  returns: "customer_return_requests",
};

const FULFILLMENT_STAGES = ["pending", "picking", "packing", "packed", "shipped", "delivered"];

// The orders lifecycle helpers (logOrderEvent) take a minimal { query }
// client. pgQuery matches that contract — it never throws (failures
// surface as []), and the helpers are built for exactly that: a failed
// event insert is non-fatal.
const pgLifecycleClient = {
  query: async (sql: string, params?: unknown[]) => ({
    rows: await pgQuery(sql, params ?? []),
  }),
};

export async function POST(req: NextRequest) {
  let body: Record<string, any> = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const action = String(body.action || "");
  const p = body.payload ?? body;

  try {
    switch (action) {
      // ── ORDERS ────────────────────────────────────────────────────
      case "create_order": {
        const order = await adminCreate(T.orders, {
          customer_id: p.customer_id || null,
          status: p.status || "pending",
          subtotal_cents: Number(p.subtotal_cents ?? 0),
          tax_cents: Number(p.tax_cents ?? 0),
          shipping_cents: Number(p.shipping_cents ?? 0),
          total_cents: Number(p.total_cents ?? 0),
          currency: p.currency || "USD",
          shipping_address: p.shipping_address || null,
          notes: p.notes || null,
          source: "admin",
        }, { tenantId: resolveTenantId(req) });
        const oj = await order.json().catch(() => null);
        if (oj?.error || oj?._empty) return order;
        const orderId = oj?.data?.id;
        // Line items
        const items = Array.isArray(p.items) ? p.items : [];
        const createdItems: any[] = [];
        for (const it of items) {
          const r = await adminCreate(T.orderItems, {
            order_id: orderId,
            catalog_item_id: it.catalog_item_id || null,
            sku: it.sku || null,
            name: it.name || null,
            quantity: Number(it.quantity ?? 1),
            unit_price_cents: Number(it.unit_price_cents ?? 0),
          }, { tenantId: resolveTenantId(req) });
          const rj = await r.json().catch(() => null);
          if (rj?.data) createdItems.push(rj.data);
        }
        return NextResponse.json({ data: oj?.data, items: createdItems }, { status: 201 });
      }
      case "resend_alert": {
        const orderId = String(p.order_id || "");
        if (!orderId) return NextResponse.json({ error: "order_id required" }, { status: 400 });
        const r = await adminUpdate(T.orders, orderId, { alert_resent_at: new Date().toISOString() }, { tenantId: resolveTenantId(req) });
        const rj = await r.clone().json().catch(() => null);
        if (!r.ok || rj?.error || rj?._empty || !rj?.data) return r;
        return NextResponse.json({ ok: true, order_id: orderId, alert_resent: true });
      }
      case "export_csv": {
        const q = adminQuery(req);
        const list = await adminList(T.orders, { tenantId: resolveTenantId(req),  limit: 1000, offset: 0, filters: q.filters });
        const lj = await list.json().catch(() => ({ data: [] }));
        const rows: any[] = lj?.data || [];
        const header = "id,status,total_cents,currency,created_at";
        const lines = rows.map((r: any) => [r.id, r.status, r.total_cents, r.currency, r.created_at].map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","));
        const csv = [header, ...lines].join("\n");
        return new NextResponse(csv, { headers: { "Content-Type": "text/csv", "Content-Disposition": "attachment; filename=orders-export.csv" } });
      }
      case "create_return":
      case "review_return": {
        if (action === "create_return") {
          return adminCreate(T.returns, {
            order_id: p.order_id || null,
            customer_id: p.customer_id || null,
            reason: p.reason || null,
            status: "requested",
            items: p.items || null,
          }, { tenantId: resolveTenantId(req) });
        }
        const id = String(p.return_id || "");
        if (!id) return NextResponse.json({ error: "return_id required" }, { status: 400 });
        return adminGet(T.returns, id, { tenantId: resolveTenantId(req) });
      }
      case "track_return":
      case "view_return": {
        const id = String(p.return_id || "");
        if (!id) return NextResponse.json({ error: "return_id required" }, { status: 400 });
        return adminGet(T.returns, id, { tenantId: resolveTenantId(req) });
      }

      // ── FULFILLMENT ───────────────────────────────────────────────
      case "advance_fulfillment_stage": {
        const id = String(p.fulfillment_id || p.order_id || "");
        if (!id) return NextResponse.json({ error: "fulfillment_id required" }, { status: 400 });
        const cur = await adminGet(T.fulfillment, id, { tenantId: resolveTenantId(req) });
        const cj = await cur.json().catch(() => null);
        if (cj?._empty) {
          // Fall back to advancing the order itself
          const o = await adminGet(T.orders, id, { tenantId: resolveTenantId(req) });
          const oj = await o.json().catch(() => null);
          if (!oj?.data) return NextResponse.json({ error: "Fulfillment/order not found" }, { status: 404 });
          const curStage = String(oj.data.fulfillment_status || oj.data.status || "pending");
          const next = FULFILLMENT_STAGES[FULFILLMENT_STAGES.indexOf(curStage) + 1] || curStage;
          return adminUpdate(T.orders, id, { fulfillment_status: next }, { tenantId: resolveTenantId(req) });
        }
        if (!cj?.data) return NextResponse.json({ error: "Fulfillment not found" }, { status: 404 });
        const curStage = String(cj.data.stage || "pending");
        const next = FULFILLMENT_STAGES[FULFILLMENT_STAGES.indexOf(curStage) + 1] || curStage;
        return adminUpdate(T.fulfillment, id, { stage: next, [`${next}_at`]: new Date().toISOString() }, { tenantId: resolveTenantId(req) });
      }
      case "packing_slip": {
        const orderId = String(p.order_id || "");
        if (!orderId) return NextResponse.json({ error: "order_id required" }, { status: 400 });
        const o = await adminGet(T.orders, orderId, { tenantId: resolveTenantId(req) });
        const oj = await o.json().catch(() => null);
        if (!oj?.data) return NextResponse.json({ error: "Order not found" }, { status: 404 });
        const items = await adminList(T.orderItems, { tenantId: resolveTenantId(req),  filters: { order_id: orderId }, limit: 200 });
        const ij = await items.json().catch(() => ({ data: [] }));
        return NextResponse.json({ data: { order: oj.data, items: ij.data || [], generated_at: new Date().toISOString() } });
      }
      case "batch_packing_slips": {
        const ids: string[] = Array.isArray(p.order_ids) ? p.order_ids : [];
        if (!ids.length) return NextResponse.json({ error: "order_ids required" }, { status: 400 });
        const slips: any[] = [];
        for (const oid of ids.slice(0, 50)) {
          const o = await adminGet(T.orders, oid, { tenantId: resolveTenantId(req) });
          const oj = await o.json().catch(() => null);
          if (oj?.data) slips.push({ order: oj.data });
        }
        return NextResponse.json({ data: slips, count: slips.length });
      }
      case "shipping_label":
      case "print_postage_label": {
        // Purchase a REAL carrier label via Shippo. Honest "not configured"
        // state when no API key — never fakes a label.
        const orderId = String(p.order_id || "");
        if (!orderId) return NextResponse.json({ error: "order_id required" }, { status: 400 });
        const o = await adminGet(T.orders, orderId, { tenantId: resolveTenantId(req) });
        const oj = await o.json().catch(() => null);
        const od = oj?.data;
        if (!od) return NextResponse.json({ error: "Order not found" }, { status: 404 });

        // Double-buy guard — the same rule the order-screen label endpoint
        // enforces: an order that already carries a tracking number is
        // refused BEFORE purchasing, because a second buy would silently
        // overwrite the label already paid for. The one deliberate
        // exception is replace: true in the payload.
        const existingLabel = existingOrderLabel(od);
        if (existingLabel && p.replace !== true) {
          return NextResponse.json({
            error: "order_already_labeled",
            message: `Order already has a ${existingLabel.carrier || "carrier"} label (tracking ${existingLabel.trackingNumber}). Buying another label would replace it — include replace: true to buy a replacement label deliberately.`,
            carrier: existingLabel.carrier,
            trackingNumber: existingLabel.trackingNumber,
          }, { status: 409 });
        }

        let to: { name: string; street1: string; city: string; state: string; zip: string } | null = null;
        try {
          const a = typeof od.shipping_address === "string" ? JSON.parse(od.shipping_address) : od.shipping_address;
          if (a && (a.zip || a.postal_code)) {
            to = {
              name: a.name || od.customer_name || od.customer_email || "Customer",
              street1: a.street1 || a.address1 || a.street || "",
              city: a.city || "", state: a.state || "",
              zip: a.zip || a.postal_code || "",
            };
          }
        } catch { /* fall through */ }
        if (!to || !to.zip) {
          return NextResponse.json({
            error: "no_shipping_address",
            message: "Order has no usable shipping address — cannot purchase a label.",
          }, { status: 400 });
        }

        let label: ShippoLabel;
        try {
          const { shippoBuyLabel } = await import("@/lib/shippo");
          label = await shippoBuyLabel({
            to: { ...to, email: od.customer_email || undefined },
            weightLb: Number(p.weight_lb) || 2,
            carrier: p.carrier ? String(p.carrier) : undefined,
            orderId, // return address resolves to the order's seller / house tenant
          });
        } catch (e: any) {
          const msg = String(e?.message || "");
          if (msg === "shippo_not_configured") {
            return NextResponse.json({
              error: "shippo_not_configured",
              message: "Shipping is not configured — set SHIPPO_API_KEY (or SHIPPO_TEST_API) to purchase labels.",
            }, { status: 503 });
          }
          if (e?.name === "ReturnAddressError" || msg.startsWith("Return address")) {
            return NextResponse.json({ error: "return_address_not_set", message: msg }, { status: 422 });
          }
          return NextResponse.json({ error: msg || "label purchase failed" }, { status: 502 });
        }

        // Persist ONLY the real label — the exact shape the order-screen
        // label endpoint (POST /api/admin/orders/[id]/label) and the
        // commerce purchase flow use: tracking + carrier + metadata stamps
        // on the order, the label record, and the fulfillment event.
        // (commerce_orders has NO shipping_label_generated_at column — the
        // stamp lives in metadata. The old adminUpdate wrote that column,
        // failed, and its result was never checked, so a purchased label's
        // tracking was silently lost: money spent, nothing recorded.)
        // The order UPDATE is CHECKED: the label is already bought at this
        // point, so a failed save surfaces loudly — with the tracking
        // number, so the purchase can be recovered — instead of success.
        const tenant = resolveTenantId(req);
        const orderUpdated = await pgExec(
          `UPDATE public.commerce_orders
              SET tracking_number = $2, carrier = $3,
                  metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
                    'label_purchased_at', now()::text,
                    'label_provider', $4,
                    'label_test_mode', $5),
                  updated_at = now()
            WHERE id::text = $1 AND tenant_id = $6`,
          [orderId, label.trackingNumber, label.provider, label.provider, !!label.testMode, tenant],
        );
        if (orderUpdated === 0) {
          return NextResponse.json({
            error: "label_purchased_not_saved",
            message: `A ${label.provider} label was purchased (tracking ${label.trackingNumber}) but could not be saved on order ${orderId}. Do NOT buy another label — record this tracking number on the order manually.`,
            trackingNumber: label.trackingNumber,
            provider: label.provider,
            labelUrl: label.labelUrl,
          }, { status: 500 });
        }
        const labelRowSaved = await pgExec(
          `INSERT INTO public.commerce_shipping_labels
             (tenant_id, carrier, tracking_number, label_type, label_uri, postage_amount, created_at)
           VALUES ($1, $2, $3, 'shipping', $4, $5, now())`,
          [tenant, label.provider, label.trackingNumber, label.labelUrl || null, label.rateCents / 100],
        );
        if (labelRowSaved === 0) {
          console.error("[orders/actions shipping_label] label row insert failed (non-fatal)");
        }
        await logOrderEvent(pgLifecycleClient, tenant, orderId, "label_purchased",
          String(od.fulfillment_status || "pending"), String(od.fulfillment_status || "pending"),
          {
            carrier: label.provider, trackingNumber: label.trackingNumber,
            service: label.service, rateCents: label.rateCents, testMode: !!label.testMode,
            // A deliberate replacement (replace: true) names the label it
            // replaced, so the order's history shows both tracking numbers.
            ...(existingLabel
              ? { replaced: true, replacedCarrier: existingLabel.carrier, replacedTrackingNumber: existingLabel.trackingNumber }
              : {}),
          });
        return NextResponse.json({
          data: {
            order: od,
            label: {
              labelUrl: label.labelUrl,
              trackingNumber: label.trackingNumber,
              trackingUrl: label.trackingUrl,
              provider: label.provider,
              service: label.service,
              rateCents: label.rateCents,
              testMode: label.testMode,
            },
          },
        });
      }

      default:
        return NextResponse.json({ error: `Unknown order action: ${action}` }, { status: 400 });
    }
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "order action failed", action }, { status: 500 });
  }
}
