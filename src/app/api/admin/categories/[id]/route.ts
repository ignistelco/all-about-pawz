import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { revalidateShop } from "@/lib/admin/revalidate-shop"
import { withPg } from "@/lib/crm/enterprise"

// ============================================================================
// /api/admin/categories/[id] — PATCH + DELETE over taxonomy_nodes
// (BL-13: the one category store; this route CRUD'd the retired
// pet_product_categories twin before the consolidation).
//
// PATCH: name/display_name, slug, parent, node_type, status, sort_order,
// is_featured, hero_image_url. A slug or parent change recomputes the
// node's path/depth and rewrites every descendant's path by prefix swap,
// so the tree's path convention (child = parent path + '/' + slug) holds
// for the whole subtree in one statement.
//
// DELETE is guarded the way the old route guarded its store: a node with
// children cannot be removed (409); a node still linked to catalog items
// or products is ARCHIVED (status='archived' — the tree's own retirement
// state) instead of deleted; an unlinked leaf is deleted outright.
// ============================================================================

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NODE_TYPES = ["animal", "department", "category", "subcategory"] as const
const STATUSES = ["published", "draft", "archived"] as const

const NODE_COLS = `id::text AS id, parent_id::text AS parent_id,
  name, display_name, slug, node_type, status,
  sort_order, is_featured, is_gated, hero_image_url,
  product_count, depth, path, animal_id::text AS animal_id`

function slugify(s: string): string {
  return (s || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireModuleApi("products_services", "write")
  if (gate) return gate
  const { id } = await ctx.params
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Invalid category id" }, { status: 400 })
  const tenant = resolveTenantId(req)

  let body: Record<string, any>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const out = await withPg(async (c) => {
    const cur = (
      await c.query(
        `SELECT ${NODE_COLS} FROM public.taxonomy_nodes WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
        [tenant, id],
      )
    ).rows[0]
    if (!cur) return { error: "Category not found", status: 404 as const }

    const sets: string[] = []
    const params: any[] = [tenant, id]
    const push = (col: string, v: unknown) => {
      params.push(v)
      sets.push(`${col} = $${params.length}`)
    }
    if (typeof body.name === "string" && body.name.trim()) {
      push("name", body.name.trim())
      // display_name follows name unless the caller sets it explicitly.
      if (typeof body.display_name !== "string") push("display_name", body.name.trim())
    }
    if (typeof body.display_name === "string" && body.display_name.trim()) {
      push("display_name", body.display_name.trim())
    }
    if (NODE_TYPES.includes(body.node_type)) push("node_type", body.node_type)
    if (STATUSES.includes(body.status)) push("status", body.status)
    if (body.sort_order !== undefined) push("sort_order", Number(body.sort_order ?? 0))
    if (body.is_featured !== undefined || body.featured_in_mega_menu !== undefined) {
      push("is_featured", !!(body.is_featured ?? body.featured_in_mega_menu))
    }
    if (body.hero_image_url !== undefined || body.hero_image !== undefined) {
      push("hero_image_url", body.hero_image_url ?? body.hero_image ?? null)
    }

    const nextSlug =
      typeof body.slug === "string" && body.slug ? slugify(body.slug) : cur.slug
    const parentChanged = "parent_id" in body
    const nextParentId = parentChanged
      ? typeof body.parent_id === "string" && body.parent_id
        ? body.parent_id
        : null
      : cur.parent_id

    if (nextSlug !== cur.slug || parentChanged) {
      let parent: { path: string; depth: number } | null = null
      if (nextParentId) {
        if (nextParentId === id) {
          return { error: "A category cannot be its own parent", status: 400 as const }
        }
        const { rows } = await c.query(
          `SELECT path, depth FROM public.taxonomy_nodes WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
          [tenant, nextParentId],
        )
        if (!rows[0]) return { error: "Parent category not found", status: 400 as const }
        parent = rows[0]
      }
      const nextPath = parent ? `${parent.path}/${nextSlug}` : `/shop/${nextSlug}`
      const nextDepth = parent ? Number(parent.depth) + 1 : 1
      push("slug", nextSlug)
      push("parent_id", nextParentId)
      push("path", nextPath)
      push("depth", nextDepth)
      // Descendants keep the convention: swap the old path prefix.
      await c.query(
        `UPDATE public.taxonomy_nodes
            SET path = $3 || substring(path from char_length($4) + 1),
                depth = depth + $5
          WHERE tenant_id = $1 AND path LIKE $4 || '/%'`,
        [tenant, id, nextPath, cur.path, nextDepth - Number(cur.depth)],
      )
    } else if (parentChanged) {
      push("parent_id", nextParentId)
    }

    if (!sets.length) return { category: cur }
    sets.push("updated_at = now()")
    const { rows } = await c.query(
      `UPDATE public.taxonomy_nodes SET ${sets.join(", ")}
        WHERE tenant_id = $1 AND id = $2::uuid
        RETURNING ${NODE_COLS}`,
      params,
    )
    return { category: rows[0] }
  })
  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status })
  revalidateShop()
  return NextResponse.json(out)
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireModuleApi("products_services", "write")
  if (gate) return gate
  const { id } = await ctx.params
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Invalid category id" }, { status: 400 })
  const tenant = resolveTenantId(_req)

  const out = await withPg(async (c) => {
    const cur = (
      await c.query(
        `SELECT id::text AS id FROM public.taxonomy_nodes WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
        [tenant, id],
      )
    ).rows[0]
    if (!cur) return { error: "Category not found", status: 404 as const }

    const children = (
      await c.query(
        `SELECT count(*)::int AS n FROM public.taxonomy_nodes WHERE tenant_id = $1 AND parent_id = $2::uuid`,
        [tenant, id],
      )
    ).rows[0]?.n ?? 0
    if (children > 0) {
      return {
        error: "Cannot delete a category that still has child categories. Remove or reassign them first.",
        status: 409 as const,
      }
    }

    const linked = (
      await c.query(
        `SELECT (SELECT count(*) FROM public.commerce_catalog_item_taxonomy WHERE tenant_id = $1 AND node_id = $2::uuid)
              + (SELECT count(*) FROM public.product_taxonomy_nodes WHERE taxonomy_node_id = $2::uuid) AS n`,
        [tenant, id],
      )
    ).rows[0]?.n ?? 0
    if (Number(linked) > 0) {
      // Linked nodes retire to the tree's archived state — the links and
      // the storefront's history stay intact, the node leaves the tree.
      await c.query(
        `UPDATE public.taxonomy_nodes SET status = 'archived', updated_at = now()
          WHERE tenant_id = $1 AND id = $2::uuid`,
        [tenant, id],
      )
      return { ok: true as const, archived: true }
    }

    await c.query(`DELETE FROM public.taxonomy_nodes WHERE tenant_id = $1 AND id = $2::uuid`, [tenant, id])
    return { ok: true as const, archived: false }
  })
  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status })
  revalidateShop()
  return NextResponse.json(out)
}
