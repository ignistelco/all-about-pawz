import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"

// ============================================================================
// GET /api/admin/orders — admin-gated list of REAL shop orders.
//
// Reads from commerce_orders (the snake_case table the Stripe webhook +
// shop checkout write into), joined with commerce_order_items.
//
// Query params:
//   ?status=pending|processing|shipped|delivered|cancelled  (fulfillment_status)
//   ?payment=paid|unpaid                                    (payment_status)
//   ?q=...          buyer + SKU search: buyer email/name, item name,
//                   item product id, or ERP SKU (Admin Tree C1)
//   ?seller=...     seller search: seller id or display/legal name, matched
//                   through the order items' attribution (seller_listings or
//                   the catalog item's metadata seller_id). Orders carry no
//                   seller column — until items are attributed to a seller
//                   this correctly returns nothing.
//   ?facet=...      C1 oversight facets (see FACETS below): sla_breach|late|stuck
//
// Returns: { orders: [{ id, email, status, paymentStatus, fulfillmentStatus,
//                       subtotal, totalAmount, deliveryMethod, shippingAddress,
//                       trackingNumber, carrier, trackingStatus, notes,
//                       displayStatus, slaDueAt, slaState,
//                       createdAt, items: [{... warehouses}], pets: [{name, breed}] }],
//            facets: { all, sla_breach, late, stuck },   (tenant-wide counts)
//            counts: { all, unfulfilled, ready, pickup, shipped, delivered } }
// ============================================================================

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// C1 oversight facets, derived ONLY from the spine's own fields
// (fulfillment_status / status / tracking_status / created_at / updated_at /
// metadata.shipped_at). The 48h clock is the queue's standing convention —
// "unfulfilled orders are due 48h after creation" (original tree §2.1 Order
// Details → SLA, as the orders page header records). Terminal orders
// (delivered / cancelled / refunded) are never in a facet.
//   sla_breach — unfulfilled past the 48h fulfillment due time
//   late       — shipped, carrier has not delivered, 48h past the ship stamp
//   stuck      — non-terminal with no movement (updated_at) for 48h
const TERMINAL = `(upper(o.fulfillment_status) IN ('DELIVERED','CANCELLED') OR upper(o.status) IN ('CANCELLED','REFUNDED'))`
const FACETS: Record<string, string> = {
  sla_breach: `NOT ${TERMINAL} AND upper(o.fulfillment_status) IN ('PENDING','UNFULFILLED','PROCESSING') AND o.created_at < now() - interval '48 hours'`,
  late: `upper(o.fulfillment_status) = 'SHIPPED' AND upper(COALESCE(o.tracking_status,'')) <> 'DELIVERED' AND COALESCE(CASE WHEN o.metadata->>'shipped_at' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' THEN (o.metadata->>'shipped_at')::timestamptz END, o.updated_at) < now() - interval '48 hours'`,
  stuck: `NOT ${TERMINAL} AND o.updated_at < now() - interval '48 hours'`,
}

// §2.1.2b — the fulfillment SLA, defined once and computed per order in
// the list response: an order is DUE 48h after creation while unfulfilled
// (pending/unfulfilled/processing), and due for delivery 48h after its
// ship stamp once shipped. States: breach (unfulfilled past due), late
// (shipped past due, carrier not delivered), due_soon (due within 12h),
// on_track. Terminal orders carry no SLA. The facet predicates above are
// the same definitions aggregated; sla_state is the per-order form.
const SHIPPED_TS = `COALESCE(CASE WHEN o.metadata->>'shipped_at' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' THEN (o.metadata->>'shipped_at')::timestamptz END, o.updated_at)`
const UNFULFILLED_CLASS = `upper(o.fulfillment_status) IN ('PENDING','UNFULFILLED','PROCESSING')`
const SLA_DUE_AT = `CASE
  WHEN ${TERMINAL} THEN NULL
  WHEN ${UNFULFILLED_CLASS} THEN o.created_at + interval '48 hours'
  WHEN upper(o.fulfillment_status) = 'SHIPPED' THEN ${SHIPPED_TS} + interval '48 hours'
  ELSE NULL END`
