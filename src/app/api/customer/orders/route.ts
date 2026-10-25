import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME, verifySessionToken, sessionFromPayload } from "@/lib/pawz-auth";
import { repo, ilikeLiteral } from "@/lib/repo";
import { resolveTenantId } from "@/lib/admin-api";
import { buildSplitShipmentParts } from "@/lib/orders/split-shipments";
import { deriveOrderFulfillment } from "@/lib/fulfillment/tracking-core";
import pg from "pg";
import { pgQuery, toTransactionPooler } from "@/lib/pg";

// GET /api/customer/orders
//
// The customer portal Orders page data: every shop order belonging to the
// signed-in customer — matched by the order's own email (the Orders-CRM
// identity for product-only buyers) OR by customer_id when a salon record
// is linked. Items included per order.
//
// Schema notes (live commerce_orders / commerce_order_items — snake_case):
//   commerce_orders:        id, email, customer_email, customer_id, status,
//                           payment_status, fulfillment_status,
//                           fulfillment_method, subtotal, total_amount,
//                           shipping_address, notes, tracking_number,
//                           carrier, tracking_status, created_at
//   commerce_order_items:   id, order_id, product_id, name, quantity,
//                           unit_price, created_at
//
// The previous version of this file read camelCase fields (it.orderId,
// o.customerId, o.createdAt) that don't exist on the snake_case commerce_*
// tables, so item matching silently returned [] for every order and the
// sort was effectively random. This version uses the real snake_case
// column names and maps the response back to the camelCase shape the
// customer portal Orders page already renders.
async function sessionUser() {
  const cookieStore = await cookies();
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (payload) return sessionFromPayload(payload);
  return null;
}

