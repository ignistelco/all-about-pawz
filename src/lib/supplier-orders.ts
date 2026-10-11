import { withPg, TENANT_ID } from "@/lib/crm/enterprise"

export type CartLine = { productId: string; name: string; quantity: number; unitPrice: string }

export type SupplierLine = {
  productId: string
  sku: string | null
  name: string
  quantity: number
  unitPrice: string
  cost: number | null
}

// Splits a paid cart into one supplier order per dropship supplier. In-store
// items (no supplier, or fulfillment_type=in_store) stay with the salon.
// Idempotent: UNIQUE(order_id, supplier_id) makes webhook retries harmless.
export async function createSupplierOrders(
  orderId: string,
  cart: CartLine[],
  ctx: { shipTo?: string | null; email?: string | null },
): Promise<number> {
  if (!cart.length) return 0
  const ids = cart.map((c) => String(c.productId))

  const created = await withPg(async (c) => {
    const { rows } = await c.query(
      `SELECT x.pid,
              p.metadata->>'supplier_id'  AS supplier_id,
              p.metadata->>'fulfillment_type' AS fulfillment_type,
              COALESCE(s.sku, s2.sku) AS sku, COALESCE(s.standard_cost, s2.standard_cost) AS standard_cost
         FROM unnest($1::text[]) AS x(pid)
         LEFT JOIN public.commerce_catalog_items ci ON ci.id::text = x.pid
         LEFT JOIN public.erp_product_skus s ON s.id = ci.sku_id
         LEFT JOIN public.erp_products p
                ON p.id::text = x.pid OR p.id = s.product_id
         LEFT JOIN LATERAL (
           SELECT sku, standard_cost FROM public.erp_product_skus WHERE product_id = p.id LIMIT 1
         ) s2 ON TRUE`,
      [ids],
    )
    const bySupplier = new Map<string, SupplierLine[]>()
    for (const line of cart) {
      const r = rows.find((x: any) => x.pid === String(line.productId))
      if (!r || !r.supplier_id || r.fulfillment_type === "in_store") continue
      const list = bySupplier.get(r.supplier_id) || []
      list.push({
        productId: line.productId,
        sku: r.sku || null,
        name: line.name,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        cost: r.standard_cost != null && Number(r.standard_cost) > 0 ? Number(r.standard_cost) : null,
      })
      bySupplier.set(r.supplier_id, list)
    }
    let n = 0
    for (const [supplierId, items] of bySupplier) {
      const res = await c.query(
        `INSERT INTO public.commerce_supplier_orders
           (tenant_id, order_id, supplier_id, items, ship_to, customer_email)
         VALUES ($1,$2,$3,$4::jsonb,$5,$6)
         ON CONFLICT (order_id, supplier_id) DO NOTHING`,
        [TENANT_ID(), orderId, supplierId, JSON.stringify(items), ctx.shipTo || null, ctx.email || null],
      )
      n += res.rowCount || 0
    }
    return n
  })
  return created ?? 0
}
