import { NextResponse } from "next/server"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { sellerSectionGuard } from "@/lib/sellers/api-context"

export const dynamic = "force-dynamic"

// GET /api/seller/taxonomy — the PUBLISHED shop taxonomy tree
// (public.taxonomy_nodes, status 'published' — the exact node set the
// public shop renders its category scopes from). The listing create
// and edit forms pick from this list and stamp the chosen node onto
// the item (metadata.taxonomy_node_ids), which is the predicate the
// /shop category grids scope by: a listing with no node is on the
// seller's own shop page but in NO shop category. Before this route
// the forms collected no category at all, so a seller could publish
// a product that no category page would ever render.
export async function GET() {
  const denied = await sellerSectionGuard("catalog")
  if (denied) return denied
  try {
    const out = await withPg(async (c) => {
      const { rows } = await c.query(
        `SELECT id::text AS id, parent_id::text AS parent_id, name, slug, path, depth
           FROM public.taxonomy_nodes
          WHERE tenant_id = $1 AND status = 'published'
          ORDER BY path ASC, sort_order ASC, name ASC`,
        [TENANT_ID()],
      )
      return rows
    })
    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    }
    return NextResponse.json({ nodes: out })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load categories" },
      { status: 500 },
    )
  }
}
