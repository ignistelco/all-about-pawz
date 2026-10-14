import { NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/promotions — the promotions record as it exists:
// commerce_promotions carries NO seller stamp (no seller_id column,
// no metadata — verified against the live schema), so every row is a
// tenant/platform campaign and `mine` is honestly false. Promotion
// creation stays in the catalog product workflow (one promotions
// system); when the generator stamps a seller onto a promotion, this
// route can split mine/platform without a shape change.
export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant } = sc.ctx;

    const out = await withPg(async (c) => {
      const res = await c.query(
        `SELECT id, name, code, promotion_type, value, minimum_subtotal,
                maximum_discount, start_at, end_at, usage_limit, usage_count,
                active, is_automatic,
                false AS mine
           FROM public.commerce_promotions
          WHERE tenant_id = $1
          ORDER BY start_at DESC NULLS LAST, name ASC
          LIMIT 100`,
        [tenant],
      );
      return { promotions: res.rows };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load promotions" },
      { status: 500 },
    );
  }
}
