import { NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/brands — the seller's brand position from the real
// stores: brands they own (brands.owner_seller_id), their brand
// authorizations (seller_brand_authorizations joined to brand names),
// and the brand names carried on their own listings.
export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const [owned, auths, listingBrands] = await Promise.all([
        c.query(
          `SELECT id, name, slug, status, product_count, wholesale_confirmed, pricing_tier
             FROM public.brands
            WHERE tenant_id = $1 AND owner_seller_id = $2::uuid
            ORDER BY name`,
          [tenant, sellerId],
        ),
        c.query(
          `SELECT a.id, a.brand_id, a.authorization_type, a.evidence_url, a.status,
                  a.valid_from, a.valid_until, a.reviewed_at, a.created_at,
                  b.name AS brand_name
             FROM public.seller_brand_authorizations a
             LEFT JOIN public.brands b ON b.id = a.brand_id
            WHERE a.seller_id = $1::uuid
            ORDER BY a.created_at DESC
            LIMIT 100`,
          [sellerId],
        ),
        c.query(
          `SELECT DISTINCT brand
             FROM public.commerce_catalog_items
            WHERE tenant_id = $1 AND metadata->>'seller_id' = $2 AND brand IS NOT NULL AND brand <> ''
            ORDER BY brand`,
          [tenant, sellerId],
        ),
      ]);
      return {
        ownedBrands: owned.rows as Record<string, unknown>[],
        authorizations: auths.rows as Record<string, unknown>[],
        listingBrands: (listingBrands.rows as { brand: string }[]).map((r) => r.brand),
      };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load brands" },
      { status: 500 },
    );
  }
}
