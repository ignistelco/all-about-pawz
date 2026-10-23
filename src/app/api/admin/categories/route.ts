import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { revalidateShop } from "@/lib/admin/revalidate-shop"
import { withPg } from "@/lib/crm/enterprise"

// ============================================================================
// /api/admin/categories — admin-gated CRUD for the ONE category store:
// taxonomy_nodes (BL-13 twin-store consolidation).
//
// This route used to CRUD pet_product_categories — the parallel category
// universe the census names: an operator could edit it and change nothing
// on the storefront. It now reads and writes taxonomy_nodes, the canonical
// tree the storefront, seller catalog, and shop resolvers all read
// (436+ nodes; /api/admin/catalog/categories is its read/gate face).
// pet_product_categories has no writer or admin reader left here; its
// remaining shop-nav readers are keyed to its numeric id space and are
// retired with that nav layer, not here.
//
//   GET   every node for the tenant (parent-first, sort_order, name).
//   POST  create a node; path + depth derive from the parent, in the
//         tree's own convention (child path = parent path + '/' + slug).
// ============================================================================

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const NODE_TYPES = ["animal", "department", "category", "subcategory"] as const
const STATUSES = ["published", "draft", "archived"] as const

function slugify(s: string): string {
  return (s || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

const NODE_COLS = `id::text AS id, parent_id::text AS parent_id,
  name, display_name, slug, node_type, status,
  sort_order, is_featured, is_gated, hero_image_url,
  product_count, depth, path, animal_id::text AS animal_id`

export async function GET(_req: NextRequest) {
  const gate = await requireModuleApi("products_services", "read")
  if (gate) return gate
  const tenant = resolveTenantId(_req)

  const out = await withPg(async (c) => {
    const { rows } = await c.query(
      `SELECT ${NODE_COLS} FROM public.taxonomy_nodes
        WHERE tenant_id = $1
        ORDER BY (parent_id IS NULL) DESC, sort_order ASC NULLS LAST, name ASC`,
      [tenant],
    )
    return rows
  })
  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  return NextResponse.json({ categories: out })
}

export async function POST(req: NextRequest) {
  const gate = await requireModuleApi("products_services", "write")
  if (gate) return gate
  const tenant = resolveTenantId(req)

  let body: Record<string, any>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const name = typeof body.name === "string" ? body.name.trim() : ""
  const slug = slugify(typeof body.slug === "string" && body.slug ? body.slug : name)
  if (!name || !slug) {
    return NextResponse.json({ error: "name (or slug) is required" }, { status: 400 })
  }
  const nodeType = NODE_TYPES.includes(body.node_type) ? body.node_type : "category"
  const status = STATUSES.includes(body.status) ? body.status : "draft"
  const parentId =
    typeof body.parent_id === "string" && body.parent_id ? body.parent_id : null

  const out = await withPg(async (c) => {
    let parent: { path: string; depth: number; animal_id: string | null } | null = null
    if (parentId) {
      const { rows } = await c.query(
        `SELECT path, depth, animal_id::text AS animal_id FROM public.taxonomy_nodes
          WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
        [tenant, parentId],
      )
      if (!rows[0]) return { error: "Parent category not found", status: 400 as const }
      parent = rows[0]
    }
    const path = parent ? `${parent.path}/${slug}` : `/shop/${slug}`
    const depth = parent ? Number(parent.depth) + 1 : 1
    const animalId = nodeType === "animal" ? null : (parent?.animal_id ?? null)
    const { rows } = await c.query(
      `INSERT INTO public.taxonomy_nodes
         (tenant_id, parent_id, animal_id, node_type, name, display_name, slug,
          path, depth, sort_order, is_featured, is_gated, hero_image_url, status)
       VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $10, $11, false, $12, $13)
       RETURNING ${NODE_COLS}`,
      [
        tenant, parentId, animalId, nodeType, name,
        typeof body.display_name === "string" && body.display_name ? body.display_name : name,
        slug, path, depth, Number(body.sort_order ?? 0),
        !!body.is_featured, body.hero_image_url ?? body.hero_image ?? null, status,
      ],
    )
    return { category: rows[0] }
  })
  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status })
  revalidateShop()
  return NextResponse.json(out)
}
