import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/admin/orders/pick-list — Pick list for unfulfilled orders.
// Returns HTML printable pick list: products + quantities + bin locations.
// ============================================================================

export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("orders", "read");
  if (gate) return gate;

  const tenant = resolveTenantId(req);

  const html = await withPg(async (client) => {
    // Aggregate unfulfilled order items by product
    const { rows } = await client.query(
      `SELECT COALESCE(ci.name, oi.name) AS product_name, ci.sku AS sku,
              SUM(oi.quantity)::int AS total_qty,
              COUNT(DISTINCT o.id)::int AS order_count,
              MAX(eb.bin_location) AS bin_location,
              STRING_AGG(DISTINCT o.id::text, ', ') AS order_ids
       FROM public.commerce_orders o
       JOIN public.commerce_order_items oi ON oi.order_id::text = o.id::text
       LEFT JOIN public.commerce_catalog_items ci ON ci.id::text = oi.product_id::text
       LEFT JOIN public.erp_inventory_balances eb ON eb.sku_id = ci.sku_id AND eb.tenant_id = o.tenant_id
       WHERE o.tenant_id = $1
         AND UPPER(o.fulfillment_status) IN ('PENDING', 'UNFULFILLED', 'PROCESSING')
       GROUP BY COALESCE(ci.name, oi.name), ci.sku
       ORDER BY product_name`,
      [tenant]
    );

    const date = new Date().toLocaleDateString();
    const rowsHtml = rows.map((r: any, i: number) => `
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee;"><input type="checkbox" style="width:18px;height:18px;"></td>
        <td style="padding:10px;border-bottom:1px solid #eee;font-weight:600;">${escapeHtml(r.product_name || "—")}</td>
        <td style="padding:10px;border-bottom:1px solid #eee;font-family:monospace;">${escapeHtml(r.sku || "—")}</td>
        <td style="padding:10px;border-bottom:1px solid #eee;">${escapeHtml(r.bin_location || "—")}</td>
        <td style="padding:10px;border-bottom:1px solid #eee;text-align:center;font-size:18px;font-weight:700;">${r.total_qty}</td>
        <td style="padding:10px;border-bottom:1px solid #eee;text-align:center;color:#666;">${r.order_count}</td>
      </tr>`).join("");

    return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Pick List ${date}</title>
<style>
  body { font-family: -apple-system, sans-serif; max-width: 800px; margin: 40px auto; padding: 0 20px; color: #111; }
  h1 { font-size: 22px; margin-bottom: 4px; }
  .meta { color: #666; font-size: 13px; margin-bottom: 24px; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; padding: 10px; background: #f5f5f5; font-size: 12px; text-transform: uppercase; }
  @media print { body { margin: 0; } .no-print { display: none; } }
</style></head><body>
  <div class="no-print" style="margin-bottom:16px;"><button onclick="window.print()" style="padding:8px 16px;background:#111;color:#fff;border:none;border-radius:6px;cursor:pointer;">Print</button></div>
  <h1>Pick List</h1>
  <div class="meta">${date} &bull; ${rows.length} SKUs to pick &bull; Unfulfilled orders</div>
  <table><thead><tr><th></th><th>Product</th><th>SKU</th><th>Bin</th><th style="text-align:center;">Qty</th><th style="text-align:center;">Orders</th></tr></thead>
  <tbody>${rowsHtml || '<tr><td colspan="6" style="padding:24px;text-align:center;color:#999;">No unfulfilled orders — nothing to pick.</td></tr>'}</tbody></table>
  <script>window.onload = () => window.print();</script>
</body></html>`;
  });

  return new NextResponse(html, {
    headers: { "Content-Type": "text/html" },
  });
}

function escapeHtml(s: string): string {
  return String(s || "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c] || c));
}
