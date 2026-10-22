import "server-only"

// ---------------------------------------------------------------------------
// build-snapshot — the BUILD-TIME catalog snapshot reader (bounded build
// pass, 2026-10-22). The prebuild step (scripts/build-catalog-snapshot.mjs,
// wired into the build command) loads the whole catalog dataset the
// category prerender needs in 9 constant statements and writes it to
// .build-snapshot/catalog-snapshot.json. While static generation runs,
// the data layer slices pages from this module in memory — zero database
// statements per page, in every build worker (the filesystem is the
// cross-worker channel; per-process caches and per-page unstable_cache
// keys could never span the fan-out).
//
// GATE: active ONLY when AAP_BUILD_SNAPSHOT=1 (set by the build command
// around `next build`, never a runtime env) AND the process is not a
// production/dev server phase. Runtime behavior is untouched: ISR
// revalidation, event busts and on-demand renders take the live path.
//
// FAILURE DOCTRINE: if the gate is on and the snapshot is missing or
// malformed, loadBuildSnapshot THROWS — the build fails loud rather
// than silently un-prerendering the category set, baking empty pages,
// or falling back to the per-page fan-out that killed two builds.
// ---------------------------------------------------------------------------

import { readFileSync } from "node:fs"
import path from "node:path"
import { soldByAttribution, type SoldByAttribution } from "@/lib/shop/types"
import type { EntGridFilters, EntGridItem, EntGridResult } from "@/lib/enterprise/catalog"
import type { NodeFacetSection } from "@/lib/shop/taxonomy-db"

export function buildSnapshotActive(): boolean {
  if (process.env.AAP_BUILD_SNAPSHOT !== "1") return false
  const phase = process.env.NEXT_PHASE
  if (phase === "phase-production-server" || phase === "phase-development-server") return false
  return true
}

// ----------------------------- Snapshot shape ------------------------------

export type SnapshotNodeRow = {
  id: string
  parent_id: string | null
  node_type: string
  name: string
  display_name: string | null
  slug: string
  depth: number
  sort_order: number
  hero_image_url: string | null
  path: string | null
}

export type SnapshotItem = {
  id: string
  slug: string
  name: string
  brand: string | null
  short_description: string | null
  created_at: string | null
  price: number
  compare_at: number | null
  in_stock: boolean
  is_new: boolean
  is_best_seller: boolean
  is_salon_favorite: boolean
  taxonomy_node_ids: string[]
}

type SnapshotFacetRow = {
  node_id: string
  query_param: string
  filter: string
  sort_order: number
  is_searchable: boolean | null
  is_expanded_default: boolean | null
  allowed_values: { value: string; slug: string }[] | null
}

export type CatalogSnapshot = {
  version: number
  generatedAt: string
  tenant: string
  nodes: SnapshotNodeRow[]
  allNodes: { id: string; parent_id: string | null; path: string | null; depth: number }[]
  nodeCounts: [string, number][]
  items: SnapshotItem[]
  media: Record<string, string>
  reviews: Record<string, { n: number; avg: number | null }>
  facetSpec: SnapshotFacetRow[]
  soldBy: Record<string, { displayName: string; slug: string }[]>
  imageDims: Record<string, { width: number; height: number }>
}

let snapshotCache: CatalogSnapshot | null = null
let derivedCache: {
  children: Map<string, string[]>
  counts: Map<string, number>
  itemsByNode: Map<string, SnapshotItem[]>
} | null = null