const SLA_STATE = `CASE
  WHEN ${TERMINAL} THEN NULL
  WHEN ${UNFULFILLED_CLASS} AND o.created_at < now() - interval '48 hours' THEN 'breach'
  WHEN upper(o.fulfillment_status) = 'SHIPPED' AND upper(COALESCE(o.tracking_status,'')) <> 'DELIVERED' AND ${SHIPPED_TS} < now() - interval '48 hours' THEN 'late'
  WHEN ${UNFULFILLED_CLASS} AND o.created_at + interval '48 hours' < now() + interval '12 hours' THEN 'due_soon'
  WHEN upper(o.fulfillment_status) = 'SHIPPED' AND ${SHIPPED_TS} + interval '48 hours' < now() + interval '12 hours' THEN 'due_soon'
  WHEN ${UNFULFILLED_CLASS} OR upper(o.fulfillment_status) = 'SHIPPED' THEN 'on_track'
  ELSE NULL END`
// The display bucket the Orders queue groups by — computed server-side
// so the tab/KPI counts (below) and the rows the tabs filter can never
// disagree (audit §2.1.1: the counts were hardcoded numbers in the view
// while the rows came from this API).
const DISPLAY_STATUS = `CASE
  WHEN upper(o.fulfillment_status) = 'DELIVERED' THEN 'DELIVERED'
  WHEN upper(o.fulfillment_status) LIKE '%SHIP%' THEN 'SHIPPED'
  WHEN COALESCE(o.fulfillment_method, '') ILIKE '%pickup%' AND upper(o.status) = 'PAID' THEN 'READY'
  WHEN COALESCE(o.fulfillment_method, '') ILIKE '%pickup%' THEN 'LOCAL_PICKUP'
  ELSE 'UNFULFILLED' END`

