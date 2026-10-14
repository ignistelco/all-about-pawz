import { NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/promotions — promotions the seller can see: their OWN
// promotions (commerce_promotions stamped with their seller id in
// metadata) plus the tenant's platform-wide promotions (no seller stamp),
// flagged so the surface can tell them apart. Creation stays in the
// catalog product workflow — per the platform's one-promotions-system
// design, the generator lives on the product, not in a second console.
export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const res = await c.query(
        `SELECT id, name, code, status, starts_at, ends_at, metadata,
                (metadata->>'seller_id' = $2) AS mine
           FROM public.commerce_promotions
          WHERE tenant_id = $1
            AND (metadata->>'seller_id' = $2 OR metadata->>'seller_id' IS NULL)
          ORDER BY created_at DESC
          LIMIT 100`,
        [tenant, sellerId],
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