export function loadBuildSnapshot(): CatalogSnapshot {
  if (snapshotCache) return snapshotCache
  const file = path.join(process.cwd(), ".build-snapshot", "catalog-snapshot.json")
  let raw: string
  try {
    raw = readFileSync(file, "utf8")
  } catch (e) {
    throw new Error(
      `[build-snapshot] AAP_BUILD_SNAPSHOT=1 but the catalog snapshot is unreadable at ${file} — ` +
        `scripts/build-catalog-snapshot.mjs must run before next build. (${e instanceof Error ? e.message : String(e)})`,
    )
  }
  let parsed: CatalogSnapshot
  try {
    parsed = JSON.parse(raw) as CatalogSnapshot
  } catch (e) {
    throw new Error(
      `[build-snapshot] catalog snapshot at ${file} is not valid JSON — failing the build loud. (${e instanceof Error ? e.message : String(e)})`,
    )
  }
  if (
    parsed.version !== 1 ||
    !Array.isArray(parsed.nodes) ||
    !Array.isArray(parsed.allNodes) ||
    !Array.isArray(parsed.items) ||
    !Array.isArray(parsed.facetSpec) ||
    !Array.isArray(parsed.nodeCounts)
  ) {
    throw new Error(
      `[build-snapshot] catalog snapshot at ${file} is malformed (version/shape) — failing the build loud.`,
    )
  }
  snapshotCache = parsed
  return parsed
}

function derived(snap: CatalogSnapshot) {
  if (derivedCache) return derivedCache
  // Scope expansion map — mirrors enterprise loadScopeChildren exactly:
  // ALL taxonomy_nodes, no status filter.
  const children = new Map<string, string[]>()
  for (const n of snap.allNodes) {
    if (!n.parent_id) continue
    const arr = children.get(n.parent_id)
    if (arr) arr.push(n.id)
    else children.set(n.parent_id, [n.id])
  }
  const counts = new Map<string, number>(snap.nodeCounts)
  // Item membership index — the in-memory form of the grid's
  // `ci.metadata->'taxonomy_node_ids' ?| scope` predicate.
  const itemsByNode = new Map<string, SnapshotItem[]>()
  for (const it of snap.items) {
    for (const nid of it.taxonomy_node_ids) {
      const arr = itemsByNode.get(nid)
      if (arr) arr.push(it)
      else itemsByNode.set(nid, [it])
    }
  }
  derivedCache = { children, counts, itemsByNode }
  return derivedCache
}

/** Per-node counts from the snapshot (fetchNodeCountsShared's shape). */
export function snapshotNodeCounts(): Map<string, number> {
  return derived(loadBuildSnapshot()).counts
}

/** Root ids + all descendants — mirrors enterprise expandScopeIds. */
function expandScope(snap: CatalogSnapshot, rootIds: string[]): Set<string> {
  const { children } = derived(snap)
  const out = new Set<string>(rootIds)
  const stack = [...rootIds]
  while (stack.length) {
    const cur = stack.pop()!
    for (const c of children.get(cur) ?? []) {
      if (!out.has(c)) {
        out.add(c)
        stack.push(c)
      }
    }
  }
  return out
}

// The grid's slug dedupe: ROW_NUMBER() OVER (PARTITION BY slug ORDER BY
// price ASC NULLS LAST, created_at DESC) — created_at DESC in Postgres
// defaults to NULLS FIRST. The winner per slug within the SCOPE-filtered
// set (the SQL applies the scope predicate before the partition).
function partitionWinner(a: SnapshotItem, b: SnapshotItem): SnapshotItem {
  if (a.price !== b.price) return a.price < b.price ? a : b
  if (a.created_at == null && b.created_at != null) return a
  if (a.created_at != null && b.created_at == null) return b
  if (a.created_at && b.created_at && a.created_at !== b.created_at) {
    return a.created_at > b.created_at ? a : b
  }
  return a
}

/** The scope's deduped `ranked` set, in memory. */
function rankedForScope(snap: CatalogSnapshot, rootIds: string[]): SnapshotItem[] {
  const { itemsByNode } = derived(snap)
  const scope = expandScope(snap, rootIds)
  const inScope = new Map<string, SnapshotItem>()
  for (const nid of scope) {
    for (const it of itemsByNode.get(nid) ?? []) {
      if (!inScope.has(it.id)) inScope.set(it.id, it)
    }
  }
  const bySlug = new Map<string, SnapshotItem>()
  for (const it of inScope.values()) {
    const cur = bySlug.get(it.slug)
    bySlug.set(it.slug, cur ? partitionWinner(cur, it) : it)
  }
  return [...bySlug.values()]
}

