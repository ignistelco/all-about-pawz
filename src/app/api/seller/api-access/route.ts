import { NextResponse } from "next/server";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { sellerTypeAllowsModule } from "@/lib/sellers/nav";

export const dynamic = "force-dynamic";

// GET /api/seller/api-access — the seller's API access position.
// API access is a seller-TYPE entitlement (Sunny's ruling, 2026-10-14):
// manufacturer_brand and supplier sellers integrate through the API;
// reseller and drop_shipper sellers manage their catalog by CSV upload
// instead. Enforcement is HERE, at the route — a seller whose type
// doesn't carry API access is refused, whatever the nav shows.
//
// The credential layer is settled by the same ruling: there is no
// self-serve key issuance or rotation — credentials for entitled types
// (manufacturer_brand, supplier) are issued by the platform team, and
// this route reports that provisioning state. It never issues a key.
export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { seller } = sc.ctx;
    const sellerType = String(
      (seller as Record<string, unknown>).seller_type || "",
    );

    if (!sellerTypeAllowsModule(sellerType, "api_access")) {
      return NextResponse.json(
        {
          error:
            "API access isn't available for your account type. Manufacturer and supplier accounts integrate through the API; reseller and drop shipper accounts manage their catalog with CSV upload (Catalog → Imports).",
          allowed: false,
          sellerType,
        },
        { status: 403 },
      );
    }

    return NextResponse.json({
      allowed: true,
      sellerType,
      provisioning: "platform_issued",
      keys: [],
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load API access" },
      { status: 500 },
    );
  }
}