export async function GET(req: NextRequest) {
  try {
    const user = await sessionUser();
    if (!user || !user.email) {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    }
    const email = user.email.toLowerCase();
    const tenant = resolveTenantId(req);

    // The salon records that belong to this login (exact email match or the
    // userId FK) — their ids link orders that carry customer_id.
    let appCustomerIds: string[] = [];
    const cs = toTransactionPooler(process.env.SUPABASE_SESSION_POOLER || process.env.SUPABASE_DIRECT_CONNECTION || "");
    if (cs) {
      const client = new pg.Client({ connectionString: cs, ssl: { rejectUnauthorized: false } });
      await client.connect();
      try {
        const res = await client.query(
          `SELECT id FROM public.customers WHERE lower(email) = lower($1) OR "userId" = $2::text;`,
          [email, user.authUserId],
        );
        appCustomerIds = res.rows.map((r: any) => r.id);
      } finally {
        await client.end().catch(() => {});
      }
    }

    // Scoped at the QUERY (2026-10-14 security fix): tenant + this
    // customer's identity are WHERE predicates in the database query —
    // the full orders/items tables never leave the data layer. (The
    // previous version listed BOTH tables whole and filtered in memory;
    // commerce_orders has RLS disabled, so that JS filter was the only
    // isolation.) The in-memory filter below stays as a second belt on
    // the already-scoped rows.
    const emailIlike = ilikeLiteral(email);
    const idPart = appCustomerIds.length
      ? `,customer_id.in.(${appCustomerIds.map((id) => encodeURIComponent(String(id))).join(",")})`
      : "";
    const orders = (await repo
      .listWhere(
        "commerce_orders",
        `tenant_id=eq.${tenant}&or=(email.ilike.${emailIlike},customer_email.ilike.${emailIlike}${idPart})`,
      )
      ) as any[];
    const items = orders.length
      ? await repo
          .listWhere(
            "commerce_order_items",
            `tenant_id=eq.${tenant}&order_id=in.(${orders.map((o: any) => encodeURIComponent(String(o.id))).join(",")})`,
          )
          
      : [];

    // Per-seller shipment progress for checkout-split orders: the
    // children ride along in `orders` (they carry the same customer
    // identity), so group them by their parent here. Seller display
    // names come from the sellers table; a missing name degrades to a
    // plain fallback in the shaping module, never a raw id.
    const metaOf = (o: any) =>
      typeof o?.metadata === "string"
        ? (() => { try { return JSON.parse(o.metadata); } catch { return null; } })()
        : o?.metadata ?? null;
    const childrenByParent = new Map<string, any[]>();
    const splitSellerIds = new Set<string>();
    for (const o of orders as any[]) {
      const m = metaOf(o);
      if (m && m.split_from && m.split_by === "checkout") {
        const key = String(m.split_from);
        childrenByParent.set(key, [...(childrenByParent.get(key) || []), o]);
        if (m.seller_id) splitSellerIds.add(String(m.seller_id));
      }
    }
    const sellerNames = new Map<string, string>();
    if (splitSellerIds.size) {
      const sellerRows = await pgQuery<{
        id: string;
        display_name: string | null;
        legal_name: string | null;
        slug: string | null;
      }>(
        `SELECT id::text AS id, display_name, legal_name, slug
           FROM public.sellers
          WHERE tenant_id = $1 AND id::text = ANY($2::text[])`,
        [tenant, [...splitSellerIds]],
      );
      for (const s of sellerRows) {
        const name = s.display_name || s.legal_name || s.slug;
        if (name) sellerNames.set(String(s.id), String(name));
      }
    }

    const visible = (orders as any[])
      .filter((o: any) => {
        // Checkout-split children (a multi-seller checkout's per-seller
        // fulfillment records) are NOT separate customer orders: the
        // parent keeps every line, the full total, and the payment, so
        // the customer sees the one order they checked out with. The
        // children surface in each seller's own portal instead.
        // (Seller-initiated splits carry split_by 'seller' and stay
        // visible here as the separate shipments they are.)
        const meta =
          typeof o.metadata === "string"
            ? (() => { try { return JSON.parse(o.metadata); } catch { return null; } })()
            : o.metadata;
        if (meta && meta.split_from && meta.split_by === "checkout") return false;
        // Match by either the new `email` column OR the legacy `customer_email`
        // column (both exist on the live commerce_orders table).
        const oEmail = String(o.email || o.customer_email || "").toLowerCase();
        const cid = String(o.customer_id || "");
        return (oEmail && oEmail === email) || (cid && appCustomerIds.includes(cid));
      })
      .sort((a: any, b: any) => {
        // Both tables use snake_case created_at (NOT createdAt).
        const at = a.created_at ? new Date(a.created_at).getTime() : 0;
        const bt = b.created_at ? new Date(b.created_at).getTime() : 0;
        return bt - at;
      });

    // Contract step 8: the persisted fulfillment plan of each order —
    // ALL its packages (one per seller + origin group), each with its
    // own lines, state, and (once steps 9–10 write them) tracking.
    // This is the read model the Order History page renders multiple
    // tracking numbers from; the scalar tracking fields above stay
    // as the legacy single-package mirror. Failure-isolated: the
    // orders list must never break on the plan store. Null
    // pre-cutover (migration 20261195 unapplied) → field omitted.
    let packagesByOrder: Map<string, unknown[]> | null = null;
    try {
      if (visible.length) {
        const { readPackagesForOrders } = await import("@/lib/fulfillment/plan");
        const q = async (sql: string, params: unknown[]) =>
          (await pgQuery(sql, params as any[])) as Record<string, unknown>[];
        packagesByOrder = await readPackagesForOrders(
          q as any,
          tenant,
          visible.map((o: any) => String(o.id)),
        );
      }
    } catch (e) {
      console.error("[GET /api/customer/orders] fulfillment packages read failed:", e);
      packagesByOrder = null;
    }

    const mine = visible.map((o: any) => ({
        id: o.id,
        status: o.status || "PENDING",
        paymentStatus: o.payment_status || "UNPAID",
        subtotal: o.subtotal || o.total_amount || "$0.00",
        totalAmount: o.total_amount || null,
        fulfillmentStatus: o.fulfillment_status || null,
        fulfillmentMethod: o.fulfillment_method || null,
        deliveryMethod: o.fulfillment_method || (o.shipping_address ? "ship" : "ship"),
        shippingAddress: o.shipping_address || "",
        trackingNumber: o.tracking_number || "",
        carrier: o.carrier || "",
        trackingStatus: o.tracking_status || "",
        notes: o.notes || "",
        placedAt: o.created_at || null,
        createdAt: o.created_at || null,
        // Split parents carry their per-seller shipment parts; every
        // other order simply has no parts list.
        ...(childrenByParent.has(String(o.id))
          ? {
              shipments: buildSplitShipmentParts({
                parent: o,
                children: childrenByParent.get(String(o.id)) || [],
                sellerNames,
              }),
            }
          : {}),
        // The persisted fulfillment packages (step 8 read model) —
        // every package of the order, not only split parts.
        ...(packagesByOrder
          ? { packages: packagesByOrder.get(String(o.id)) || [] }
          : {}),
        // Step 10: the order-level fulfillment state DERIVED from
        // its packages by the one derivation both surfaces use —
        // partial states are first-class (one package delivered is
        // not the order delivered). Omitted when there are no
        // packages to derive from.
        ...(packagesByOrder && (packagesByOrder.get(String(o.id)) || []).length > 0
          ? {
              fulfillment: deriveOrderFulfillment(
                (packagesByOrder.get(String(o.id)) || []) as { state: string }[],
              ),
            }
          : {}),
        items: [
          ...(items as any[])
            // FIX: column is `order_id` (snake_case) on commerce_order_items,
            // not `orderId`. The old code read it.orderId and matched nothing.
            .filter((it: any) => String(it.order_id) === String(o.id))
            .map((it: any) => ({
              id: it.id,
              orderId: it.order_id,
              productId: it.product_id,
              name: it.name,
              quantity: Number(it.quantity) || 1,
              unitPrice: it.unit_price,
            })),
          // §19.3 — unified lines (consult / prescription) ride the
          // order's metadata, not commerce_order_items; they render
          // as lines of the same order.
          ...(() => {
            const meta =
              typeof o.metadata === "string"
                ? (() => { try { return JSON.parse(o.metadata); } catch { return null; } })()
                : o.metadata;
            const unified = Array.isArray(meta?.unified_lines) ? meta.unified_lines : [];
            return unified.map((l: any, i: number) => ({
              id: `unified-${o.id}-${i}`,
              orderId: o.id,
              productId: null,
              name: String(l?.name || "Consult / prescription"),
              quantity: 1,
              unitPrice: `$${((Number(l?.amountCents) || 0) / 100).toFixed(2)}`,
              unifiedKind: l?.kind || null,
            }));
          })(),
        ],
      }));

    return NextResponse.json({ orders: mine });
  } catch (e: any) {
    console.error("[GET /api/customer/orders]", e);
    return NextResponse.json({ error: e.message || "Failed to load orders" }, { status: 500 });
  }
}
