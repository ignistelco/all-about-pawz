// ---------------------------------------------------------------------------
// /api/admin/commerce/actions/route.ts
//
// Commerce / inventory / purchase orders / fulfillment / coupons quick
// actions. Each handler:
//   1. Strips the FIRST module prefix (accts_* / apt_* / crm_* / fulfill_*
//      / order_* / po_*) so the case keys match the registry.
//   2. Performs a real transactional write.
//   3. Appends a row to commerce_audit_log / erp_audit_log.
//   4. Returns structured JSON for TanStack cache invalidation.
//
// CRITICAL FIX vs previous version: every stub case key was the LAST
// underscore-segment of the registry code (e.g. `case 'coupons'` for
// `accts_register_coupons`). The prefix-stripping regex `^[a-z]+_` only
// strips the FIRST run, so `accts_register_coupons` becomes
// `register_coupons`, NOT `coupons`. Every "short" stub case was dead
// code. This rewrite uses the correct prefix-stripped names.
//
// Also fixed real-handler bugs:
//   - erp_inventory_movements.movement_type CHECK enum: 'receipt' invalid
//     (use 'purchase_receipt'); metadata jsonb is NOT NULL
//   - erp_purchase_orders.status CHECK enum: 'ordered' invalid
//     (use 'sent' for new POs, 'received' for receipts); subtotal/tax_total/
//     shipping_total/total are NOT NULL
//   - commerce_inventory_events has no `reference` or `occurred_at` columns
//     (use `payload` jsonb and rely on `created_at` default)
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { pgExec, pgQuery } from "@/lib/pg";
import { auditAction, getActorIdFromRequest } from "@/lib/quick-actions/audit";
import { existingOrderLabel, loadOrder, logOrderEvent, parseShipTo } from "@/lib/orders/lifecycle";
import type { ShippoLabel } from "@/lib/shippo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Cheap UUID shape check — used to coerce non-UUID business keys (e.g.
 * "PAY-AB12", "order-test-1") to NULL for tables whose entity_id column
 * is UUID-typed. */
function isUuid(s: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}

type LabelPurchaseResult =
  | { ok: true; status: 200; body: Record<string, unknown> }
  | { ok: false; status: number; body: Record<string, unknown> };

// The orders lifecycle helpers (loadOrder / logOrderEvent) take a minimal
// { query } client. pgQuery matches that contract — it never throws
// (failures surface as []), and the helpers are built for exactly that:
// an empty load reads as "not found", a failed event insert is non-fatal.
const pgLifecycleClient = {
  query: async (sql: string, params?: unknown[]) => ({
    rows: await pgQuery(sql, params ?? []),
  }),
};

/**
 * Shared real label purchase — used by both `shipping_label` and `postage`.
 * Purchases a REAL carrier label via Shippo or direct USPS. Honest
 * "not configured" states when no API key — never fakes a label.
 */
async function purchaseShippingLabel(opts: {
  orderId: string;
  payload: Record<string, unknown>;
  action: string;
  actorId: string | null;
  ip: string | null;
  tenant: string;
}): Promise<LabelPurchaseResult> {
  const { orderId, payload, action, actorId, ip, tenant } = opts;

  // Load the order through the SAME helper the order-screen label endpoint
  // (POST /api/admin/orders/[id]/label) uses — it resolves the customer
  // from both customer stores and compares the TEXT order id as text.
  // (The previous inline SELECT named a nonexistent customer_name column
  // and compared id = $::uuid against the TEXT id — both error against the
  // live schema, pgQuery swallowed them, and every call 404'd.)
  const order = await loadOrder(pgLifecycleClient, tenant, orderId);
  if (!order) {
    return { ok: false, status: 404, body: { error: "Order not found" } };
  }

  // Double-buy guard — the same rule the order-screen label endpoint
  // enforces (POST /api/admin/orders/[id]/label): an order that already
  // carries a tracking number is refused BEFORE any purchase, because a
  // second buy would silently overwrite the label already paid for. The
  // one deliberate exception is replace: true in the payload; the
  // replacement is then noted in the fulfillment event below.
  const replace = payload.replace === true;
  const existingLabel = existingOrderLabel(order);
  if (existingLabel && !replace) {
    return {
      ok: false, status: 409,
      body: {
        ok: false, error: "order_already_labeled",
        message: `Order already has a ${existingLabel.carrier || "carrier"} label (tracking ${existingLabel.trackingNumber}). Buying another label would replace it — include replace: true in the payload to buy a replacement label deliberately.`,
        carrier: existingLabel.carrier, trackingNumber: existingLabel.trackingNumber,
      },
    };
  }

  // Parse the ship-to with the shared parser — stored addresses are usually
  // the plain shop-checkout string ("1486 Charles St · Memphis, TN 38141"),
  // sometimes JSON. No recoverable ZIP → refuse below, never guess.
  const to = parseShipTo(
    order.shipping_address,
    order.customer_name || order.customer_email_resolved || "Customer",
  );

  if (!to || !to.zip) {
    return {
      ok: false, status: 400,
      body: { ok: false, error: "no_shipping_address", message: "Order has no usable shipping address — cannot purchase a label." },
    };
  }

  const weightLb = Number(payload.weight_lb) || 2;
  const carrier = payload.carrier ? String(payload.carrier) : undefined;
  // Carrier switcher: explicit per-request override wins, then the admin
  // default (app_settings shipping.label_provider), then shippo.
  const { getShippingSettings } = await import("@/lib/shipping/settings");
  const requestedProvider = String(payload.label_provider || "").toLowerCase();
  const labelProvider: "shippo" | "usps" =
    requestedProvider === "usps" || requestedProvider === "shippo"
      ? requestedProvider
      : (await getShippingSettings()).defaultProvider;

  // Normalized label shape across providers.
  type LabelOut = {
    labelUrl: string; trackingNumber: string; trackingUrl?: string;
    provider: string; service: string; rateCents: number;
    testMode?: boolean; simulated?: boolean;
  };
  let label: LabelOut;

  if (labelProvider === "usps") {
    // Direct USPS API path (owner's own USPS API codes) — bypasses Shippo.
    let usps: import("@/lib/shipping/usps-client").UspsLabelResult | null;
    try {
      const { createShippingLabel } = await import("@/lib/shipping/usps-client");
      usps = await createShippingLabel({
        toName: to.name,
        toAddress1: to.street1,
        toCity: to.city,
        toState: to.state,
        toZIP: to.zip,
        weight: Math.round(Math.max(1, weightLb * 16)), // ounces
        orderId, // return address resolves to the order's seller / house tenant
      });
    } catch (e: any) {
      if (e?.name === "ReturnAddressError") {
        return { ok: false, status: 422, body: { ok: false, error: "return_address_not_set", message: String(e.message) } };
      }
      return { ok: false, status: 502, body: { ok: false, error: String(e?.message || "usps_label_failed") } };
    }
    if (!usps) {
      return {
        ok: false, status: 503,
        body: { ok: false, error: "usps_not_configured", message: "USPS is not configured — add USPS API credentials in Admin → Settings → Shipping." },
      };
    }
    if (usps.simulated) {
      // A simulated label carries an invented tracking number — it is a
      // FAILED purchase, never a success, and nothing is saved (same rule
      // as the order-screen label endpoint). createShippingLabel no longer
      // simulates at all; this branch stays as a defensive guard.
      return {
        ok: false, status: 422,
        body: { ok: false, error: "label_unavailable", message: "USPS could not issue a real label for this order. Nothing was saved." },
      };
    }
    label = {
      labelUrl: usps.labelUrl, trackingNumber: usps.trackingNumber,
      provider: "USPS", service: usps.mailClass,
      rateCents: Math.round(Number(usps.postage || 0) * 100),
    };
  } else {
    // Shippo path — purchases a REAL carrier label. Honest "not configured"
    // state when no API key — never fakes a label.
    let shippoLabel: ShippoLabel;
    try {
      const { shippoBuyLabel } = await import("@/lib/shippo");
      shippoLabel = await shippoBuyLabel({
        to: { ...to, email: order.customer_email_resolved || undefined },
        weightLb, carrier,
        orderId, // return address resolves to the order's seller / house tenant
      });
    } catch (e: any) {
      const msg = String(e?.message || "");
      if (msg === "shippo_not_configured") {
        return {
          ok: false, status: 503,
          body: { ok: false, error: "shippo_not_configured", message: "Shipping is not configured — set a Shippo API key in Admin → Settings → Shipping." },
        };
      }
      if (e?.name === "ReturnAddressError") {
        return { ok: false, status: 422, body: { ok: false, error: "return_address_not_set", message: msg } };
      }
      return { ok: false, status: 502, body: { ok: false, error: msg || "label purchase failed" } };
    }
    label = { ...shippoLabel };
  }

  // Persist ONLY the real label — the exact shape the order-screen label
  // endpoint uses: tracking + carrier + metadata stamps on the order, the
  // label record, and the fulfillment event. (commerce_orders has NO
  // shipping_label_generated_at column — the stamp lives in metadata — and
  // the old UPDATE also compared the TEXT id to $::uuid, so it errored on
  // every call; pgExec swallowed it and the action reported success while
  // saving NO tracking.)
  // The order UPDATE is CHECKED: the label is already bought at this point,
  // so a failed save surfaces loudly — with the tracking number, so the
  // purchase can be recovered — instead of a silent success.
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
    return {
      ok: false, status: 500,
      body: {
        ok: false, error: "label_purchased_not_saved",
        message: `A ${label.provider} label was purchased (tracking ${label.trackingNumber}) but could not be saved on order ${orderId}. Do NOT buy another label — record this tracking number on the order manually.`,
        label: { trackingNumber: label.trackingNumber, provider: label.provider, labelUrl: label.labelUrl },
      },
    };
  }
  const labelRowSaved = await pgExec(
    `INSERT INTO public.commerce_shipping_labels
       (tenant_id, carrier, tracking_number, label_type, label_uri, postage_amount, created_at)
     VALUES ($1, $2, $3, 'shipping', $4, $5, now())`,
    [tenant, label.provider, label.trackingNumber, label.labelUrl || null, label.rateCents / 100],
  );
  if (labelRowSaved === 0) {
    console.error("[commerce/actions shipping_label] label row insert failed (non-fatal)");
  }
  await logOrderEvent(pgLifecycleClient, tenant, orderId, "label_purchased",
    String(order.fulfillment_status || "pending"), String(order.fulfillment_status || "pending"),
    {
      carrier: label.provider, trackingNumber: label.trackingNumber,
      service: label.service, rateCents: label.rateCents, testMode: !!label.testMode,
      // A deliberate replacement (replace: true) names the label it
      // replaced, so the order's history shows both tracking numbers.
      ...(existingLabel
        ? { replaced: true, replacedCarrier: existingLabel.carrier, replacedTrackingNumber: existingLabel.trackingNumber }
        : {}),
    });
  await auditAction({ action, domain: "commerce", tableName: "commerce_orders", recordId: orderId, afterData: { trackingNumber: label.trackingNumber, provider: label.provider }, actorUserId: actorId, ipAddress: ip });
  return {
    ok: true, status: 200,
    body: {
      ok: true, orderId,
      label: {
        labelUrl: label.labelUrl,
        trackingNumber: label.trackingNumber,
        trackingUrl: label.trackingUrl || "",
        provider: label.provider,
        service: label.service,
        rateCents: label.rateCents,
        testMode: label.testMode || false,
        simulated: label.simulated || false,
        labelProvider,
      },
    },
  };
}

