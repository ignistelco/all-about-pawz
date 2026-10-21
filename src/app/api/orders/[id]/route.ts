// GET /api/orders/{id} — one order with its lines, inside the key's scope.
// Service-role REST reads (see the list route for why).
import { apiError, requireApiKey, sbSelect } from "@/lib/partner-api";

export const dynamic = "force-dynamic";

type OrderRow = {
  id: string;
  total_amount: string | null;
  status: string | null;
  fulfillment_status: string | null;
  tracking_number: string | null;
  shipping_address: unknown;
  created_at: string;
};

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiKey(req);
  if ("error" in auth) return auth.error;
  const { scope } = auth;
  const { id } = await params;

  try {
    const rows = await sbSelect<OrderRow>("commerce_orders", {
      select:
        "id,total_amount,status,fulfillment_status,tracking_number,shipping_address,created_at",
      id: `eq.${id}`,
      tenant_id: `eq.${scope.tenantId}`,
      limit: "1",
    });
    const o = rows[0];
    if (!o) return apiError(404, "not_found", "No order with that id exists on this account.");

    if (scope.sellerId) {
      const attributed = await sbSelect<{ order_id: string }>("seller_orders", {
        select: "order_id",
        order_id: `eq.${o.id}`,
        seller_id: `eq.${scope.sellerId}`,
        limit: "1",
      });
      if (!attributed.length)
        return apiError(404, "not_found", "No order with that id exists on this account.");
    }

    const items = await sbSelect<{
      id: string;
      product_id: string | null;
      name: string | null;
      quantity: number;
      unit_price: string | null;
    }>("commerce_order_items", {
      select: "id,product_id,name,quantity,unit_price",
      order_id: `eq.${o.id}`,
      order: "created_at.asc",
      limit: "500",
    });

    return Response.json({
      id: o.id,
      total_amount: o.total_amount,
      currency: "USD",
      status: o.status,
      fulfillment_status: o.fulfillment_status,
      tracking_number: o.tracking_number,
      shipping_address: o.shipping_address ?? null,
      created_at: o.created_at,
      items: items.map((i) => ({
        id: i.id,
        product_id: i.product_id,
        name: i.name,
        quantity: i.quantity,
        unit_price: i.unit_price,
        currency: "USD",
      })),
    });
  } catch {
    return apiError(503, "unavailable", "The order could not be read just now.");
  }
}
