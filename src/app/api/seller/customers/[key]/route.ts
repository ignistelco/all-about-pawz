import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import {
  sellerContext,
  sellerContextError,
  sellerSectionGuard,
} from "@/lib/sellers/api-context";
import {
  customerKeyPredicate,
  getSellerCustomer,
  normalizeTags,
  type CustomerQueryFn,
} from "@/lib/sellers/customers";

export const dynamic = "force-dynamic";

// GET /api/seller/customers/[key] — one of the seller's customers:
// the aggregate profile, their full order history with THIS seller
// (from the seller_orders bridge, linking into the seller order
// view), the items they bought (commerce_order_items joined through
// the bridge — under the attribution contract an order belongs to
// exactly one seller, so its lines are this seller's sale), the
// seller's private notes + tags, and the log of messages the seller
// sent them. The key is the aggregate's customer key (account id, or
// lower email for guests) — it only ever resolves inside the
// signed-in seller's own rows.
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ key: string }> },
) {
  const denied = await sellerSectionGuard("customers");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const key = decodeURIComponent((await params).key || "").trim();
    if (!key) {
      return NextResponse.json({ error: "Customer key is required" }, { status: 400 });
    }

    const out = await withPg(async (c) => {
      const q: CustomerQueryFn = async (sql, p) =>
        (await c.query(sql, p as unknown[])).rows as Record<string, unknown>[];

      const customer = await getSellerCustomer(q, tenant, sellerId, key);
      if (!customer) return { notFound: true as const };

      const predParams: unknown[] = [tenant, sellerId];
      const pred = customerKeyPredicate(key, predParams);

      const orders = await q(
        `SELECT so.id, so.order_id::text AS order_id, so.order_number,
                so.status, so.subtotal, so.shipping_cost, so.tax, so.total,
                so.created_at
           FROM public.seller_orders so
          WHERE so.tenant_id = $1 AND so.seller_id = $2::uuid AND ${pred}
          ORDER BY so.created_at DESC
          LIMIT 200`,
        predParams,
      );

      // Items bought — failure-isolated like the order detail route's
      // items leg: a hiccup here must not sink the whole profile.
      let items: Record<string, unknown>[] = [];
      try {
        const itemParams: unknown[] = [tenant, sellerId];
        const itemPred = customerKeyPredicate(key, itemParams);
        items = await q(
          `SELECT i.name,
                  i.product_id,
                  SUM(i.quantity)::int AS quantity,
                  COUNT(DISTINCT i.order_id)::int AS orders_count,
                  MAX(i.created_at) AS last_bought_at
             FROM public.commerce_order_items i
             JOIN public.seller_orders so
               ON so.order_id::text = i.order_id::text
            WHERE so.tenant_id = $1 AND so.seller_id = $2::uuid AND ${itemPred}
            GROUP BY i.name, i.product_id
            ORDER BY quantity DESC, i.name ASC
            LIMIT 50`,
          itemParams,
        );
      } catch {
        items = [];
      }

      // Private layer (migration 20261142) — notes text + sent log.
      let notes = "";
      let messages: Record<string, unknown>[] = [];
      try {
        const noteRows = await q(
          `SELECT notes FROM public.seller_customer_notes
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND customer_key = $3
            LIMIT 1`,
          [tenant, sellerId, customer.customer_key],
        );
        notes = String(noteRows[0]?.notes || "");
        messages = await q(
          `SELECT id, thread_id, channel, subject, body, status, created_at
             FROM public.seller_customer_messages
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND customer_key = $3
            ORDER BY created_at DESC
            LIMIT 20`,
          [tenant, sellerId, customer.customer_key],
        );
      } catch {
        notes = "";
        messages = [];
      }

      return { customer, orders, items, notes, messages };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    if ("notFound" in out) {
      return NextResponse.json({ error: "Customer not found" }, { status: 404 });
    }
    return NextResponse.json({
      customer: { ...out.customer, notes: out.notes, tags: normalizeTags(out.customer.tags) },
      orders: out.orders,
      items: out.items,
      messages: out.messages,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load customer" },
      { status: 500 },
    );
  }
}