export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("payments", "read")
  if (gate) return gate

  const tenant = resolveTenantId(req)
  const status = req.nextUrl.searchParams.get("status") || ""
  const payment = req.nextUrl.searchParams.get("payment") || ""
  const q = (req.nextUrl.searchParams.get("q") || "").trim()
  const seller = (req.nextUrl.searchParams.get("seller") || "").trim()
  const facet = (req.nextUrl.searchParams.get("facet") || "").trim()

  const rows = await withPg(async (client) => {
    const params: any[] = [tenant]
    let where = `WHERE o.tenant_id = $1`
    if (status) { params.push(status); where += ` AND o.fulfillment_status = $${params.length}` }
    if (payment) { params.push(payment); where += ` AND o.payment_status = $${params.length}` }
    if (q) {
      params.push(`%${q.replace(/[%_]/g, "")}%`)
      const n = params.length
      where += ` AND (o.email ILIKE $${n} OR o.customer_email ILIKE $${n} OR c.first_name ILIKE $${n} OR c.last_name ILIKE $${n}
        OR EXISTS (SELECT 1 FROM public.commerce_order_items oi
                     LEFT JOIN public.erp_product_skus sk ON sk.product_id::text = oi.product_id::text
                    WHERE oi.order_id::text = o.id::text
                      AND (oi.name ILIKE $${n} OR oi.product_id::text ILIKE $${n} OR sk.sku ILIKE $${n})))`
    }
    if (seller) {
      const clean = seller.replace(/[%_]/g, "")
      params.push(`%${clean}%`)
      const likeN = params.length
      params.push(clean)
      const rawN = params.length
      where += ` AND EXISTS (SELECT 1 FROM public.commerce_order_items oi
                    WHERE oi.order_id::text = o.id::text
                      AND (EXISTS (SELECT 1 FROM public.seller_listings sl
                                    WHERE sl.product_id::text = oi.product_id::text
                                      AND sl.seller_id IN (SELECT s.id FROM public.sellers s
                                                            WHERE s.tenant_id = $1
                                                              AND (s.display_name ILIKE $${likeN} OR s.legal_name ILIKE $${likeN} OR s.id::text = $${rawN})))
                        OR EXISTS (SELECT 1 FROM public.commerce_catalog_items ci
                                    WHERE ci.id::text = oi.product_id::text
                                      AND ci.metadata->>'seller_id' IN (SELECT s.id::text FROM public.sellers s
                                                                          WHERE s.tenant_id = $1
                                                                            AND (s.display_name ILIKE $${likeN} OR s.legal_name ILIKE $${likeN} OR s.id::text = $${rawN})))))`
    }
    if (facet && FACETS[facet]) {
      where += ` AND (${FACETS[facet]})`
    }
    const listRes = await client.query(
      `SELECT
         o.id::text AS id,
         o.email,
         o.customer_email,
         o.customer_id::text AS customer_id,
         o.status,
         o.payment_status,
         o.fulfillment_status,
         o.fulfillment_method,
         o.subtotal,
         o.total_amount,
         o.shipping_address,
         o.notes,
         o.tracking_number,
         o.carrier,
         o.tracking_status,
         o.metadata->>'packed_at' AS packed_at,
         o.metadata->>'seller_id' AS seller_id,
         o.coupon_id::text AS coupon_id,
         o.stripe_checkout_id,
         o.stripe_payment_intent_id,
         o.created_at::text AS created_at,
         o.updated_at::text AS updated_at,
         (${DISPLAY_STATUS}) AS display_status,
         (${SLA_DUE_AT})::text AS sla_due_at,
         (${SLA_STATE}) AS sla_state,
         c.first_name AS customer_first_name,
         c.last_name AS customer_last_name,
         (SELECT count(*)::int FROM public.commerce_order_items WHERE order_id::text = o.id::text) AS item_count
       FROM public.commerce_orders o
       LEFT JOIN public.crm_customers c ON o.customer_id::text = c.id::text
       ${where}
       ORDER BY o.created_at DESC NULLS LAST
       LIMIT 200;`,
      params,
    )

    const ids = listRes.rows.map((r: any) => r.id)
    const itemsByOrder = new Map<string, any[]>()
    if (ids.length > 0) {
      const itemsRes = await client.query(
        `SELECT
           oi.id::text AS id,
           oi.order_id::text AS order_id,
           oi.product_id::text AS product_id,
           oi.name,
           oi.quantity,
           oi.unit_price,
           string_agg(DISTINCT w.name, ', ') AS warehouses
         FROM public.commerce_order_items oi
         LEFT JOIN public.erp_product_skus s ON s.product_id::text = oi.product_id::text
         LEFT JOIN public.erp_inventory_balances b ON b.sku_id = s.id
         LEFT JOIN public.erp_warehouses w ON w.id = b.warehouse_id
         WHERE oi.order_id::text = ANY($1::text[])
         GROUP BY oi.id, oi.order_id, oi.product_id, oi.name, oi.quantity, oi.unit_price`,
        [ids],
      )
      for (const it of itemsRes.rows) {
        const arr = itemsByOrder.get(it.order_id) || []
        arr.push({
          id: it.id,
          productId: it.product_id,
          name: it.name,
          quantity: Number(it.quantity) || 1,
          unitPrice: it.unit_price,
          warehouses: it.warehouses || null,
        })
        itemsByOrder.set(it.order_id, arr)
      }
    }

    // Pets per order via the ordering customer (dogs.customerId = commerce_orders.customer_id)
    const petsByCustomer = new Map<string, any[]>()
    const customerIds = [...new Set(listRes.rows.map((r: any) => r.customer_id).filter(Boolean))]
    if (customerIds.length > 0) {
      const petsRes = await client.query(
        `SELECT id::text AS id, "customerId"::text AS customer_id, name, breed
           FROM public.dogs
          WHERE "customerId"::text = ANY($1::text[])`,
        [customerIds],
      )
      for (const p of petsRes.rows) {
        const arr = petsByCustomer.get(p.customer_id) || []
        arr.push({ id: p.id, name: p.name, breed: p.breed })
        petsByCustomer.set(p.customer_id, arr)
      }
    }

    return listRes.rows.map((r: any) => ({
      id: r.id,
      email: r.email || r.customer_email,
      customerId: r.customer_id,
      customerName: [r.customer_first_name, r.customer_last_name].filter(Boolean).join(" ") || null,
      status: r.status,
      paymentStatus: r.payment_status,
      fulfillmentStatus: r.fulfillment_status,
      fulfillmentMethod: r.fulfillment_method,
      subtotal: r.subtotal,
      totalAmount: r.total_amount,
      shippingAddress: r.shipping_address,
      notes: r.notes,
      trackingNumber: r.tracking_number,
      carrier: r.carrier,
      trackingStatus: r.tracking_status,
      packedAt: r.packed_at || null,
      sellerId: r.seller_id || null,
      couponId: r.coupon_id,
      stripeCheckoutSessionId: r.stripe_checkout_id,
      stripePaymentIntentId: r.stripe_payment_intent_id,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      displayStatus: r.display_status,
      slaDueAt: r.sla_due_at,
      slaState: r.sla_state,
      itemCount: r.item_count || 0,
      items: itemsByOrder.get(r.id) || [],
      pets: petsByCustomer.get(r.customer_id) || [],
    }))
  })

  // C1 facet counts over the tenant's WHOLE order population (independent
  // of the filters above) so the queue tabs carry real numbers.
  const facets = await withPg(async (client) => {
    const r = await client.query(
      `SELECT count(*)::int AS all_count,
              count(*) FILTER (WHERE ${FACETS.sla_breach})::int AS sla_breach,
              count(*) FILTER (WHERE ${FACETS.late})::int AS late,
              count(*) FILTER (WHERE ${FACETS.stuck})::int AS stuck
         FROM public.commerce_orders o
        WHERE o.tenant_id = $1`,
      [tenant],
    ).catch(() => ({ rows: [] as any[] }))
    const row = r.rows[0] || {}
    return {
      all: row.all_count ?? 0,
      sla_breach: row.sla_breach ?? 0,
      late: row.late ?? 0,
      stuck: row.stuck ?? 0,
    }
  })

  // §2.1.1 — queue bucket counts over the tenant's whole population, in
  // the SAME display-status derivation the rows carry, for the Orders
  // tabs + KPI tiles (which previously rendered hardcoded numbers).
  // 'ready' counts READY + LOCAL_PICKUP because the Ready tab shows
  // both; 'pickup' counts by method, as the Pickup tab filters by method.
  const counts = await withPg(async (client) => {
    const r = await client.query(
      `SELECT count(*)::int AS all_count,
              count(*) FILTER (WHERE ds = 'UNFULFILLED')::int AS unfulfilled,
              count(*) FILTER (WHERE ds IN ('READY','LOCAL_PICKUP'))::int AS ready,
              count(*) FILTER (WHERE COALESCE(o.fulfillment_method, '') ILIKE '%pickup%')::int AS pickup,
              count(*) FILTER (WHERE ds = 'SHIPPED')::int AS shipped,
              count(*) FILTER (WHERE ds = 'DELIVERED')::int AS delivered
         FROM (SELECT o.*, (${DISPLAY_STATUS}) AS ds
                 FROM public.commerce_orders o
                WHERE o.tenant_id = $1) o`,
      [tenant],
    ).catch(() => ({ rows: [] as any[] }))
    const row = r.rows[0] || {}
    return {
      all: row.all_count ?? 0,
      unfulfilled: row.unfulfilled ?? 0,
      ready: row.ready ?? 0,
      pickup: row.pickup ?? 0,
      shipped: row.shipped ?? 0,
      delivered: row.delivered ?? 0,
    }
  })

  return NextResponse.json({ orders: rows || [], facets, counts })
}

