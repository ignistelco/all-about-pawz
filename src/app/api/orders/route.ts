// GET /api/orders — orders in the key's tenant. A seller-scoped key sees
// only its attributed orders (seller_orders); a tenant-wide key sees all.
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
  total_amount: string | null;
  status: string | null;
  fulfillment_status: string | null;
  tracking_number: string | null;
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
      `SELECT o.id,
              o.total_amount,
              o.status,
              o.fulfillment_status,
              o.tracking_number,
              o.created_at
         FROM public.commerce_orders o
        WHERE o.tenant_id = $1
          AND ($2::uuid IS NULL OR EXISTS (
                SELECT 1 FROM public.seller_orders so
                 WHERE so.order_id::text = o.id AND so.seller_id = $2))
          AND ($3::timestamptz IS NULL OR (o.created_at, o.id) < ($3::timestamptz, $4::uuid))
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT $5`,
      [scope.tenantId, scope.sellerId, cur?.createdAt ?? null, cur?.id ?? null, limit + 1],
    );
    const data = rows.map((r) => ({
      id: r.id,
      total_amount: r.total_amount,
      currency: "USD",
      status: r.status,
      fulfillment_status: r.fulfillment_status,
      tracking_number: r.tracking_number,
      created_at: r.created_at,
    }));
    return listResponse(data, limit);
  } catch {
    return apiError(503, "unavailable", "Orders could not be read just now.");
  }
}

export const GET = withUsageLog(handleGET as (req: Request, ctx: unknown) => Promise<Response>);
