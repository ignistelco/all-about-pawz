// GET /api/inventory — stock by variant for the key's tenant catalog:
// on-hand quantity from inventory movements, plus the supplier-reported
// quantity carried on the variant.
import {
  apiError,
  decodeCursor,
  encodeCursor,
  pageParams,
  requireApiKey,, withUsageLog } from "@/lib/partner-api";
import { pgQueryStrict } from "@/lib/pg";

export const dynamic = "force-dynamic";

type Row = {
  id: string;
  sku_id: string;
  sku: string | null;
  product_id: string;
  product_name: string | null;
  quantity: number;
  supplier_quantity: number | null;
  created_at: string;
};

async function handleGET(req: Request) {
  const auth = await requireApiKey(req);
  if ("error" in auth) return auth.error;
  const { scope } = auth;
  const { limit, cursor } = pageParams(req);
  const cur = decodeCursor(cursor);

  try {
    const rows = await pgQueryStrict<Row>(
      `SELECT ev.id,
              sku.id AS sku_id,
              sku.sku,
              ci.id AS product_id,
              ci.name AS product_name,
              COALESCE(st.qty, 0)::int AS quantity,
              (ev.attributes->>'stock_quantity')::int AS supplier_quantity,
              ci.created_at
         FROM public.commerce_catalog_items ci
         JOIN public.erp_product_skus sku ON sku.id = ci.sku_id
         JOIN public.erp_product_variants ev ON ev.id = sku.variant_id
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
    // Page on the catalog item's (created_at, id) — the cursor's id space —
    // then shape the page as variant rows.
    const page = rows.slice(0, limit);
    const lastRow = page[page.length - 1];
    const next_cursor =
      rows.length > limit && lastRow
        ? encodeCursor(lastRow.created_at, lastRow.product_id)
        : null;
    return Response.json({
      data: page.map((r) => ({
        id: r.id,
        variant_id: r.id,
        sku_id: r.sku_id,
        sku: r.sku,
        product_id: r.product_id,
        product_name: r.product_name,
        quantity: r.quantity,
        supplier_quantity: r.supplier_quantity,
        in_stock: r.quantity > 0 || (r.supplier_quantity ?? 0) > 0,
        created_at: r.created_at,
      })),
      next_cursor,
    });
  } catch {
    return apiError(503, "unavailable", "Inventory could not be read just now.");
  }
}

export const GET = withUsageLog(handleGET as (req: Request, ctx: unknown) => Promise<Response>);
