import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { sellerContext, sellerSectionGuard } from "@/lib/sellers/api-context"

export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// E.10 Export orders — CSV download of the signed-in seller's orders
// (scoped exactly like the orders list: commerce_orders rows whose
// metadata->>'seller_id' is this seller — client ids are never
// trusted). One row per order with its line items summarized, in the
// admin export's column vocabulary. Money is written as the stored
// dollar text — it is never re-derived from cents.
// ---------------------------------------------------------------------------

const esc = (v: unknown): string => `"${String(v ?? "").replace(/"/g, '""')}"`

export async function GET(req: NextRequest) {
  const denied = await sellerSectionGuard("orders")
  if (denied) return denied
  const res = await sellerContext()
  if (!res.ok) {
    return NextResponse.json(
      { error: res.reason === "unauthenticated" ? "Not authenticated" : "Seller not found" },
      { status: res.reason === "unauthenticated" ? 401 : 404 },
    )
  }
  const sellerId = res.ctx.sellerId
  const status = (req.nextUrl.searchParams.get("status") || "").trim()

  const out = await withPg(async (c) => {
    const { rows } = await c.query(
      `SELECT o.id::text AS id, o.created_at::text AS created_at,
              o.customer_email, o.email, o.status, o.payment_status,
              o.fulfillment_status, o.fulfillment_method, o.subtotal,
              o.total_amount, o.carrier, o.tracking_number, o.tracking_status,
              o.shipping_address
         FROM public.commerce_orders o
        WHERE o.metadata->>'seller_id' = $1
          AND ($2 = '' OR o.status = $2 OR o.fulfillment_status = $2)
        ORDER BY o.created_at DESC
        LIMIT 1000`,
      [sellerId, status],
    )
    const itemsByOrder = new Map<string, string>()
    if (rows.length) {
      const ir = await c.query(
        `SELECT order_id::text AS order_id, name, quantity, unit_price
           FROM public.commerce_order_items
          WHERE order_id::text = ANY($1::text[])
          ORDER BY created_at ASC`,
        [rows.map((r: any) => String(r.id))],
      )
      for (const it of ir.rows) {
        const line = `${Number(it.quantity) || 0}x ${it.name || "Item"} (${it.unit_price ?? ""})`
        const prev = itemsByOrder.get(it.order_id)
        itemsByOrder.set(it.order_id, prev ? `${prev}; ${line}` : line)
      }
    }
    return rows.map((r: any) => ({ ...r, items: itemsByOrder.get(String(r.id)) || "" }))
  })
  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })

  const headers = [
    "Order ID", "Date", "Customer Email", "Status", "Payment Status",
    "Fulfillment Status", "Method", "Subtotal", "Total", "Carrier",
    "Tracking #", "Tracking Status", "Shipping Address", "Items",
  ]
  const lines = [headers.map(esc).join(",")]
  for (const o of out as any[]) {
    lines.push(
      [
        o.id, o.created_at, o.customer_email || o.email || "", o.status || "",
        o.payment_status || "", o.fulfillment_status || "", o.fulfillment_method || "",
        o.subtotal || "", o.total_amount || "", o.carrier || "", o.tracking_number || "",
        o.tracking_status || "",
        typeof o.shipping_address === "string"
          ? o.shipping_address
          : o.shipping_address
            ? JSON.stringify(o.shipping_address)
            : "",
        o.items || "",
      ]
        .map(esc)
        .join(","),
    )
  }
  return new NextResponse(lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="orders-export-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  })
}
