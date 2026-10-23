// ---------------------------------------------------------------------------
// Shared client-side department tree — one fetch, memoized for the session.
// Used by the shop mega menu (and any department rail), so consumers share
// the exact same live taxonomy from /api/shop/categories — which serves
// taxonomy_nodes, the one category system (subtree product counts and
// canonical /shop paths included). The mega-menu presentation fields
// (featuredInMegaMenu, promoBlurb, heroImage, sortOrder) ride along when
// the taxonomy carries them; hero images come from the nodes today.
// ---------------------------------------------------------------------------

export type ShopDepartment = {
  /** taxonomy_nodes.id (uuid) — was the legacy pet_product_categories
   *  numeric id before /api/shop/categories moved to taxonomy_nodes. */
  id: string
  name: string
  slug: string
  productCount: number
  children: ShopDepartment[]
  /** Canonical customer-facing route (e.g. /shop/dog/grooming) — the
   *  taxonomy node's own path, joined server-side by
   *  /api/shop/categories. Null only for fixtures; consumers fall back
   *  to the legacy /shop/category/<slug> redirect. */
  navPath?: string | null
  /** Admin-controlled mega-menu fields (optional — fixtures without them
   *  keep type-checking). */
  featuredInMegaMenu?: boolean | null
  promoBlurb?: string | null
  heroImage?: string | null
  sortOrder?: number | null
}

let cache: Promise<ShopDepartment[]> | null = null

export function loadShopDepartments(): Promise<ShopDepartment[]> {
  if (!cache) {
    // no-store: the taxonomy is admin-editable and the in-memory memo IS the
    // cache layer — the HTTP cache must never pin a stale tree (navPath join,
    // new categories, sort changes) for the session.
    cache = fetch("/api/shop/categories", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const cats: ShopDepartment[] = d && Array.isArray(d.categories) ? d.categories : []
        // The generic "pet-supplies" umbrella root (no products, no children)
        // is never a department link.
        const filtered = cats.filter((c) => c.slug !== "pet-supplies")
        // Sort by admin-controlled sort_order (falls back to name).
        filtered.sort((a, b) => {
          const sa = a.sortOrder ?? 99
          const sb = b.sortOrder ?? 99
          if (sa !== sb) return sa - sb
          return a.name.localeCompare(b.name)
        })
        return filtered
      })
      .catch(() => {
        // Transient failure — retry on the next mount instead of caching [].
        cache = null
        return []
      })
  }
  return cache
}
