import { NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { featureFlagsForAudience } from "@/lib/admin/feature-flags";

export const dynamic = "force-dynamic";

// GET /api/seller/flags — K5 · Feature Flags, the SELLER PORTAL consumer.
// The admin desk records per-tenant flags in platform_feature_flags
// (audience 'seller'); until this route existed nothing in the seller
// portal ever read them — a seller flag could be set and change
// nothing (census K5). This endpoint resolves the tenant's seller
// flags (the tenant's 'global' rows fall back per key — the tree's
// "Global features → all four portals" leaf rides the same read) and
// serves them to any seller surface; the portal shell also carries
// the same map in its bootstrap payload (GET /api/seller/shell).
// Absence reads OFF: a key an admin never recorded is simply absent.
export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant } = sc.ctx;

    const flags = await withPg(async (c) => featureFlagsForAudience(c, tenant, "seller"));
    if (!flags) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json({ audience: "seller", flags });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load feature flags" },
      { status: 500 },
    );
  }
}
