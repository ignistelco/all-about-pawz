import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/admin/orders/[id]/packing-slip — Printable HTML packing slip.
// ============================================================================

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const gate = await requireModuleApi("orders", "read");
  if (gate) return gate;

  const { id } = await params;
  const tenant = resolveTenantId(req);

  const html = await withPg(async (client) => {
    // Order header
    const { rows: orders } = await client.query(
      `SELECT o.id::text AS id, o.email, o.customer_email, o.customer_id::text AS customer_id,
              o.status, o.payment_status, o.fulfillment_status, o.fulfillment_method,
              o.subtotal, o.total_amount, o.shipping_address, o.notes,
              o.tracking_number, o.carrier, o.created_at::text AS created_at,
              c.first_name, c.last_name, c.phone
       FROM public.commerce_orders o
       LEFT JOIN public.crm_customers c ON c.id = o.customer_id
       WHERE o.id = $1 AND o.tenant_id = $2`,
      [id, tenant]
    );
    if (!orders.length) return null;
    const o = orders[0];

    // Line items
    const { rows: items } = await client.query(
      `SELECT oi.quantity, oi.unit_price, oi.total_price,
              ci.name AS product_name, ci.sku AS sku
       FROM public.commerce_order_items oi
       LEFT JOIN public.commerce_catalog_items ci ON ci.id = oi.catalog_item_id
       WHERE oi.order_id = $1`,
      [id]
    );

    const customerName = [o.first_name, o.last_name].filter(Boolean).join(" ") || o.customer_email || o.email || "—";
    const addr = o.shipping_address || "—";
    const date = o.created_at ? new Date(o.created_at).toLocaleDateString() : "—";

    const itemRows = items.map((it: any) => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #eee;">${it.quantity}</td>
        <td style="padding:8px;border-bottom:1px solid #eee;">${escapeHtml(it.product_name || "—")}</td>
        <td style="padding:8px;border-bottom:1px solid #eee;">${escapeHtml(it.sku || "—")}</td>
        <td style="padding:8px;border-bottom:1px solid #eee;text-align:right;">$${Number(it.unit_price || 0).toFixed(2)}</td>
        <td style="padding:8px;border-bottom:1px solid #eee;text-align:right;">$${Number(it.total_price || 0).toFixed(2)}</td>
      </tr>`).join("");

    return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Packing Slip ${o.id.slice(0, 8)}</title>
<style>
  body { font-family: -apple-system, sans-serif; max-width: 700px; margin: 40px auto; padding: 0 20px; color: #111; }
  h1 { font-size: 22px; margin-bottom: 4px; }
  .meta { color: #666; font-size: 13px; margin-bottom: 24px; }
  table { width: 100%; border-collapse: collapse; margin: 16px 0; }
  th { text-align: left; padding: 8px; background: #f5f5f5; font-size: 12px; text-transform: uppercase; }
  .totals { text-align: right; margin-top: 16px; }
  .totals div { margin: 4px 0; }
  .notes { background: #fffbeb; border: 1px solid #fde68a; padding: 12px; border-radius: 6px; margin-top: 16px; font-size: 13px; }
  @media print { body { margin: 0; } .no-print { display: none; } }
</style></head><body>
  <div class="no-print" style="margin-bottom:16px;"><button onclick="window.print()" style="padding:8px 16px;background:#111;color:#fff;border:none;border-radius:6px;cursor:pointer;">Print</button></div>
  <h1>Packing Slip</h1>
  <div class="meta">Order #${o.id.slice(0, 8)} &bull; ${date} &bull; ${escapeHtml(o.fulfillment_status || "")}</div>
  <div style="display:flex;gap:32px;margin-bottom:16px;">
    <div><strong>Ship to:</strong><br>${escapeHtml(customerName)}<br><span style="color:#666;font-size:13px;">${escapeHtml(addr)}</span><br><span style="color:#666;font-size:13px;">${escapeHtml(o.phone || "")}</span></div>
    <div><strong>Method:</strong><br>${escapeHtml(o.fulfillment_method || "—")}<br>${o.tracking_number ? `<span style="font-size:13px;">${escapeHtml(o.carrier || "")}: ${escapeHtml(o.tracking_number)}</span>` : ""}</div>
  </div>
  <table><thead><tr><th>Qty</th><th>Product</th><th>SKU</th><th style="text-align:right;">Unit</th><th style="text-align:right;">Total</th></tr></thead>
  <tbody>${itemRows || '<tr><td colspan="5" style="padding:16px;text-align:center;color:#999;">No items</td></tr>'}</tbody></table>
  <div class="totals">
    <div>Subtotal: $${Number(o.subtotal || 0).toFixed(2)}</div>
    <div style="font-size:18px;font-weight:700;">Total: $${Number(o.total_amount || 0).toFixed(2)}</div>
  </div>
  ${o.notes ? `<div class="notes"><strong>Notes:</strong> ${escapeHtml(o.notes)}</div>` : ""}
  <script>window.onload = () => window.print();</script>
</body></html>`;
  });

  if (!html) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  return new NextResponse(html, {
    headers: { "Content-Type": "text/html" },
  });
}

function escapeHtml(s: string): string {
  return String(s || "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c] || c));
}
