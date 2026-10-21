// GET /api/catalog/products/{id} — one catalog product by id or slug,
// with its variants.
import { apiError, requireApiKey, withUsageLog } from "@/lib/partner-api";
import { pgQueryStrict } from "@/lib/pg";

export const dynamic = "force-dynamic";

async function handleGET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiKey(req);
  if ("error" in auth) return auth.error;
  const { scope } = auth;
  const { id } = await params;

  try {
    const rows = await pgQueryStrict<{
      id: string;
      slug: string | null;
      name: string;
      brand: string | null;
      description: string | null;
      short_description: string | null;
      sku: string | null;
      price: string | null;
      compare_at: string | null;
      stock: number;
      active: boolean;
      created_at: string;
      updated_at: string | null;
    }>(
      `SELECT ci.id,
              ci.metadata->>'slug' AS slug,
              ci.name,
              ci.brand,
              ci.description,
              ci.short_description,
              sku.sku,
              COALESCE(cp.price, sku.unit_price) AS price,
              cp.compare_at_price AS compare_at,
              COALESCE(st.qty, 0)::int AS stock,
              ci.active,
              ci.created_at,
              ci.updated_at
         FROM public.commerce_catalog_items ci
         JOIN public.erp_product_skus sku ON sku.id = ci.sku_id
         LEFT JOIN public.commerce_prices cp
           ON cp.catalog_item_id = ci.id
          AND cp.price_list_id = (SELECT id FROM public.commerce_price_lists
                                   WHERE tenant_id = ci.tenant_id AND code = 'RETAIL' AND active = true
                                   LIMIT 1)
          AND (cp.valid_to IS NULL OR cp.valid_to >= now())
         LEFT JOIN (SELECT sku_id, SUM(quantity) AS qty
                      FROM public.erp_inventory_movements
                     GROUP BY sku_id) st ON st.sku_id = sku.id
        WHERE ci.tenant_id = $1
          AND (ci.id::text = $2 OR ci.metadata->>'slug' = $2)
        LIMIT 1`,
      [scope.tenantId, id],
    );
    const r = rows[0];
    if (!r) return apiError(404, "not_found", "No catalog product with that id exists on this account.");

    const variants = await pgQueryStrict<{
      variant_id: string;
      sku: string | null;
      unit_price: string | null;
      attributes: Record<string, unknown> | null;
      stock: number;
    }>(
      `SELECT ev.id AS variant_id,
              s.sku,
              s.unit_price,
              ev.attributes,
              COALESCE(st.qty, 0)::int AS stock
         FROM public.commerce_catalog_items ci
         JOIN public.erp_product_skus base ON base.id = ci.sku_id
         JOIN public.erp_product_skus s ON s.product_id = base.product_id
         JOIN public.erp_product_variants ev ON ev.id = s.variant_id
         LEFT JOIN (SELECT sku_id, SUM(quantity) AS qty
                      FROM public.erp_inventory_movements
                     GROUP BY sku_id) st ON st.sku_id = s.id
        WHERE ci.id = $1
        ORDER BY s.sku`,
      [r.id],
    );

    return Response.json({
      id: r.id,
      slug: r.slug,
      name: r.name,
      brand: r.brand,
      description: r.description,
      short_description: r.short_description,
      sku: r.sku,
      price: r.price,
      compare_at_price: r.compare_at,
      currency: "USD",
      stock: r.stock,
      in_stock: r.stock > 0,
      active: r.active,
      created_at: r.created_at,
      updated_at: r.updated_at,
      variants: variants.map((v) => ({
        id: v.variant_id,
        sku: v.sku,
        unit_price: v.unit_price,
        currency: "USD",
        stock: v.stock,
        attributes: v.attributes ?? {},
      })),
    });
  } catch {
    return apiError(503, "unavailable", "The catalog could not be read just now.");
  }
}

export const GET = withUsageLog(handleGET as (req: Request, ctx: unknown) => Promise<Response>);
