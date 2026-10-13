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
//   ?q=...                                                 (buyer search: email or customer name)
//
// Returns: { orders: [{ id, email, status, paymentStatus, fulfillmentStatus,
//                       subtotal, totalAmount, deliveryMethod, shippingAddress,
//                       trackingNumber, carrier, trackingStatus, notes,
//                       createdAt, items: [{... warehouses}], pets: [{name, breed}] }] }
// ============================================================================

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("payments", "read")
  if (gate) return gate

  const tenant = resolveTenantId(req)
  const status = req.nextUrl.searchParams.get("status") || ""
  const payment = req.nextUrl.searchParams.get("payment") || ""
  const q = (req.nextUrl.searchParams.get("q") || "").trim()

  const rows = await withPg(async (client) => {
    const params: any[] = [tenant]
    let where = `WHERE o.tenant_id = $1`
    if (status) { params.push(status); where += ` AND o.fulfillment_status = $${params.length}` }
    if (payment) { params.push(payment); where += ` AND o.payment_status = $${params.length}` }
    if (q) {
      params.push(`%${q.replace(/[%_]/g, "")}%`)
      const n = params.length
      where += ` AND (o.email ILIKE $${n} OR o.customer_email ILIKE $${n} OR c.first_name ILIKE $${n} OR c.last_name ILIKE $${n})`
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
         o.coupon_id::text AS coupon_id,
         o.stripe_checkout_id,
         o.stripe_payment_intent_id,
         o.created_at::text AS created_at,
         o.updated_at::text AS updated_at,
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
      couponId: r.coupon_id,
      stripeCheckoutSessionId: r.stripe_checkout_id,
      stripePaymentIntentId: r.stripe_payment_intent_id,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      itemCount: r.item_count || 0,
      items: itemsByOrder.get(r.id) || [],
      pets: petsByCustomer.get(r.customer_id) || [],
    }))
  })

  return NextResponse.json({ orders: rows || [] })
}

// ============================================================================
// POST /api/admin/orders — Create a manual retail order.
// Body: { customer_email, notes?, line_items: [{ name, quantity, unit_price }] }
// ============================================================================

export async function POST(req: NextRequest) {
  const gate = await requireModuleApi("orders", "write");
  if (gate) return gate;

  const tenant = resolveTenantId(req);
  const body = await req.json();
  const email = String(body.customer_email || "").trim();
  const notes = String(body.notes || "");
  const lineItems: Array<{ name: string; quantity: number; unit_price: number }> = body.line_items || [];

  if (!email || lineItems.length === 0) {
    return NextResponse.json({ error: "customer_email and line_items are required" }, { status: 400 });
  }

  const subtotal = lineItems.reduce((s, i) => s + Number(i.quantity) * Number(i.unit_price), 0);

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
      await client.query(
        `INSERT INTO public.commerce_order_items
           (id, tenant_id, order_id, product_id, name, quantity, unit_price, created_at)
         VALUES (gen_random_uuid()::text, $1, $2, NULL, $3, $4, $5, now())`,
        [tenant, oid, String(li.name || "Item"), qty, money(up)]
      );
    }

    return oid;
  });

  return NextResponse.json({ ok: true, orderId, subtotal });
}
