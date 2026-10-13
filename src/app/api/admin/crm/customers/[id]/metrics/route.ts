import { NextRequest, NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/admin/modules";
import { getCustomerIntelligence } from "@/lib/admin/customer-metrics";
import { scoreLifecycle } from "@/lib/admin/lifecycle-scoring";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/crm/customers/[id]/metrics
// Full customer intelligence: metrics (1.6), behavioral (1.9), operational (1.10),
// marketing segments (1.11), service profile (1.20), lifecycle score (1.7/1.8).
export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const gate = await requireModuleApi("customers", "read");
  if (gate) return gate;
  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ error: "customer id required" }, { status: 400 });

  try {
    const [intelligence, lifecycle] = await Promise.all([
      getCustomerIntelligence(id),
      scoreLifecycle(id),
    ]);
    return NextResponse.json({ data: { ...intelligence, lifecycle } });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to compute metrics" }, { status: 500 });
  }
}
