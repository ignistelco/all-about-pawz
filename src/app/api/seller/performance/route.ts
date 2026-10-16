import { NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/performance — the seller's KPI record (data graph I2):
// the tenant's KPI definitions (name, target, threshold, unit) and this
// seller's snapshots over time. Standing is NOT stored here — the
// performance surfaces derive it from these snapshots plus the seller's
// real violation record (see /api/seller/governance), never from a
// hardcoded label.
export async function GET() {
  const denied = await sellerSectionGuard("performance");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const [definitionsRes, snapshots] = await Promise.all([
        c.query(
          `SELECT key, name, description, target, threshold, unit
             FROM public.seller_kpi_definitions
            WHERE tenant_id = $1
            ORDER BY key ASC`,
          [tenant],
        ),
        scopedRows(c, "seller_kpi_snapshots", sellerId, "snapshot_date DESC"),
      ]);
      return { definitions: definitionsRes.rows, snapshots };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load performance" },
      { status: 500 },
    );
  }
}
