// GET /api/orders — orders in the key's tenant. A seller-scoped key sees
// only its attributed orders (seller_orders); a tenant-wide key sees all.
// Reads go through the service-role REST API: commerce_orders is owned by
// another role and RLS-walled from the pg pool role.
import {
  apiError,
  decodeCursor,
  listResponse,
  pageParams,
  requireApiKey,
  sbSelect,
} from "@/lib/partner-api";

export const dynamic = "force-dynamic";

type OrderRow = {
  id: string;
  total_amount: string | null;
  status: string | null;
  fulfillment_status: string | null;
  tracking_number: string | null;
  created_at: string;
};

export async function GET(req: Request) {
  const auth = await requireApiKey(req);
  if ("error" in auth) return auth.error;
  const { scope } = auth;
  const { limit, cursor } = pageParams(req);
  const cur = decodeCursor(cursor);

  try {
    const params: Record<string, string> = {
      select: "id,total_amount,status,fulfillment_status,tracking_number,created_at",
      tenant_id: `eq.${scope.tenantId}`,
      order: "created_at.desc,id.desc",
      limit: String(limit + 1),
    };
    if (scope.sellerId) {
      const attributed = await sbSelect<{ order_id: string }>("seller_orders", {
        select: "order_id",
        tenant_id: `eq.${scope.tenantId}`,
        seller_id: `eq.${scope.sellerId}`,
        limit: "1000",
      });
      const ids = attributed.map((r) => r.order_id);
      if (!ids.length) return listResponse([], limit);
      params.id = `in.(${ids.join(",")})`;
    }
    if (cur) {
      params.or = `(created_at.lt.${cur.createdAt},and(created_at.eq.${cur.createdAt},id.lt.${cur.id}))`;
    }
    const rows = await sbSelect<OrderRow>("commerce_orders", params);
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
