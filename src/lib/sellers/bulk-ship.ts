// ---------------------------------------------------------------------------
// bulk-ship.ts — the per-order ship path behind seller bulk shipping.
//
// Bulk ship is NOT a status flip: each selected order runs the SAME
// label path the single-order flow uses (POST /api/admin/orders/[id]/
// label): double-buy guard → ship-to parse → carrier purchase through
// the configured provider (Shippo, or USPS via usps-client) → persist
// ONLY a real label (tracking + carrier on the order, the
// commerce_shipping_labels record, the seller_shipping_labels record
// the seller's label history/performance read, the label_purchased
// fulfillment event) and mark the order shipped. A failed purchase
// saves no label and is reported for that order with the same error
// the single flow returns — where no carrier credential exists, the
// order reports "not configured", exactly as the single flow does —
// and the failure is recorded as a seller shipping exception. Labels
// are the carrier's; nothing here invents one.
//
// Seller scoping: the order must carry metadata->>'seller_id' = the
// signed-in seller (the scoping /api/seller/orders reads with). An
// order that isn't the seller's reads as not found — no existence leak.
// ---------------------------------------------------------------------------

import { getShippingSettings } from "@/lib/shipping/settings";
import {
  existingOrderLabel,
  loadOrder,
  logOrderEvent,
  parseShipTo,
} from "@/lib/orders/lifecycle";
import {
  rollupSplitParentFulfillmentSafe,
  sellerQueryFnForPgClient,
} from "@/lib/sellers/order-split";

type PgClient = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  query: (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }>;
};

export type BulkShipResult =
  | {
      id: string;
      ok: true;
      carrier: string;
      trackingNumber: string;
      service: string;
      rateCents: number;
      labelUrl: string;
    }
  | { id: string; ok: false; error: string; message: string };

