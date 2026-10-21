// GET /api/catalog/products — the key's tenant catalog, priced from the
// RETAIL price list, stock summed from inventory movements.
import {
  apiError,
  decodeCursor,
  listResponse,
  pageParams,
  requireApiKey,, withUsageLog } from "@/lib/partner-api";
import { pgQueryStrict } from "@/lib/pg";

export const dynamic = "force-dynamic";

type Row = {
  id: string;
  slug: string | null;
  name: string;
  brand: string | null;
  description: string | null;
  sku: string | null;
  price: string | null;
  compare_at: string | null;
  stock: number;
  active: boolean;
  created_at: string;
  updated_at: string | null;
};

async function handleGET(req: Request) {
  const auth = await requireApiKey(req);
  if ("error" in auth) return auth.error;
  const { scope } = auth;
  const { limit, cursor } = pageParams(req);
  const cur = decodeCursor(cursor);

  try {
    const rows = await pgQueryStrict<Row>(
      `SELECT ci.id,
              ci.metadata->>'slug' AS slug,
              ci.name,
              ci.brand,
              ci.description,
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
          AND ci.active = true
          AND ($2::timestamptz IS NULL OR (ci.created_at, ci.id) < ($2::timestamptz, $3::uuid))
        ORDER BY ci.created_at DESC, ci.id DESC
        LIMIT $4`,
      [scope.tenantId, cur?.createdAt ?? null, cur?.id ?? null, limit + 1],
    );
    const data = rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      brand: r.brand,
      description: r.description,
      sku: r.sku,
      price: r.price,
      compare_at_price: r.compare_at,
      currency: "USD",
      stock: r.stock,
      in_stock: r.stock > 0,
      active: r.active,
      created_at: r.created_at,
      updated_at: r.updated_at,
    }));
    return listResponse(data, limit);
  } catch {
    return apiError(503, "unavailable", "The catalog could not be read just now.");
  }
}

export const GET = withUsageLog(handleGET as (req: Request, ctx: unknown) => Promise<Response>);
