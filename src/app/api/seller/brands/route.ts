import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";
import {
  AUTHORIZATION_TYPES,
  declareBrandAuthorization,
  resolveRegistryBrand,
} from "@/lib/sellers/brand-gate";

export const dynamic = "force-dynamic";

// GET /api/seller/brands — the seller's brand position from the real
// stores: brands they own (brands.owner_seller_id), their brand
// authorizations (seller_brand_authorizations joined to brand names),
// and the brand names carried on their own listings.
export async function GET() {
  const denied = await sellerSectionGuard("brands");
  if (denied) return denied;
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

// POST /api/seller/brands — declare a brand for verification. The brand
// must exist in the platform registry (brands) — an authorization row
// keys to a registry brand; a brand that isn't registered yet is
// declared in the onboarding packet, and registering it is the admin
// brand-registry module's side of the contract. The declaration lands
// in seller_brand_authorizations as 'pending'; the platform's decision
// (approve/reject, stamped back on the row by the admin side) is what
// the seller reads on their brands surfaces, and only an approved,
// in-window authorization opens listing under that brand (the gate
// the listing writers enforce).
export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("brands");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId, seller } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const brandName = typeof body.brand_name === "string" ? body.brand_name.trim() : "";
    const brandId = typeof body.brand_id === "string" ? body.brand_id.trim() : "";
    const authorizationType =
      typeof body.authorization_type === "string" ? body.authorization_type.trim() : "";
    const evidenceUrl = typeof body.evidence_url === "string" ? body.evidence_url.trim() : "";
    if (!brandName && !brandId) {
      return NextResponse.json({ error: "brand_name or brand_id is required" }, { status: 400 });
    }
    if (authorizationType && !(AUTHORIZATION_TYPES as readonly string[]).includes(authorizationType)) {
      return NextResponse.json({ error: "Unknown authorization_type" }, { status: 400 });
    }

    const out = await withPg(async (c) => {
      let brand = brandId
        ? await c
            .query(
              `SELECT id, name, slug, owner_seller_id, status FROM public.brands
                WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
              [tenant, brandId],
            )
            .then((r) => r.rows[0] ?? null)
        : await resolveRegistryBrand(c, tenant, brandName);
      if (!brand) return { notRegistered: true as const };

      const result = await declareBrandAuthorization(c, {
        sellerId,
        sellerType: (seller as Record<string, unknown>).seller_type as string,
        brand,
        authorizationType: authorizationType || null,
        evidenceUrl: evidenceUrl || null,
      });

      if (result.outcome === "created") {
        await writeSellerAudit(c, {
          tenantId: tenant,
          sellerId,
          actorType: "seller",
          action: "brand.authorization_requested",
          entityType: "seller_brand_authorization",
          entityId: String(result.authorization.id),
          afterState: { brand_id: brand.id, brand_name: brand.name, via: "portal" },
          ipAddress: requestIp(req),
        });
      }
      return { brand, ...result };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    if ("notRegistered" in out) {
      return NextResponse.json(
        {
          error:
            "That brand isn't in the platform registry yet. Brands are registered by the platform team — declare it in your onboarding packet and it will be registered and verified from there.",
        },
        { status: 422 },
      );
    }
    return NextResponse.json(
      { ok: true, outcome: out.outcome, authorization: out.authorization, brand: out.brand },
      { status: out.outcome === "created" ? 201 : 200 },
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to declare brand" },
      { status: 500 },
    );
  }
}