export async function shipSellerOrder(
  client: PgClient,
  args: {
    tenant: string;
    sellerId: string;
    orderId: string;
    provider?: string;
    weightLb?: number;
  },
): Promise<BulkShipResult> {
  const { tenant, sellerId, orderId } = args;
  const fail = (error: string, message: string): BulkShipResult => ({
    id: orderId,
    ok: false,
    error,
    message,
  });

  // Shipping exceptions (tree §7.5): a genuine failure in THIS flow —
  // a label that could not be bought for a real, shippable order — is
  // recorded in seller_shipping_exceptions, the store the exceptions
  // and performance surfaces read. Scoping/precondition rejections
  // (not the seller's order, cancelled, already shipped/labeled) are
  // not shipment exceptions and are never recorded. Failure-isolated:
  // recording an exception must never mask the failure itself.
  const recordException = async (exceptionType: string, notes: string) => {
    await client
      .query(
        `INSERT INTO public.seller_shipping_exceptions
           (tenant_id, seller_id, order_id, exception_type, status, notes)
         VALUES ($1, $2::uuid, $3::uuid, $4, 'open', $5)`,
        [tenant, sellerId, orderId, exceptionType, notes],
      )
      .catch((err: Error) =>
        console.error(
          "[seller/bulk-ship] exception row insert failed (non-fatal):",
          err?.message || err,
        ),
      );
  };

  const order = await loadOrder(client, tenant, orderId);
  if (!order) return fail("not_found", "Order not found");
  const metaSeller =
    order.metadata && typeof order.metadata === "object"
      ? (order.metadata as Record<string, unknown>).seller_id
      : null;
  if (String(metaSeller ?? "") !== String(sellerId)) {
    return fail("not_found", "Order not found");
  }
  if (String(order.status || "").toLowerCase() === "cancelled") {
    return fail("cancelled", "This order is cancelled — it cannot be shipped.");
  }
  const fulfillment = String(order.fulfillment_status || "").toLowerCase();
  if (fulfillment === "shipped" || fulfillment === "delivered") {
    return fail("already_shipped", `This order is already ${fulfillment}.`);
  }

  // Double-buy guard — the same check the single-order label endpoint
  // enforces BEFORE any purchase attempt. Bulk never re-buys: a
  // deliberate replacement is a single-order act (replace: true there).
  const existingLabel = existingOrderLabel(order);
  if (existingLabel) {
    return fail(
      "already_labeled",
      `Already has a ${existingLabel.carrier || "carrier"} label (tracking ${existingLabel.trackingNumber}).`,
    );
  }

  const fallbackName = order.customer_name || order.customer_email_resolved || "Customer";
  const to = parseShipTo(order.shipping_address, fallbackName);
  if (!to || !to.zip) {
    await recordException(
      "address_issue",
      "Label purchase could not proceed: the order has no usable shipping address (a ZIP is required).",
    );
    return fail(
      "no_shipping_address",
      "This order has no usable shipping address (a ZIP is required) — cannot purchase a label.",
    );
  }

  const weightLb = Math.max(0.1, Number(args.weightLb) || 2);
  const settings = await getShippingSettings();
  const requested = String(args.provider || "").toLowerCase();
  const provider: "shippo" | "usps" =
    requested === "usps" || requested === "shippo" ? requested : settings.defaultProvider;

  let label: {
    labelUrl: string;
    trackingNumber: string;
    trackingUrl?: string;
    provider: string;
    service: string;
    rateCents: number;
    testMode?: boolean;
  };

  try {
    if (provider === "usps") {
      const { createShippingLabel } = await import("@/lib/shipping/usps-client");
      const usps = await createShippingLabel({
        toName: to.name,
        toAddress1: to.street1,
        toCity: to.city,
        toState: to.state,
        toZIP: to.zip,
        weight: Math.round(weightLb * 16), // ounces
        orderId, // ship-from resolves to the order's seller / house tenant
      });
      if (!usps) {
        await recordException(
          "carrier_not_configured",
          "Label purchase failed: USPS is not configured on the platform.",
        );
        return fail(
          "usps_not_configured",
          "USPS is not configured — add USPS API credentials in Admin → Settings → Shipping.",
        );
      }
      if ((usps as { simulated?: boolean }).simulated) {
        // A simulated label carries an invented tracking number — it is a
        // failed purchase, never something to save on a real order.
        await recordException(
          "label_unavailable",
          "Label purchase failed: USPS could not issue a real label for this order.",
        );
        return fail(
          "label_unavailable",
          "USPS could not issue a real label for this order. Nothing was saved.",
        );
      }
      label = {
        labelUrl: usps.labelUrl,
        trackingNumber: usps.trackingNumber,
        provider: "USPS",
        service: usps.mailClass,
        rateCents: Math.round(Number(usps.postage || 0) * 100),
      };
    } else {
      const { shippoBuyLabel } = await import("@/lib/shippo");
      const s = await shippoBuyLabel({
        to: { ...to, email: order.customer_email_resolved || undefined },
        weightLb,
        orderId, // ship-from resolves per order
      });
      label = {
        labelUrl: s.labelUrl,
        trackingNumber: s.trackingNumber,
        trackingUrl: s.trackingUrl,
        provider: s.provider,
        service: s.service,
        rateCents: s.rateCents,
        testMode: s.testMode,
      };
    }
  } catch (e) {
    const err = e as Error & { name?: string };
    const msg = String(err?.message || "");
    if (msg === "shippo_not_configured") {
      await recordException(
        "carrier_not_configured",
        "Label purchase failed: Shippo is not configured on the platform.",
      );
      return fail(
        "shippo_not_configured",
        "Shipping is not configured — set a Shippo API key in Admin → Settings → Shipping.",
      );
    }
    if (err?.name === "ReturnAddressError" || msg.startsWith("Return address")) {
      await recordException("label_purchase_failed", msg);
      return fail("return_address_not_set", msg);
    }
    await recordException(
      "label_purchase_failed",
      `Label purchase failed via ${provider}: ${msg || "unknown carrier error"}`,
    );
    return fail("label_purchase_failed", msg || "Label purchase failed");
  }

  // Persist ONLY the real label — the single flow's shape (tracking +
  // carrier + metadata stamps on the order, the label record, the
  // fulfillment event), plus the shipped transition bulk ship performs.
  const oldStatus = String(order.fulfillment_status || "pending");
  await client.query(
    `UPDATE public.commerce_orders
        SET tracking_number = $2, carrier = $3, fulfillment_status = 'shipped',
            metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
              'label_purchased_at', now()::text,
              'shipped_at', now()::text,
              'shipped_by', 'seller',
              'label_provider', $4::text,
              'label_test_mode', $5::boolean),
            updated_at = now()
      WHERE id::text = $1 AND tenant_id = $6 AND metadata->>'seller_id' = $7`,
    [orderId, label.trackingNumber, label.provider, label.provider, !!label.testMode, tenant, sellerId],
  );
  await client
    .query(
      `INSERT INTO public.commerce_shipping_labels
         (tenant_id, carrier, tracking_number, label_type, label_uri, postage_amount, created_at)
       VALUES ($1, $2, $3, 'shipping', $4, $5, now())`,
      [tenant, label.provider, label.trackingNumber, label.labelUrl || null, label.rateCents / 100],
    )
    .catch((err: Error) =>
      console.error("[seller/bulk-ship] label row insert failed (non-fatal):", err?.message || err),
    );
  // Seller shipping history (tree §7.3/§7.4): the same purchase also
  // lands in seller_shipping_labels — the store shipping/labels and
  // shipping/performance read — with the same carrier, tracking, and
  // cost. cost is stored in cents, the unit the performance surface
  // renders (fmtCents). Failure-isolated like the commerce row above:
  // the label is bought and the order is shipped either way.
  await client
    .query(
      `INSERT INTO public.seller_shipping_labels
         (tenant_id, seller_id, order_id, tracking_number, carrier, provider, label_url, cost)
       VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6, $7, $8)`,
      [
        tenant,
        sellerId,
        orderId,
        label.trackingNumber,
        label.provider,
        provider,
        label.labelUrl || null,
        label.rateCents,
      ],
    )
    .catch((err: Error) =>
      console.error(
        "[seller/bulk-ship] seller label row insert failed (non-fatal):",
        err?.message || err,
      ),
    );
  await logOrderEvent(client, tenant, orderId, "label_purchased", oldStatus, "shipped", {
    carrier: label.provider,
    trackingNumber: label.trackingNumber,
    service: label.service,
    rateCents: label.rateCents,
    testMode: !!label.testMode,
    via: "seller_bulk_ship",
  });

  // Checkout-split child? Refresh the customer's parent roll-up.
  await rollupSplitParentFulfillmentSafe(sellerQueryFnForPgClient(client), orderId);

  return {
    id: orderId,
    ok: true,
    carrier: label.provider,
    trackingNumber: label.trackingNumber,
    service: label.service,
    rateCents: label.rateCents,
    labelUrl: label.labelUrl,
  };
}
