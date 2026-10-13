import { NextRequest, NextResponse } from "next/server";
import { pgQuery } from "@/lib/pg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/orders/[id]/items — line items for an order
export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const orderId = params.id;
  if (!orderId) return NextResponse.json({ error: "order id required" }, { status: 400 });
  try {
    const rows = await pgQuery<{
      id: string; product_name: string | null; sku: string | null;
      quantity: string; unit_price: string | null; total: string | null;
    }>(
      `SELECT oi.id,
              COALESCE(p.name, ci.name) AS product_name,
              COALESCE(p.sku, ci.sku) AS sku,
              oi.quantity::text,
              COALESCE(oi.unit_price, oi.price)::text AS unit_price,
              COALESCE(oi.line_total, oi.total)::text AS total
         FROM public.commerce_order_items oi
         LEFT JOIN public.erp_products p ON p.id::text = oi.product_id::text
         LEFT JOIN public.commerce_catalog_items ci ON ci.id::text = oi.catalog_item_id::text
        WHERE oi.order_id::text = $1
        ORDER BY oi.created_at ASC NULLS LAST`,
      [orderId]
    );
    return NextResponse.json({
      data: rows.map((r) => ({
        id: r.id,
        product_name: r.product_name,
        sku: r.sku,
        quantity: Number(r.quantity) || 0,
        unit_price: Number(r.unit_price) || 0,
        total: Number(r.total) || 0,
      })),
      total: rows.length,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load items" }, { status: 500 });
  }
}
