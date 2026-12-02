import { NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/admin/modules";
import { getUnifiedMarketTree } from "@/lib/shop/market-data";

export const dynamic = "force-dynamic";

// Admin category rail — the SAME unified tree the marketing shop renders,
// so the admin panel filters by the exact categories the storefront shows.
export async function GET() {
  const gate = await requireModuleApi("products_services", "read");
  if (gate) return gate;
  const nodes = await getUnifiedMarketTree();
  return NextResponse.json({ nodes });
}
