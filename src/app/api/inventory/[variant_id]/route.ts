// GET /api/inventory/{variant_id} — stock for one variant.
import { apiError, requireApiKey, withUsageLog } from "@/lib/partner-api";
import { pgQueryStrict } from "@/lib/pg";

export const dynamic = "force-dynamic";

async function handleGET(
  req: Request,
  { params }: { params: Promise<{ variant_id: string }> },
) {
  const auth = await requireApiKey(req);
  if ("error" in auth) return auth.error;
  const { scope } = auth;
  const { variant_id } = await params;

  try {
    const rows = await pgQueryStrict<{
      id: string;
      sku_id: string;
      sku: string | null;
      product_id: string;
      product_name: string | null;
      quantity: number;
      supplier_quantity: number | null;
    }>(
      `SELECT ev.id,
              sku.id AS sku_id,
              sku.sku,
              ci.id AS product_id,
              ci.name AS product_name,
              COALESCE(st.qty, 0)::int AS quantity,
              (ev.attributes->>'stock_quantity')::int AS supplier_quantity
         FROM public.erp_product_variants ev
         JOIN public.erp_product_skus sku ON sku.variant_id = ev.id
         JOIN public.commerce_catalog_items ci ON ci.sku_id = sku.id
         LEFT JOIN (SELECT sku_id, SUM(quantity) AS qty
                      FROM public.erp_inventory_movements
                     GROUP BY sku_id) st ON st.sku_id = sku.id
        WHERE ev.id::text = $1
          AND ci.tenant_id = $2
        LIMIT 1`,
      [variant_id, scope.tenantId],
    );
    const r = rows[0];
    if (!r) return apiError(404, "not_found", "No variant with that id exists on this account.");
    return Response.json({
      id: r.id,
      variant_id: r.id,
      sku_id: r.sku_id,
      sku: r.sku,
      product_id: r.product_id,
      product_name: r.product_name,
      quantity: r.quantity,
      supplier_quantity: r.supplier_quantity,
      in_stock: r.quantity > 0 || (r.supplier_quantity ?? 0) > 0,
    });
  } catch {
    return apiError(503, "unavailable", "Inventory could not be read just now.");
  }
}

export const GET = withUsageLog(handleGET as (req: Request, ctx: unknown) => Promise<Response>);