export async function POST(req: NextRequest) {
  const tenant = resolveTenantId(req);
  const gate = await requireModuleApi("products_services", "write");
  if (gate) return gate;

  let action = "";
  let payload: Record<string, unknown> = {};
  let actorId: string | null = null;
  let ip: string | null = null;

  try {
    const body = await req.json();
    action = String(body.action || "");
    payload = body.payload ?? body;
    delete (payload as Record<string, unknown>).action;
    actorId = await getActorIdFromRequest(req);
    ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  } catch (e) {
    return NextResponse.json({ error: `Invalid request body: ${e instanceof Error ? e.message : "unknown"}` }, { status: 400 });
  }

  // Palette alias: registry reg-discounts → "discounts"; the handler below is
  // register_discounts (the name the useActions hooks send).
  const strippedAction = action.replace(/^[a-z]+_/, "");
  const shortAction = strippedAction === "discounts" ? "register_discounts" : strippedAction;

  try {
    switch (shortAction) {
      // ───────────────────────────────────────────────────────────────────
      // INVENTORY handlers
      // ───────────────────────────────────────────────────────────────────

      case "restock_inventory":
      case "add_inventory":
      case "restock": {
        // inv_restock_inventory / apt_add_inventory
        // ALSO accept "restock" (frontend registry ID `order-restock`
        // prefix-strips `order_` → `restock`).
        // INSERT a new inventory movement (purchase receipt or adjustment).
        // CHECK constraint: movement_type IN (erp_inventory_movement_type)
        // We accept 'receive' | 'purchase_receipt' | 'adjustment' from the
        // caller and default to 'purchase_receipt'.
        const VALID_MOVEMENT = new Set([
          "opening","purchase_receipt","sale","return","transfer","adjustment",
          "damage","scrap","count_adjustment","reservation","reservation_release",
          "allocation","deallocation","pick","unpick","pack","unpack","ship",
          "receive","putaway","cycle_count","reclassification","cost_adjustment",
        ]);
        let movementType = String(payload.movement_type || "purchase_receipt");
        if (!VALID_MOVEMENT.has(movementType)) movementType = "purchase_receipt";
        const skuId = String(payload.sku_id || "");
        const warehouseId = payload.warehouse_id ? String(payload.warehouse_id) : null;
        const quantity = Number(payload.quantity || 0);
        const unitCost = Number(payload.unit_cost ?? payload.cost ?? 0);
        const reason = payload.reason ? String(payload.reason) : "manual_restock";
        const reference = payload.reference ? String(payload.reference) : null;
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.erp_inventory_movements
             (id, tenant_id, movement_type, sku_id, warehouse_id, quantity,
              unit_cost, source_type, reference, reason, metadata, performed_by, occurred_at, created_at)
           VALUES (gen_random_uuid(), $1, $2, $3::uuid, $4::uuid, $5, $6,
                   'manual', $7, $8, '{}'::jsonb, $9::uuid, now(), now())
           RETURNING id`,
          [tenant, movementType, skuId, warehouseId, quantity, unitCost, reference, reason, actorId],
        );
        const movementId = rows[0]?.id ?? null;
        if (!movementId) {
          return NextResponse.json({ ok: false, error: "Inventory movement could not be recorded — the restock was not saved" }, { status: 500 });
        }
        await auditAction({ action, domain: "erp", tableName: "erp_inventory_movements", recordId: movementId, afterData: { movementType, skuId, quantity, unitCost, reason }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, movementId, movementType, skuId, quantity, unitCost });
      }

      // ───────────────────────────────────────────────────────────────────
      // PURCHASE ORDER handlers
      // ───────────────────────────────────────────────────────────────────

      case "create_po": {
        // order_create_po / po_create → create_po
        // CHECK constraint: status IN ('draft','pending_approval','approved',
        // 'sent','partially_received','received','closed','cancelled')
        // POs are created as pending_approval — must be approved before sending to vendor.
        const vendorId = String(payload.vendor_id || "");
        const warehouseId = payload.warehouse_id ? String(payload.warehouse_id) : null;
        const poNumber = String(payload.po_number || `PO-${Date.now().toString(36).toUpperCase()}`);
        const currency = String(payload.currency || "USD");
        const expectedDate = payload.expected_date ? String(payload.expected_date) : null;
        const expectedTotal = Number(payload.expected_total ?? payload.total ?? 0);
        const lineItems = (payload.line_items as Array<{ sku_id?: string; description?: string; quantity?: number; unit_cost?: number; subtotal?: number; tax_amount?: number }>) || [];
        const subtotal = lineItems.length
          ? lineItems.reduce((s, i) => s + Number(i.subtotal ?? (Number(i.quantity || 0) * Number(i.unit_cost || 0))), 0)
          : expectedTotal;
        const taxTotal = Number(payload.tax_total ?? lineItems.reduce((s, i) => s + Number(i.tax_amount || 0), 0));
        const shippingTotal = Number(payload.shipping_total ?? 0);
        const total = subtotal + taxTotal + shippingTotal;
        const notes = payload.notes ? String(payload.notes) : null;
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.erp_purchase_orders
             (id, tenant_id, po_number, vendor_id, warehouse_id, status, order_date,
              expected_date, currency, subtotal, tax_total, shipping_total, total,
              notes, created_by, created_at, updated_at)
           VALUES (gen_random_uuid(), $1, $2, $3::uuid, $4::uuid, 'pending_approval', CURRENT_DATE,
                  $5, $6, $7, $8, $9, $10, $11, $12::uuid, now(), now())
           RETURNING id`,
          [tenant, poNumber, vendorId, warehouseId, expectedDate, currency, subtotal, taxTotal, shippingTotal, total, notes, actorId],
        );
        const poId = rows[0]?.id ?? null;
        if (!poId) {
          return NextResponse.json({ ok: false, error: `Purchase order ${poNumber} could not be created — the PO was not saved` }, { status: 500 });
        }
        // Insert line items into erp_purchase_order_lines
        let lineCount = 0;
        if (poId) {
          for (const li of lineItems) {
            const skuId = li.sku_id ? String(li.sku_id) : null;
            const qty = Number(li.quantity || 0);
            const unitCost = Number(li.unit_cost || 0);
            if (!skuId || qty <= 0) continue;
            const lineTotal = Number(li.subtotal ?? (qty * unitCost));
            const taxAmt = Number(li.tax_amount || 0);
            await pgExec(
              `INSERT INTO public.erp_purchase_order_lines
                 (id, tenant_id, purchase_order_id, sku_id, description,
                  quantity_ordered, quantity_received, unit_cost, tax_amount, line_total, created_at)
               VALUES (gen_random_uuid(), $1, $2::uuid, $3::uuid, $4, $5, 0, $6, $7, $8, now())`,
              [tenant, poId, skuId, li.description ? String(li.description) : null, qty, unitCost, taxAmt, lineTotal],
            );
            lineCount++;
          }
        }
        await auditAction({ action, domain: "erp", tableName: "erp_purchase_orders", recordId: poId, afterData: { poNumber, vendorId, total, lineCount }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, poId, poNumber, vendorId, total, status: "pending_approval", lineCount });
      }

      case "receive_po":
      case "receive": {
        // po_receive → receive (legacy alias receive_po)
        // received_items: [{ line_id?, sku_id, quantity, unit_cost }]
        // Updates quantity_received on lines, inserts inventory movements,
        // sets PO status to partially_received or received.
        const poId = String(payload.po_id || "");
        const receivedItems = (payload.received_items as Array<{ line_id?: string; sku_id?: string; quantity?: number; unit_cost?: number }>) || [];
        let movementCount = 0;
        for (const ri of receivedItems) {
          const skuId = ri.sku_id ? String(ri.sku_id) : null;
          const qty = Number(ri.quantity || 0);
          const cost = Number(ri.unit_cost || 0);
          const lineId = ri.line_id ? String(ri.line_id) : null;
          if (!skuId || qty <= 0) continue;
          // Update quantity_received on the PO line (capped by CHECK constraint)
          if (lineId) {
            await pgExec(
              `UPDATE public.erp_purchase_order_lines
                  SET quantity_received = LEAST(quantity_ordered, quantity_received + $1)
                WHERE id = $2::uuid AND tenant_id = $3 AND purchase_order_id = $4::uuid`,
              [qty, lineId, tenant, poId],
            );
          } else {
            // Fallback: match by sku_id on this PO
            await pgExec(
              `UPDATE public.erp_purchase_order_lines
                  SET quantity_received = LEAST(quantity_ordered, quantity_received + $1)
                WHERE purchase_order_id = $2::uuid AND tenant_id = $3 AND sku_id = $4::uuid`,
              [qty, poId, tenant, skuId],
            );
          }
          const moved = await pgExec(
            `INSERT INTO public.erp_inventory_movements
               (id, tenant_id, movement_type, sku_id, quantity, unit_cost, source_type,
                reference, reason, metadata, performed_by, occurred_at, created_at)
             VALUES (gen_random_uuid(), $1, 'purchase_receipt', $2::uuid, $3, $4,
                     'purchase_order', $5, 'PO receipt', '{}'::jsonb, $6::uuid, now(), now())`,
            [tenant, skuId, qty, cost, poId, actorId],
          );
          if (moved) movementCount++;
        }
        // Determine status: received if all lines fully received, else partially_received
        const lineTotals = await pgQuery<{ ordered: string; received: string }>(
          `SELECT COALESCE(SUM(quantity_ordered),0)::text AS ordered,
                  COALESCE(SUM(quantity_received),0)::text AS received
             FROM public.erp_purchase_order_lines
            WHERE purchase_order_id = $1::uuid AND tenant_id = $2`,
          [poId, tenant],
        );
        const ordered = Number(lineTotals[0]?.ordered || 0);
        const received = Number(lineTotals[0]?.received || 0);
        const newStatus = ordered > 0 && received >= ordered ? "received" : movementCount > 0 ? "partially_received" : "sent";
        const updated = await pgExec(
          `UPDATE public.erp_purchase_orders
              SET status = $1, updated_at = now()
            WHERE id = $2::uuid AND tenant_id = $3`,
          [newStatus, poId, tenant],
        );
        await auditAction({ action, domain: "erp", tableName: "erp_purchase_orders", recordId: poId, afterData: { status: newStatus, movementCount }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, poId, updated, status: newStatus, movementCount });
      }

      case "create_po_status": {
        // PO status transitions with approval workflow validation.
        // Allowed: pending_approval → approved | cancelled | draft
        //          approved → sent | cancelled
        //          sent → partially_received | received | cancelled
        //          draft → pending_approval | cancelled
        const poId = String(payload.po_id || "");
        const status = String(payload.status || "draft");
        const allowedTransitions: Record<string, string[]> = {
          draft: ["pending_approval", "cancelled"],
          pending_approval: ["approved", "cancelled", "draft"],
          approved: ["sent", "cancelled"],
          sent: ["partially_received", "received", "cancelled"],
          partially_received: ["received", "cancelled"],
          received: ["closed"],
          closed: [],
          cancelled: [],
        };
        const current = await pgQuery<{ status: string }>(
          `SELECT status FROM public.erp_purchase_orders WHERE id = $1::uuid AND tenant_id = $2`,
          [poId, tenant],
        );
        const cur = current[0]?.status;
        if (!cur) {
          return NextResponse.json({ ok: false, error: "PO not found" }, { status: 404 });
        }
        const allowed = allowedTransitions[cur] || [];
        if (!allowed.includes(status)) {
          return NextResponse.json(
            { ok: false, error: `Cannot transition PO from '${cur}' to '${status}'` },
            { status: 400 },
          );
        }
        const updated = await pgExec(
          `UPDATE public.erp_purchase_orders SET status = $1, updated_at = now()
            WHERE id = $2::uuid AND tenant_id = $3`,
          [status, poId, tenant],
        );
        await auditAction({ action, domain: "erp", tableName: "erp_purchase_orders", recordId: poId, afterData: { from: cur, to: status, updated }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, poId, status, updated });
      }

      // ───────────────────────────────────────────────────────────────────
      // ORDER handlers
      // ───────────────────────────────────────────────────────────────────

      case "create_order":
      case "create": {
        // order_create → create (legacy alias create_order)
        // CRITICAL: po_create (from frontend `po-create`) ALSO strips to
        // "create" because the prefix-strip `^[a-z]+_` matches `po_`. To
        // avoid creating an order when the user wanted a PO, dispatch
        // based on the original action_code here.
        if (action === "po_create" || action === "po_create_po" || action === "po-create") {
          // Route to the create_po handler logic by re-dispatching via the
          // full action_code. We can't `goto` in JS, so duplicate the PO
          // creation logic inline. (Mirrors case "create_po" above.)
          const vendorId = String(payload.vendor_id || "");
          const warehouseId = payload.warehouse_id ? String(payload.warehouse_id) : null;
          const poNumber = String(payload.po_number || `PO-${Date.now().toString(36).toUpperCase()}`);
          const currency = String(payload.currency || "USD");
          const expectedDate = payload.expected_date ? String(payload.expected_date) : null;
          const expectedTotal = Number(payload.expected_total ?? payload.total ?? 0);
          const lineItems = (payload.line_items as Array<{ subtotal?: number; quantity?: number; unit_cost?: number }>) || [];
          const subtotal = lineItems.length
            ? lineItems.reduce((s, i) => s + Number(i.subtotal ?? (Number(i.quantity || 0) * Number(i.unit_cost || 0))), 0)
            : expectedTotal;
          const taxTotal = Number(payload.tax_total ?? 0);
          const shippingTotal = Number(payload.shipping_total ?? 0);
          const total = subtotal + taxTotal + shippingTotal;
          const notes = payload.notes ? String(payload.notes) : null;
          const poRows = await pgQuery<{ id: string }>(
            `INSERT INTO public.erp_purchase_orders
               (id, tenant_id, po_number, vendor_id, warehouse_id, status, order_date,
                expected_date, currency, subtotal, tax_total, shipping_total, total,
                notes, created_by, created_at, updated_at)
             VALUES (gen_random_uuid(), $1, $2, $3::uuid, $4::uuid, 'sent', CURRENT_DATE,
                    $5, $6, $7, $8, $9, $10, $11, $12::uuid, now(), now())
             RETURNING id`,
            [tenant, poNumber, vendorId, warehouseId, expectedDate, currency, subtotal, taxTotal, shippingTotal, total, notes, actorId],
          );
          const poId = poRows[0]?.id ?? null;
          if (!poId) {
            return NextResponse.json({ ok: false, error: `Purchase order ${poNumber} could not be created — the PO was not saved` }, { status: 500 });
          }
          await auditAction({ action, domain: "erp", tableName: "erp_purchase_orders", recordId: poId, afterData: { poNumber, vendorId, total }, actorUserId: actorId, ipAddress: ip });
          return NextResponse.json({ ok: true, poId, poNumber, vendorId, total, status: "sent" });
        }
        const customerEmail = String(payload.customer_email || "");
        const customerId = payload.customer_id ? String(payload.customer_id) : null;
        const totalAmount = Number(payload.total_amount ?? 0);
        const subtotal = Number(payload.subtotal ?? totalAmount);
        const fulfillmentMethod = payload.fulfillment_method ? String(payload.fulfillment_method) : "local_pickup";
        const fulfillmentStatus = payload.fulfillment_status ? String(payload.fulfillment_status) : "pending";
        const status = String(payload.status || "draft");
        const paymentStatus = String(payload.payment_status || "unpaid");
        const orderId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
        const inserted = await pgExec(
          `INSERT INTO public.commerce_orders
             (id, tenant_id, customer_email, customer_id, email, subtotal, total_amount,
              status, payment_status, fulfillment_status, fulfillment_method, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $3, $5, $6, $7, $8, $9, $10, now(), now())`,
          [orderId, tenant, customerEmail, customerId, subtotal, totalAmount, status, paymentStatus, fulfillmentStatus, fulfillmentMethod],
        );
        if (!inserted) {
          return NextResponse.json({ ok: false, error: `Order ${orderId} could not be created — the order was not saved` }, { status: 500 });
        }
        await auditAction({ action, domain: "commerce", tableName: "commerce_orders", recordId: orderId, afterData: { orderId, customerEmail, totalAmount, status }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, orderId, customerEmail, totalAmount, status });
      }

      case "advance_fulfillment_stage":
      case "advance": {
        // fulfill_advance → advance (legacy alias advance_fulfillment_stage)
        // CHECK constraint: commerce_orders.fulfillment_status — text, no enum
        // (per probe). Accept any reasonable value.
        const orderId = String(payload.order_id || "");
        const status = String(payload.status || payload.fulfillment_status || "released");
        const updated = await pgExec(
          `UPDATE public.commerce_orders
              SET fulfillment_status = $1, updated_at = now()
            WHERE id = $2 AND tenant_id = $3`,
          [status, orderId, tenant],
        );
        // Also log a fulfillment event. Schema: commerce_fulfillment_events
        // (id, tenant_id, fulfillment_id, order_id uuid, event_type NOT NULL,
        //  old_status, new_status, payload jsonb NOT NULL, created_at).
        // Note: NO occurred_at column; created_at defaults to now().
        // order_id is UUID-typed — coerce non-UUIDs to NULL (the audit log
        // still captures which business key was affected).
        const orderIdUuid = isUuid(orderId) ? orderId : null;
        await pgExec(
          `INSERT INTO public.commerce_fulfillment_events
             (id, tenant_id, order_id, event_type, new_status, payload, created_at)
           VALUES (gen_random_uuid(), $1, $2::uuid, $3, $4, $5::jsonb, now())`,
          [tenant, orderIdUuid, `fulfillment_${status}`, status, JSON.stringify({ orderId, status, at: new Date().toISOString() })],
        );
        await auditAction({ action, domain: "commerce", tableName: "commerce_orders", recordId: isUuid(orderId) ? orderId : null, afterData: { fulfillmentStatus: status, updated }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, orderId, fulfillmentStatus: status, updated });
      }

      case "checkout": {
        // crm_checkout → checkout
        // Mark an order as paid + captured; record a commerce_payment row
        // linked to the order via sale_id (commerce_sales).
        const orderId = String(payload.order_id || "");
        const amount = Number(payload.amount || 0);
        const method = payload.method ? String(payload.method) : "cash";
        // Look up the default cash payment method
        const methodRows = await pgQuery<{ id: string }>(
          `SELECT id FROM public.commerce_payment_methods
            WHERE tenant_id = $1 AND active = true AND method_type = $2
            ORDER BY (code = 'manual_cash') DESC, id LIMIT 1`,
          [tenant, method],
        );
        const methodId = methodRows[0]?.id ?? null;
        if (!methodId) {
          return NextResponse.json({ ok: false, error: `No active ${method} payment method configured` }, { status: 400 });
        }
        const payNum = `PAY-${Date.now().toString(36).toUpperCase()}`;
        const orderUpdated = await pgExec(
          `UPDATE public.commerce_orders
              SET status = 'paid', payment_status = 'paid', updated_at = now()
            WHERE id = $1 AND tenant_id = $2`,
          [orderId, tenant],
        );
        const paymentInserted = await pgExec(
          `INSERT INTO public.commerce_payments
             (id, tenant_id, payment_number, payment_method_id, amount, currency, status, created_at)
           VALUES (gen_random_uuid(), $1, $2, $3::uuid, $4, 'USD', 'succeeded', now())`,
          [tenant, payNum, methodId, amount],
        );
        if (!orderUpdated || !paymentInserted) {
          return NextResponse.json({ ok: false, error: `Checkout for order ${orderId} did not complete — ${!orderUpdated ? "the order was not updated" : `payment ${payNum} was not saved`} (order updated: ${orderUpdated}, payment saved: ${paymentInserted})` }, { status: 500 });
        }
        await auditAction({ action, domain: "commerce", tableName: "commerce_orders", recordId: orderId, afterData: { amount, method, payNum }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, orderId, amount, paymentNumber: payNum, method, status: "paid" });
      }

      // ───────────────────────────────────────────────────────────────────
      // SHIPPING / ALERTS handlers
      // ───────────────────────────────────────────────────────────────────

      case "shipping_label":
      case "label": {
        // fulfill_shipping_label → shipping_label (legacy alias label)
        const orderId = payload.order_id ? String(payload.order_id) : null;
        if (!orderId) return NextResponse.json({ error: "order_id required" }, { status: 400 });
        const result = await purchaseShippingLabel({ orderId, payload, action, actorId, ip, tenant });
        return NextResponse.json(result.body, { status: result.status });
      }

      case "shipping_rates":
      case "rates": {
        // Label Station: return REAL carrier rates for an order's destination.
        // Honest 503 when Shippo is not configured — never mock rates.
        const orderId = payload.order_id ? String(payload.order_id) : null;
        const weightLb = Number(payload.weight_lb) || 2;
        const toZip = payload.to_zip ? String(payload.to_zip) : null;
        let zip = toZip;
        if (!zip && orderId) {
          const rows = await pgQuery<{ shipping_address: string | null }>(
            // commerce_orders.id is TEXT (slug ids exist) — compare as text,
            // the same treatment the label purchase above uses. The old
            // id = $1::uuid comparison errored against the TEXT id, pgQuery
            // swallowed it, and the ZIP stayed null → honest-but-wrong 400
            // "No destination ZIP" on orders that have one.
            `SELECT shipping_address::text FROM public.commerce_orders WHERE id::text = $1 AND tenant_id = $2`,
            [orderId, tenant]
          );
          // Extract the ZIP with the shared parser — stored addresses are
          // usually the plain shop-checkout string ("1486 Charles St ·
          // Memphis, TN 38141"), sometimes JSON. The old inline JSON.parse
          // only understood the JSON shape, so plain-string orders fell
          // through to the honest-but-wrong 400 despite having a ZIP.
          // parseShipTo returns null when no ZIP is recoverable → the 400
          // below stays honest for those.
          const to = parseShipTo(rows[0]?.shipping_address ?? null, "Customer");
          zip = to?.zip || null;
        }
        if (!zip) return NextResponse.json({ ok: false, error: "no_destination_zip", message: "No destination ZIP — cannot rate." }, { status: 400 });
        try {
          const { shippoRates } = await import("@/lib/shippo");
          const rates = await shippoRates({ toZip: zip, weightLb, tenantId: tenant });
          return NextResponse.json({ ok: true, rates });
        } catch (e: any) {
          const msg = String(e?.message || "");
          if (msg === "shippo_not_configured") {
            return NextResponse.json({ ok: false, error: "shippo_not_configured", message: "Shipping is not configured — set a Shippo API key in Admin → Settings → Shipping." }, { status: 503 });
          }
          if (e?.name === "ReturnAddressError") {
            return NextResponse.json({ ok: false, error: "return_address_not_set", message: msg }, { status: 422 });
          }
          return NextResponse.json({ ok: false, error: msg || "rates failed" }, { status: 502 });
        }
      }

      case "resend_alert":
      case "alert": {
        // fulfill_resend_alert → resend_alert (legacy alias alert)
        // crm_funnel_events.event_type has a CHECK constraint allowing only:
        // website_visit | account_created | intake_started | intake_completed |
        // booking_started | booking_completed.
        // "alert_resent" is not allowed — instead, we log a system note
        // against the customer (when customer_id is provided) and write
        // a generic activity_log row.
        const orderId = payload.order_id ? String(payload.order_id) : null;
        const customerId = payload.customer_id ? String(payload.customer_id) : null;
        // activity_log: id text default uuid, entity, entityId, action, summary,
        // actor, createdAt, tenant_id (NOT NULL). No CHECK on action.
        await pgExec(
          `INSERT INTO public.activity_log
             (entity, "entityId", action, summary, actor, "createdAt", tenant_id)
           VALUES ('order', $1, 'alert_resent', $2, 'system', now(), $3)`,
          [orderId, `Resent alert for order ${orderId}`, tenant],
        );
        if (customerId) {
          await pgExec(
            `INSERT INTO public.crm_notes (id, tenant_id, customer_id, note_type, body, is_pinned)
             VALUES (gen_random_uuid(), $1, $2::uuid, 'system', $3, false)`,
            [tenant, customerId, `Alert resent for order ${orderId}`],
          );
        }
        await auditAction({ action, domain: "crm", tableName: "activity_log", recordId: null, afterData: { orderId, customerId }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, orderId, message: "Alert resent (logged to activity_log + crm_notes)" });
      }

      // ───────────────────────────────────────────────────────────────────
      // COUPONS / DISCOUNTS handlers
      // ───────────────────────────────────────────────────────────────────

      case "register_coupons": {
        // accts_register_coupons → register_coupons
        // commerce_coupons: id, tenant_id, promotion_id, code (NOT NULL),
        // customer_id, usage_limit, usage_count (NOT NULL), status (NOT NULL),
        // valid_from, valid_to
        const coupons = (payload.coupons as Array<{
          code: string;
          promotion_id?: string;
          customer_id?: string;
          usage_limit?: number;
          valid_from?: string;
          valid_to?: string;
        }>) || [];
        // Single-coupon convenience path
        if (coupons.length === 0 && payload.code) {
          coupons.push({
            code: String(payload.code),
            promotion_id: payload.promotion_id ? String(payload.promotion_id) : undefined,
            customer_id: payload.customer_id ? String(payload.customer_id) : undefined,
            usage_limit: payload.usage_limit !== undefined ? Number(payload.usage_limit) : undefined,
            valid_from: payload.valid_from ? String(payload.valid_from) : undefined,
            valid_to: payload.valid_to ? String(payload.valid_to) : undefined,
          });
        }
        const results: Array<{ code: string; couponId: string | null }> = [];
        for (const c of coupons) {
          const rows = await pgQuery<{ id: string }>(
            `INSERT INTO public.commerce_coupons
               (id, tenant_id, promotion_id, code, customer_id, usage_limit, usage_count,
                status, valid_from, valid_to)
             VALUES (gen_random_uuid(), $1, $2::uuid, $3, $4::uuid, $5, 0, 'active', $6, $7)
             RETURNING id`,
            [tenant, c.promotion_id || null, c.code, c.customer_id || null, c.usage_limit || null, c.valid_from || null, c.valid_to || null],
          );
          results.push({ code: c.code, couponId: rows[0]?.id ?? null });
        }
        const registeredCoupons = results.filter(r => r.couponId).length;
        if (results.length > 0 && registeredCoupons === 0) {
          return NextResponse.json({ ok: false, error: "None of the coupons could be registered — nothing was saved" }, { status: 500 });
        }
        await auditAction({ action, domain: "commerce", tableName: "commerce_coupons", recordId: null, afterData: { count: registeredCoupons, coupons: results }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, count: registeredCoupons, coupons: results });
      }

      case "register_discounts": {
        // accts_register_discounts → register_discounts
        // We use commerce_promotions (the umbrella table for both discounts
        // and promotions). Required NOT NULL columns: code, name, promotion_type,
        // value, active, rules (jsonb), actions (jsonb).
        const discounts = (payload.discounts as Array<{
          code: string;
          name: string;
          promotion_type?: string;
          value?: number;
          minimum_subtotal?: number;
          maximum_discount?: number;
          start_at?: string;
          end_at?: string;
          usage_limit?: number;
        }>) || [];
        // Single-discount convenience path
        if (discounts.length === 0 && payload.code) {
          discounts.push({
            code: String(payload.code),
            name: String(payload.name || payload.code),
            promotion_type: payload.promotion_type ? String(payload.promotion_type) : "fixed_amount",
            value: payload.value !== undefined ? Number(payload.value) : 0,
            minimum_subtotal: payload.minimum_subtotal !== undefined ? Number(payload.minimum_subtotal) : undefined,
            maximum_discount: payload.maximum_discount !== undefined ? Number(payload.maximum_discount) : undefined,
            start_at: payload.start_at ? String(payload.start_at) : undefined,
            end_at: payload.end_at ? String(payload.end_at) : undefined,
            usage_limit: payload.usage_limit !== undefined ? Number(payload.usage_limit) : undefined,
          });
        }
        const results: Array<{ code: string; promotionId: string | null }> = [];
        for (const d of discounts) {
          const rows = await pgQuery<{ id: string }>(
            `INSERT INTO public.commerce_promotions
               (id, tenant_id, code, name, promotion_type, value, minimum_subtotal,
                maximum_discount, start_at, end_at, usage_limit, usage_count, active, rules, actions)
             VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, true, '{}'::jsonb, '{}'::jsonb)
             RETURNING id`,
            [tenant, d.code, d.name, d.promotion_type || "fixed_amount", d.value || 0, d.minimum_subtotal || 0, d.maximum_discount || 0, d.start_at || null, d.end_at || null, d.usage_limit || null],
          );
          results.push({ code: d.code, promotionId: rows[0]?.id ?? null });
        }
        const registeredDiscounts = results.filter(r => r.promotionId).length;
        if (results.length > 0 && registeredDiscounts === 0) {
          return NextResponse.json({ ok: false, error: "None of the discounts could be registered — nothing was saved" }, { status: 500 });
        }
        await auditAction({ action, domain: "commerce", tableName: "commerce_promotions", recordId: null, afterData: { count: registeredDiscounts, discounts: results }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, count: registeredDiscounts, discounts: results });
      }

      // ───────────────────────────────────────────────────────────────────
      // RETURNS — list, review, track, view. Uses erp_return_authorizations
      // (the RMA table) + erp_return_lines for itemized breakdowns.
      // ───────────────────────────────────────────────────────────────────

      case "list_returns": {
        // List all return authorizations for the tenant, newest first.
        const limit = Math.min(parseInt(String(payload.limit || "100")) || 100, 500);
        const statusFilter = payload.status ? String(payload.status) : null;
        const where = ["r.tenant_id = $1"];
        const params: any[] = [tenant];
        let pi = 2;
        if (statusFilter) { where.push(`r.status::text = $${pi}`); params.push(statusFilter); pi++; }
        const rows = await pgQuery<{
          id: string; rma_number: string; status: string; order_id: string;
          crm_customer_id: string | null; reason_code: string | null;
          requested_at: string; approved_at: string | null; received_at: string | null;
          completed_at: string | null; notes: string | null;
          customer_name: string | null; order_number: string | null;
        }>(
          `SELECT r.id, r.rma_number, r.status::text, r.order_id, r.crm_customer_id,
                  r.reason_code, r.requested_at::text, r.approved_at::text,
                  r.received_at::text, r.completed_at::text, r.notes,
                  (c.first_name || ' ' || c.last_name) AS customer_name,
                  o.order_number AS order_number
             FROM public.erp_return_authorizations r
             LEFT JOIN public.crm_customers c ON c.id = r.crm_customer_id AND c.tenant_id = r.tenant_id
             LEFT JOIN public.commerce_orders o ON o.id = r.order_id AND o.tenant_id = r.tenant_id
            WHERE ${where.join(" AND ")}
            ORDER BY r.requested_at DESC NULLS LAST LIMIT $${pi}`,
          [...params, limit],
        );
        return NextResponse.json({
          ok: true,
          data: rows.map(r => ({
            id: r.id, rmaNumber: r.rma_number, status: r.status,
            orderId: r.order_id, orderNumber: r.order_number,
            customerId: r.crm_customer_id, customerName: r.customer_name,
            reasonCode: r.reason_code, requestedAt: r.requested_at,
            approvedAt: r.approved_at, receivedAt: r.received_at,
            completedAt: r.completed_at, notes: r.notes,
          })),
          total: rows.length,
        });
      }

      case "review_return": {
        // order_review_return → review_return
        // Update a return authorization's status + notes. The admin
        // inspects the return and either approves (status='inspection')
        // or rejects (status='rejected').
        // erp_return_status enum: requested, approved, awaiting_package,
        // in_transit, received, inspection, approved_for_refund,
        // rejected, restocked, refunded, exchanged, completed, cancelled
        const rmaId = String(payload.rma_id || payload.return_id || "");
        const decision = String(payload.decision || "inspection");
        const notes = payload.notes ? String(payload.notes) : null;
        // Validate the decision against the enum
        const VALID_DECISIONS = new Set(["inspection", "approved_for_refund", "rejected", "restocked", "completed", "cancelled"]);
        const newStatus = VALID_DECISIONS.has(decision) ? decision : "inspection";
        const updated = await pgExec(
          `UPDATE public.erp_return_authorizations
              SET status = $1::erp_return_status, notes = COALESCE($2, notes),
                  approved_at = CASE WHEN $1 IN ('approved_for_refund','restocked','completed') THEN now() ELSE approved_at END,
                  updated_at = now()
            WHERE id = $3::uuid AND tenant_id = $4`,
          [newStatus, notes, rmaId, tenant],
        );
        await auditAction({ action, domain: "erp", tableName: "erp_return_authorizations", recordId: rmaId, afterData: { newStatus, notes, updated }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, rmaId, newStatus, updated, message: updated ? `Return ${newStatus}` : "Return not found" });
      }

      case "track_return": {
        // order_track_return → track_return
        // Read-only: return the RMA status + key dates so the admin can
        // see where the return is in the pipeline.
        const rmaId = String(payload.rma_id || payload.return_id || "");
        const rows = await pgQuery<{
          id: string; rma_number: string; status: string; order_id: string;
          requested_at: string; approved_at: string | null; received_at: string | null; completed_at: string | null;
        }>(
          `SELECT id, rma_number, status::text, order_id,
                  requested_at::text, approved_at::text, received_at::text, completed_at::text
             FROM public.erp_return_authorizations
            WHERE id = $1::uuid AND tenant_id = $2`,
          [rmaId, tenant],
        );
        if (rows.length === 0) {
          return NextResponse.json({ ok: false, error: "Return not found" }, { status: 404 });
        }
        const r = rows[0];
        const result = {
          rmaId: r.id, rmaNumber: r.rma_number, status: r.status, orderId: r.order_id,
          requestedAt: r.requested_at, approvedAt: r.approved_at,
          receivedAt: r.received_at, completedAt: r.completed_at,
        };
        await auditAction({ action, domain: "erp", tableName: "erp_return_authorizations", recordId: rmaId, afterData: { status: r.status }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, returnTracking: result });
      }

      case "view_return": {
        // order_view_return → view_return
        // Read-only: return the full RMA details + itemized return lines
        // (sku, qty requested/received/approved).
        const rmaId = String(payload.rma_id || payload.return_id || "");
        const rmaRows = await pgQuery<{
          id: string; rma_number: string; status: string; order_id: string;
          crm_customer_id: string | null; reason_code: string | null;
          requested_at: string; approved_at: string | null; received_at: string | null;
          completed_at: string | null; notes: string | null;
        }>(
          `SELECT id, rma_number, status::text, order_id, crm_customer_id,
                  reason_code, requested_at::text, approved_at::text, received_at::text,
                  completed_at::text, notes
             FROM public.erp_return_authorizations
            WHERE id = $1::uuid AND tenant_id = $2`,
          [rmaId, tenant],
        );
        if (rmaRows.length === 0) {
          return NextResponse.json({ ok: false, error: "Return not found" }, { status: 404 });
        }
        const r = rmaRows[0];
        // Get the return line items
        const lineRows = await pgQuery<{
          id: string; sku_id: string; quantity_requested: string;
          quantity_received: string; quantity_approved: string;
        }>(
          `SELECT id, sku_id, quantity_requested::text, quantity_received::text, quantity_approved::text
             FROM public.erp_return_lines
            WHERE rma_id = $1::uuid AND tenant_id = $2`,
          [rmaId, tenant],
        );
        const lines = lineRows.map(l => ({
          lineId: l.id, skuId: l.sku_id,
          quantityRequested: Number(l.quantity_requested),
          quantityReceived: Number(l.quantity_received),
          quantityApproved: Number(l.quantity_approved),
        }));
        const result = {
          rmaId: r.id, rmaNumber: r.rma_number, status: r.status, orderId: r.order_id,
          customerId: r.crm_customer_id, reasonCode: r.reason_code,
          requestedAt: r.requested_at, approvedAt: r.approved_at,
          receivedAt: r.received_at, completedAt: r.completed_at, notes: r.notes,
          lines,
        };
        await auditAction({ action, domain: "erp", tableName: "erp_return_authorizations", recordId: rmaId, afterData: { status: r.status, lineCount: lines.length }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, returnDetails: result });
      }

      // ───────────────────────────────────────────────────────────────────
      // INVENTORY EXPORTS — CSV stock levels + ledger movement log
      // ───────────────────────────────────────────────────────────────────

      case "export_csv":
      case "inv_export_csv": {
        // inv_export_csv → export_csv
        // Return current stock levels from erp_inventory_balances as a
        // structured array (the frontend can render as a CSV download).
        const rows = await pgQuery<{
          id: string; sku_id: string; warehouse_id: string | null;
          on_hand: string; reserved: string; allocated: string;
          picked: string; packed: string; in_transit: string;
          unit_cost: string; inventory_status: string;
        }>(
          `SELECT id, sku_id, warehouse_id,
                  on_hand::text, reserved::text, allocated::text,
                  picked::text, packed::text, in_transit::text,
                  unit_cost::text, inventory_status::text
             FROM public.erp_inventory_balances
            WHERE tenant_id = $1
            ORDER BY sku_id`,
          [tenant],
        );
        const inventory = rows.map(r => ({
          id: r.id, skuId: r.sku_id, warehouseId: r.warehouse_id,
          onHand: Number(r.on_hand), reserved: Number(r.reserved),
          allocated: Number(r.allocated), picked: Number(r.picked),
          packed: Number(r.packed), inTransit: Number(r.in_transit),
          available: Number(r.on_hand) - Number(r.reserved) - Number(r.allocated),
          unitCost: Number(r.unit_cost),
          inventoryValue: Number(r.on_hand) * Number(r.unit_cost),
          inventoryStatus: r.inventory_status,
        }));
        const result = {
          totalSkus: inventory.length,
          totalOnHand: inventory.reduce((s, r) => s + r.onHand, 0),
          totalValue: inventory.reduce((s, r) => s + r.inventoryValue, 0),
          inventory,
        };
        await auditAction({ action, domain: "erp", tableName: "erp_inventory_balances", recordId: null, afterData: { totalSkus: inventory.length, totalValue: result.totalValue }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, csvData: result });
      }

      case "inv_export_ledger":
      case "export_ledger": {
        // inv_export_ledger → export_ledger
        // Return the full inventory movement history from erp_inventory_movements.
        // This is the stock ledger — every receipt, sale, transfer, adjustment.
        const rows = await pgQuery<{
          id: string; movement_type: string; sku_id: string; warehouse_id: string | null;
          quantity: string; unit_cost: string; total_cost: string | null;
          source_type: string | null; source_id: string | null;
          reference: string | null; reason: string | null;
          occurred_at: string;
        }>(
          `SELECT id, movement_type::text, sku_id, warehouse_id,
                  quantity::text, unit_cost::text, total_cost::text,
                  source_type, source_id, reference, reason, occurred_at::text
             FROM public.erp_inventory_movements
            WHERE tenant_id = $1
            ORDER BY occurred_at DESC LIMIT 500`,
          [tenant],
        );
        const movements = rows.map(r => ({
          id: r.id, movementType: r.movement_type, skuId: r.sku_id,
          warehouseId: r.warehouse_id, quantity: Number(r.quantity),
          unitCost: Number(r.unit_cost), totalCost: Number(r.total_cost || 0),
          sourceType: r.source_type, sourceId: r.source_id,
          reference: r.reference, reason: r.reason, occurredAt: r.occurred_at,
        }));
        const result = {
          totalMovements: movements.length,
          totalQuantity: movements.reduce((s, m) => s + Math.abs(m.quantity), 0),
          totalCost: movements.reduce((s, m) => s + Math.abs(m.totalCost), 0),
          movements,
        };
        await auditAction({ action, domain: "erp", tableName: "erp_inventory_movements", recordId: null, afterData: { totalMovements: movements.length, totalQuantity: result.totalQuantity }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, ledgerData: result });
      }

      // ───────────────────────────────────────────────────────────────────
      // FULFILLMENT PRINT ACTIONS — packing slip, batch slips, postage
      // labels. These return structured data the frontend renders as a
      // printable view or PDF. Uses erp_orders + erp_order_lines for
      // line-item detail and commerce_orders for shipping info.
      // ───────────────────────────────────────────────────────────────────

      case "packing_slip": {
        // order_packing_slip → packing_slip
        // Generate a single packing slip: order header + line items.
        const orderId = String(payload.order_id || "");
        // Try erp_orders first (UUID-based, has line items)
        const erpRows = await pgQuery<{
          id: string; order_number: string; status: string;
          order_date: string; customer_email: string | null; customer_phone: string | null;
          fulfillment_method: string; total: string;
        }>(
          `SELECT id, order_number, status::text, order_date::text,
                  customer_email, customer_phone, fulfillment_method::text, total::text
             FROM public.erp_orders
            WHERE id = $1::uuid AND tenant_id = $2`,
          [orderId, tenant],
        );
        if (erpRows.length > 0) {
          const o = erpRows[0];
          const lineRows = await pgQuery<{
            id: string; sku_id: string; description: string | null;
            quantity: string; unit_price: string;
          }>(
            `SELECT id, sku_id, description, quantity::text, unit_price::text
               FROM public.erp_order_lines
              WHERE order_id = $1::uuid AND tenant_id = $2
              ORDER BY id`,
            [orderId, tenant],
          );
          const lines = lineRows.map(l => ({
            lineId: l.id, skuId: l.sku_id, description: l.description,
            quantity: Number(l.quantity), unitPrice: Number(l.unit_price),
            lineTotal: Number(l.quantity) * Number(l.unit_price),
          }));
          await auditAction({ action, domain: "erp", tableName: "erp_orders", recordId: orderId, afterData: { orderNumber: o.order_number, lineCount: lines.length }, actorUserId: actorId, ipAddress: ip });
          return NextResponse.json({ ok: true, packingSlip: {
            orderId: o.id, orderNumber: o.order_number, status: o.status,
            orderDate: o.order_date, customerEmail: o.customer_email,
            customerPhone: o.customer_phone, fulfillmentMethod: o.fulfillment_method,
            total: Number(o.total), lines, lineCount: lines.length,
          }});
        }
        // Fallback to commerce_orders (text-based ID)
        const coRows = await pgQuery<{ id: string; customer_email: string | null; total_amount: string; status: string; fulfillment_status: string }>(
          `SELECT id, customer_email, total_amount::text, status, fulfillment_status
             FROM public.commerce_orders WHERE id = $1 AND tenant_id = $2`,
          [orderId, tenant],
        );
        if (coRows.length === 0) {
          return NextResponse.json({ ok: false, error: "Order not found" }, { status: 404 });
        }
        const co = coRows[0];
        await auditAction({ action, domain: "commerce", tableName: "commerce_orders", recordId: orderId, afterData: { lineCount: 0 }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, packingSlip: {
          orderId: co.id, orderNumber: co.id, status: co.status,
          fulfillmentStatus: co.fulfillment_status, customerEmail: co.customer_email,
          total: Number(co.total_amount), lines: [], lineCount: 0,
        }});
      }

      case "batch_slips": {
        // fulfill_batch_slips → batch_slips
        // Generate packing slips for multiple orders at once. If no
        // order_ids provided, selects all orders in 'released' or
        // 'picking' or 'packing' fulfillment status.
        const orderIds = (payload.order_ids as string[]) || null;
        let orders: Array<{ id: string; order_number: string; status: string; customer_email: string | null; total: string }> = [];
        if (orderIds && orderIds.length > 0) {
          const rows = await pgQuery<{ id: string; order_number: string; status: string; customer_email: string | null; total: string }>(
            `SELECT id, order_number, status::text, customer_email, total::text
               FROM public.erp_orders
              WHERE tenant_id = $1 AND id = ANY($2::uuid[])
              ORDER BY order_date DESC`,
            [tenant, orderIds],
          );
          orders = rows as any[];
        } else {
          // Auto-select orders needing fulfillment
          const rows = await pgQuery<{ id: string; order_number: string; status: string; customer_email: string | null; total: string }>(
            `SELECT id, order_number, status::text, customer_email, total::text
               FROM public.erp_orders
              WHERE tenant_id = $1 AND status IN ('released','picking','packing','partially_shipped')
              ORDER BY order_date DESC LIMIT 50`,
            [tenant],
          );
          orders = rows as any[];
        }
        // For each order, get its lines
        const slips: any[] = [];
        for (const o of orders) {
          const lineRows = await pgQuery<{ id: string; sku_id: string; description: string | null; quantity: string; unit_price: string }>(
            `SELECT id, sku_id, description, quantity::text, unit_price::text
               FROM public.erp_order_lines
              WHERE order_id = $1::uuid AND tenant_id = $2 ORDER BY id`,
            [o.id, tenant],
          );
          slips.push({
            orderId: o.id, orderNumber: o.order_number, status: o.status,
            customerEmail: o.customer_email, total: Number(o.total),
            lines: lineRows.map(l => ({
              lineId: l.id, skuId: l.sku_id, description: l.description,
              quantity: Number(l.quantity), unitPrice: Number(l.unit_price),
            })),
            lineCount: lineRows.length,
          });
        }
        const result = { slipCount: slips.length, totalLines: slips.reduce((s, sl) => s + sl.lineCount, 0), slips };
        await auditAction({ action, domain: "erp", tableName: "erp_orders", recordId: null, afterData: { slipCount: slips.length, totalLines: result.totalLines }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, batchSlips: result });
      }

      case "postage":
      case "print_postage":
      case "print_postage_labels": {
        // fulfill_postage → postage
        // If the order already has a label, return it for printing.
        // Otherwise PURCHASE a real label via the shared flow (Shippo/USPS) —
        // never a fake.
        const orderId = String(payload.order_id || "");
        if (!orderId) return NextResponse.json({ error: "order_id required" }, { status: 400 });
        const coRows = await pgQuery<{
          id: string; tracking_number: string | null; carrier: string | null;
          shipping_address: string | null; fulfillment_method: string | null;
          customer_email: string | null; total_amount: string;
          fulfillment_status: string;
        }>(
          `SELECT id, tracking_number, carrier, shipping_address,
                  fulfillment_method, customer_email, total_amount::text,
                  fulfillment_status
             FROM public.commerce_orders
            WHERE id = $1 AND tenant_id = $2`,
          [orderId, tenant],
        );
        if (coRows.length === 0) {
          return NextResponse.json({ ok: false, error: "Order not found" }, { status: 404 });
        }
        const o = coRows[0];
        if (o.tracking_number && payload.replace !== true) {
          // Already has a real label — return it for printing. With
          // replace: true the caller deliberately re-buys instead, falling
          // through to the shared purchase flow below — which re-checks
          // this same guard and logs the replacement. The printable
          // artifact is the carrier-issued label file stored at purchase
          // time (label_uri); include it so callers print the PROVIDER's
          // label, never a re-drawn one. Null when no file was stored.
          let shippingAddress: Record<string, unknown> | null = null;
          try {
            if (o.shipping_address) shippingAddress = JSON.parse(o.shipping_address);
          } catch { shippingAddress = { raw: o.shipping_address }; }
          const labelRows = await pgQuery<{ label_uri: string | null }>(
            `SELECT label_uri
               FROM public.commerce_shipping_labels
              WHERE tenant_id = $1 AND tracking_number = $2
              ORDER BY created_at DESC
              LIMIT 1`,
            [tenant, o.tracking_number],
          );
          await auditAction({ action, domain: "commerce", tableName: "commerce_orders", recordId: orderId, afterData: { carrier: o.carrier, trackingNumber: o.tracking_number }, actorUserId: actorId, ipAddress: ip });
          return NextResponse.json({
            ok: true,
            postageLabel: {
              orderId: o.id, carrier: o.carrier, trackingNumber: o.tracking_number,
              labelUrl: labelRows[0]?.label_uri || null,
              fulfillmentMethod: o.fulfillment_method, fulfillmentStatus: o.fulfillment_status,
              customerEmail: o.customer_email, total: Number(o.total_amount),
              shippingAddress,
            },
          });
        }
        // No label yet — buy a real one through the shared purchase flow.
        const result = await purchaseShippingLabel({ orderId, payload, action, actorId, ip, tenant });
        if (!result.ok) return NextResponse.json(result.body, { status: result.status });
        const label = (result.body as any).label;
        return NextResponse.json({
          ok: true,
          postageLabel: {
            orderId, carrier: label.provider, trackingNumber: label.trackingNumber,
            labelUrl: label.labelUrl, service: label.service,
            testMode: label.testMode, simulated: label.simulated,
          },
        });
      }

      case "edit_vendor": {
        // po_edit_vendor → edit_vendor
        // Update a vendor's contact info, payment terms, or active status.
        const vendorId = String(payload.vendor_id || "");
        const name = payload.name ? String(payload.name) : null;
        const email = payload.email !== undefined ? String(payload.email) : null;
        const phone = payload.phone !== undefined ? String(payload.phone) : null;
        const taxIdentifier = payload.tax_identifier !== undefined ? String(payload.tax_identifier) : null;
        const paymentTerms = payload.payment_terms !== undefined ? String(payload.payment_terms) : null;
        const currency = payload.currency !== undefined ? String(payload.currency) : null;
        const isActive = payload.is_active !== undefined ? Boolean(payload.is_active) : null;
        const updated = await pgExec(
          `UPDATE public.erp_vendors
              SET name = COALESCE($1, name),
                  email = COALESCE($2, email),
                  phone = COALESCE($3, phone),
                  tax_identifier = COALESCE($4, tax_identifier),
                  payment_terms = COALESCE($5, payment_terms),
                  currency = COALESCE($6, currency),
                  is_active = COALESCE($7, is_active),
                  updated_at = now()
            WHERE id = $8::uuid AND tenant_id = $9`,
          [name, email, phone, taxIdentifier, paymentTerms, currency, isActive, vendorId, tenant],
        );
        await auditAction({ action, domain: "erp", tableName: "erp_vendors", recordId: vendorId, afterData: { name, email, phone, updated }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, vendorId, updated, message: updated ? "Vendor updated" : "Vendor not found" });
      }

      default:
        return NextResponse.json({ error: `Unknown action: ${action} (short: ${shortAction})` }, { status: 400 });
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[commerce/actions] ${action} failed:`, msg);
    return NextResponse.json({ error: msg, action }, { status: 500 });
  }
}
