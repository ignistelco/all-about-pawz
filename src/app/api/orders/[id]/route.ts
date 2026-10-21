// GET /api/orders/{id} — one order with its lines, inside the key's scope.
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
      total_amount: string | null;
      status: string | null;
      fulfillment_status: string | null;
      tracking_number: string | null;
      shipping_address: unknown;
      created_at: string;
    }>(
      `SELECT o.id,
              o.total_amount,
              o.status,
              o.fulfillment_status,
              o.tracking_number,
              o.shipping_address,
              o.created_at
         FROM public.commerce_orders o
        WHERE o.id::text = $1
          AND o.tenant_id = $2
          AND ($3::uuid IS NULL OR EXISTS (
                SELECT 1 FROM public.seller_orders so
                 WHERE so.order_id::text = o.id AND so.seller_id = $3))
        LIMIT 1`,
      [id, scope.tenantId, scope.sellerId],
    );
    const o = rows[0];
    if (!o) return apiError(404, "not_found", "No order with that id exists on this account.");

    const items = await pgQueryStrict<{
      id: string;
      product_id: string | null;
      name: string | null;
      quantity: number;
      unit_price: string | null;
    }>(
      `SELECT id, product_id, name, quantity, unit_price
         FROM public.commerce_order_items
        WHERE order_id = $1
        ORDER BY created_at`,
      [o.id],
    );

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

export const GET = withUsageLog(handleGET as (req: Request, ctx: unknown) => Promise<Response>);