// GRID_SORT (enterprise/catalog.ts) as comparators. Grid sorts state
// `created_at DESC NULLS LAST` explicitly.
function cmpCreatedDescNullsLast(a: SnapshotItem, b: SnapshotItem): number {
  if (a.created_at == null && b.created_at == null) return 0
  if (a.created_at == null) return 1
  if (b.created_at == null) return -1
  return a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0
}

const GRID_COMPARATORS: Record<string, (a: SnapshotItem, b: SnapshotItem) => number> = {
  "best-selling": (a, b) =>
    Number(b.is_best_seller) - Number(a.is_best_seller) ||
    cmpCreatedDescNullsLast(a, b) ||
    a.price - b.price,
  newest: (a, b) => cmpCreatedDescNullsLast(a, b),
  "price-asc": (a, b) => a.price - b.price,
  "price-desc": (a, b) => b.price - a.price,
  "top-rated": (a, b) =>
    Number(b.is_best_seller) - Number(a.is_best_seller) || cmpCreatedDescNullsLast(a, b),
}

function toEntGridItem(snap: CatalogSnapshot, it: SnapshotItem): EntGridItem {
  const priceCents = Math.round(it.price * 100)
  const compareCents = it.compare_at != null ? Math.round(it.compare_at * 100) : null
  const rev = snap.reviews[it.id]
  return {
    id: it.id,
    slug: it.slug,
    name: it.name,
    brand: it.brand,
    image: snap.media[it.id] ?? null,
    shortDescription: it.short_description,
    priceCents,
    compareAtPriceCents: compareCents,
    isOnSale: compareCents != null && compareCents > priceCents,
    isNew: it.is_new,
    isBestseller: it.is_best_seller,
    isSalonFavorite: it.is_salon_favorite,
    inStock: it.in_stock !== false,
    createdAt: it.created_at ? new Date(it.created_at).toISOString() : null,
    ratingAvg: rev?.avg != null ? Math.round(rev.avg * 10) / 10 : null,
    ratingCount: rev?.n ?? 0,
  }
}

/** queryEnterpriseTaxProducts, sliced from the snapshot. Callers must
 *  gate on gridFiltersAreEmpty — the snapshot reproduces the UNFILTERED
 *  grid (the only shape static generation ever requests); filtered
 *  calls keep the live path. */
export function snapshotGridResult(opts: {
  nodeIds: string[]
  sort?: string
  page?: number
  perPage?: number
}): EntGridResult {
  const snap = loadBuildSnapshot()
  const perPage = Math.max(1, Math.min(48, opts.perPage ?? 48))
  const page = Math.max(1, opts.page ?? 1)
  const sort = opts.sort && GRID_COMPARATORS[opts.sort] ? opts.sort : "best-selling"
  const ranked = rankedForScope(snap, opts.nodeIds)
  const total = ranked.length
  const sorted = [...ranked].sort(GRID_COMPARATORS[sort])
  const offset = (page - 1) * perPage
  const items = sorted.slice(offset, offset + perPage).map((it) => toEntGridItem(snap, it))
  return { items, total, page, pages: Math.max(1, Math.ceil(total / perPage)) }
}

/** queryEnterpriseFacetRows, sliced from the snapshot (the scope's
 *  deduped ranked set, SQL's LIMIT 20000 preserved). */
export function snapshotFacetRows(nodeIds: string[]): {
  brand: string | null
  priceCents: number
  inStock: boolean
}[] {
  const snap = loadBuildSnapshot()
  return rankedForScope(snap, nodeIds)
    .slice(0, 20000)
    .map((it) => ({
      brand: it.brand || null,
      priceCents: Math.round(it.price * 100),
      inStock: it.in_stock !== false,
    }))
}

/** True when gridFilterWhere (enterprise/catalog.ts) would emit NO
 *  clause for these filters — i.e. the live query is the unfiltered
 *  grid the snapshot reproduces. Mirrors its conditions exactly
 *  (legacy price buckets emit no clause in the enterprise builder;
 *  rating is not a grid clause at all). Facets are judged
 *  conservatively: any usable value keeps the live path. */
