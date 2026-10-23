// ---------------------------------------------------------------------------
// Seller taxonomy access — taxonomy_nodes is the ONE category system.
// The seller picker and the publish validators read the published tree for
// the shop tenant from here, so what a seller can choose is exactly what
// the public shop renders (src/lib/shop/taxonomy-db.ts reads the same
// store). No second category list exists on the seller side.
// ---------------------------------------------------------------------------

import { TENANT_ID } from "@/lib/crm/enterprise"

export type SellerTaxonomyNode = {
  id: string
  parentId: string | null
  name: string
  slug: string
  depth: number
  path: string | null
  nodeType: string
}

type PgClient = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>
}

/** The full published taxonomy tree (flat, parent-linked) for pickers. */
export async function listPublishedTaxonomy(
  c: PgClient,
): Promise<SellerTaxonomyNode[]> {
  const { rows } = await c.query(
    `SELECT id, parent_id, COALESCE(display_name, name) AS name, slug,
            depth, path, node_type
       FROM public.taxonomy_nodes
      WHERE tenant_id = $1 AND status = 'published'
      ORDER BY depth ASC, sort_order ASC, name ASC`,
    [TENANT_ID()],
  )
  return rows.map((r: any) => ({
    id: String(r.id),
    parentId: r.parent_id ? String(r.parent_id) : null,
    name: String(r.name || r.slug || ""),
    slug: String(r.slug || ""),
    depth: Number(r.depth || 0),
    path: r.path ? String(r.path) : null,
    nodeType: String(r.node_type || ""),
  }))
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Validate a publish payload's category selection: every id must be a
 * published taxonomy node of this tenant. Returns the cleaned id list,
 * or null when any id is not a real node (the publish must fail loudly —
 * a product filed under a category that does not exist never reaches a
 * shop category page).
 */
export async function validateTaxonomyNodeIds(
  c: PgClient,
  ids: unknown,
): Promise<string[] | null> {
  if (!Array.isArray(ids)) return null
  const clean = [
    ...new Set(
      ids.filter(
        (x): x is string => typeof x === "string" && UUID_RE.test(x),
      ),
    ),
  ]
  if (clean.length !== ids.length) return null
  if (clean.length === 0) return []
  const { rows } = await c.query(
    `SELECT id FROM public.taxonomy_nodes
      WHERE tenant_id = $1 AND status = 'published' AND id = ANY($2::uuid[])`,
    [TENANT_ID(), clean],
  )
  if (rows.length !== clean.length) return null
  return clean
}
