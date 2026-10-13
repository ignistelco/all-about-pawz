import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";

// ============================================================================
// GET /api/employee/products?q= — catalog search for the Recommend Products
// control (SA-130). Tenant-scoped, active items only, name/SKU match.
// Returns identity only (id, name, sku) — pricing lives in price lists and
// a recommendation never quotes a price.
// ============================================================================
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const q = String(searchParams.get("q") || "").trim();
  if (q.length < 2) return NextResponse.json({ items: [] });
  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const r = await client.query(
        `SELECT id::text AS id, name, sku
           FROM public.commerce_catalog_items
          WHERE tenant_id = $1 AND active = true
            AND (name ILIKE $2 OR sku ILIKE $2)
          ORDER BY name ASC
          LIMIT 10`,
        [tenant, `%${q}%`],
      );
      return NextResponse.json({ items: r.rows });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/products]", e.message);
    return NextResponse.json({ error: e.message || "Search failed" }, { status: 500 });
  }
}