export function gridFiltersAreEmpty(filters: EntGridFilters | undefined): boolean {
  if (!filters) return true
  const BUCKETS = new Set(["under-10", "10-25", "25-50", "50-100", "over-100"])
  if (filters.priceBucket && BUCKETS.has(filters.priceBucket)) return false
  if (filters.minPrice != null || filters.maxPrice != null) return false
  if (filters.availability && filters.availability.length === 1) return false
  if (filters.q && filters.q.trim().length >= 2) return false
  if (filters.brands && filters.brands.length > 0) return false
  if (filters.facets) {
    for (const values of Object.values(filters.facets)) {
      if (!Array.isArray(values)) continue
      const clean = values.map((v) => String(v).toLowerCase().slice(0, 80)).filter(Boolean)
      if (clean.length > 0) return false
    }
  }
  return true
}

// ----------------------- Node facet sections -------------------------------

const GENERIC_ATTR_SLUGS = new Set(["brand", "price", "customer-rating"])

/** fetchNodeFacetSections' row shaping, over snapshot rows. */
function shapeFacetSections(rows: SnapshotFacetRow[]): NodeFacetSection[] {
  const sections: NodeFacetSection[] = []
  for (const r of rows) {
    if (GENERIC_ATTR_SLUGS.has(r.query_param)) continue
    const options = (r.allowed_values ?? [])
      .filter((v) => v.slug && v.value)
      .map((v) => ({ value: v.slug, label: v.value }))
    if (options.length === 0) continue
    sections.push({
      key: r.query_param,
      label: r.filter,
      options,
      searchable: r.is_searchable ?? false,
      collapsible: options.length > 6,
      defaultVisible: r.is_expanded_default ? options.length : 6,
    })
  }
  return sections
}

/** getNodeFacetSections, sliced from the snapshot — the node's own
 *  spec, else the ancestor walk (path-prefix ancestors by depth DESC,
 *  mirroring the SQL over taxonomy_nodes with no status filter). */
export function snapshotFacetSections(rootId: string): NodeFacetSection[] {
  const snap = loadBuildSnapshot()
  const own = shapeFacetSections(snap.facetSpec.filter((r) => r.node_id === rootId))
  if (own.length > 0) return own
  const root = snap.allNodes.find((n) => n.id === rootId)
  if (!root || root.path == null) return []
  const ancestors = snap.allNodes
    .filter(
      (a) =>
        a.path != null &&
        a.depth < root.depth &&
        (root.path === a.path || root.path!.startsWith(a.path + "/")),
    )
    .sort((a, b) => b.depth - a.depth)
  for (const a of ancestors) {
    const sections = shapeFacetSections(snap.facetSpec.filter((r) => r.node_id === a.id))
    if (sections.length > 0) return sections
  }
  return []
}

// ----------------------- Sold-by + image dims ------------------------------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** loadSoldByForItems, sliced from the snapshot (same id filtering and
 *  house-default semantics: absence from the map = Pawz Shop). */
export function snapshotSoldBy(itemIds: string[]): Map<string, SoldByAttribution> {
  const snap = loadBuildSnapshot()
  const out = new Map<string, SoldByAttribution>()
  const ids = [...new Set(itemIds.filter((id) => id && UUID_RE.test(id)))]
  for (const id of ids) {
    const sellers = snap.soldBy[id]
    if (sellers && sellers.length > 0) out.set(id, soldByAttribution(sellers))
  }
  return out
}

/** readDims, sliced from the snapshot (rows with measured dims only —
 *  the live query filters width IS NOT NULL, as does the snapshot). */
export function snapshotImageDims(urls: string[]): Map<string, { width: number; height: number }> {
  const snap = loadBuildSnapshot()
  const out = new Map<string, { width: number; height: number }>()
  for (const u of urls) {
    const d = snap.imageDims[u]
    if (d && d.width && d.height) out.set(u, d)
  }
  return out
}