// ============================================================================
// POST /api/admin/orders — Create a manual retail order.
// Body: { customer_email, notes?, line_items: [{ name, quantity, unit_price,
//          product_id? | catalog_item_id? }] }
// A line that names a catalog product is stored with that product id and
// takes part in seller attribution (below); a free-text line stays a
// platform line with product_id NULL, as before.
// ============================================================================

export async function POST(req: NextRequest) {
  const gate = await requireModuleApi("orders", "write");
  if (gate) return gate;

  const tenant = resolveTenantId(req);
  const body = await req.json();
  const email = String(body.customer_email || "").trim();
  const notes = String(body.notes || "");
  const lineItems: Array<{ name: string; quantity: number; unit_price: number; product_id?: string; catalog_item_id?: string }> = body.line_items || [];

  if (!email || lineItems.length === 0) {
    return NextResponse.json({ error: "customer_email and line_items are required" }, { status: 400 });
  }

  const subtotal = lineItems.reduce((s, i) => s + Number(i.quantity) * Number(i.unit_price), 0);
  const productIds: string[] = [];

  const orderId = await withPg(async (client) => {
    // Find or create customer by email
    let customerId: string | null = null;
    const { rows: cust } = await client.query(
      `SELECT id::text AS id FROM public.crm_customers WHERE lower(email) = lower($1) AND tenant_id = $2 LIMIT 1`,
      [email, tenant]
    );
    if (cust.length) {
      customerId = cust[0].id;
    } else {
      const { rows: nc } = await client.query(
        `INSERT INTO public.crm_customers (tenant_id, email, first_name, created_at)
         VALUES ($1, $2, $3, now()) RETURNING id::text AS id`,
        [tenant, email, email.split("@")[0]]
      );
      customerId = nc[0]?.id || null;
    }

    // Create order. commerce_orders.id is TEXT, NOT NULL, with NO default —
    // the old insert omitted it and died 23502 on every call. Money is
    // TEXT in the "$25.27" format the rest of the orders system reads.
    const oid = crypto.randomUUID();
    const money = (n: number) => `$${(Math.round(n * 100) / 100).toFixed(2)}`;
    await client.query(
      `INSERT INTO public.commerce_orders
         (id, tenant_id, customer_id, customer_email, email, subtotal, total_amount,
          status, payment_status, fulfillment_status, fulfillment_method, notes, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $4, $5, $5, 'pending', 'unpaid', 'pending', 'in_store', $6, now(), now())`,
      [oid, tenant, customerId, email, money(subtotal), notes]
    );

    // Create line items with the table's real columns (id, tenant_id,
    // order_id TEXT, product_id, name, quantity, unit_price TEXT). The old
    // insert named total_price / metadata columns that do not exist.
    for (const li of lineItems) {
      const qty = Number(li.quantity) || 0;
      const up = Number(li.unit_price) || 0;
      if (qty <= 0) continue;
      const productId = li.catalog_item_id || li.product_id || null;
      if (productId) productIds.push(String(productId));
      await client.query(
        `INSERT INTO public.commerce_order_items
           (id, tenant_id, order_id, product_id, name, quantity, unit_price, created_at)
         VALUES (gen_random_uuid()::text, $1, $2, $3, $4, $5, $6, now())`,
        [tenant, oid, productId ? String(productId) : null, String(li.name || "Item"), qty, money(up)]
      );
    }

    return oid;
  });

  // Seller attribution (tree §5) — same writer and contract as shop
  // checkout: when the order's product lines resolve to exactly one
  // approved seller, stamp the order (metadata.seller_id + the
  // seller_orders bridge row) so a manually entered sale still surfaces
  // on that seller's portal. Free-text-only orders carry no product ids
  // and stay platform orders. Runs after the create transaction commits
  // and is failure-isolated: attribution never fails order creation. The
  // strict adapter is deliberate (see shop/checkout): the lenient query
  // helper swallows errors into [], which inside the writer reads as
  // "no seller" and would hide a real failure.
  let attribution: { attributed: boolean; sellerId: string | null } = { attributed: false, sellerId: null };
  if (productIds.length > 0) {
    try {
      const { attributeCommerceOrder } = await import("@/lib/sellers/attribution");
      const { pgQueryStrict } = await import("@/lib/pg");
      const attr = await attributeCommerceOrder(
        (sql, params) => pgQueryStrict<Record<string, unknown>>(sql, params),
        { tenantId: tenant, orderId: String(orderId), productIds, customerName: null },
      );
      if (attr.attributed) {
        attribution = { attributed: true, sellerId: attr.sellerId };
      } else if (attr.reason === "mixed") {
        console.error("[admin/orders] manual order spans multiple sellers — the readers' contract carries one seller per order; left unattributed:", orderId);
      }
    } catch (e: any) {
      console.error("[admin/orders] seller attribution failed:", e?.message);
    }
  }

  return NextResponse.json({ ok: true, orderId, subtotal, attribution });
}
