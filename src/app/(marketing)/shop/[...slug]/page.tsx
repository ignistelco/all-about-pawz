import type { Metadata } from "next"
import { CategoryView, categoryMetadata, type CategoryPageProps } from "@/components/site/market/category-view"
import { flattenTaxonomyDb } from "@/lib/shop/taxonomy-db"

// ---------------------------------------------------------------------------
// /shop/[...slug] — the category system, in the MARKETPLACE design (Task 3,
// 2026-10-20). Moved from (site) to (marketing): the pages carry the full
// market chrome (utility bar + market header + streamlined footer — the SAME
// shell /shop renders) instead of SiteChrome.
//
// ISR: category pages prerender and cache (daily revalidation) instead
// of rendering on every request. Catalog content is static within a day (only
// counts move). Every taxonomy path (animal → department → subcategory)
// prerenders at build; paths outside that set render on first hit and
// serve from cache after.
// ---------------------------------------------------------------------------

export const revalidate = 86400
export const dynamicParams = true

export async function generateStaticParams() {
  // PRERENDER THE BOUNDED CATEGORY SET (owner doctrine, restated
  // 2026-10-22 18:32): every category and subcategory page — the full
  // live taxonomy path set, animal → department → subcategory, the
  // same set the sitemap advertises — is generated at build. The set
  // is bounded (~422 paths at the owner's count) and the cards are
  // data that already exists; the database serves it comfortably.
  // Build-zero applies ONLY to unbounded families (PDPs: thousands of
  // products); the PDP pre-render experiment's pool saturation does
  // not transfer to this bounded set, and v1's extension of build-zero
  // to categories was the error this corrects.
  //
  // The path set derives from ONE bounded pass: flattenTaxonomyDb()
  // walks the shared taxonomy tree (unstable_cache — one execution
  // serves the whole build), it does not query per page. Per-page
  // generation then resolves over that same shared tree + node index
  // (in-memory); the only per-page database work is each page's own
  // product grid: three cached query functions (grid + facets +
  // facet sections), ~5 scoped statements per page.
  //
  // Failure semantics: the tree read is strict. If the taxonomy
  // cannot be read at build this THROWS and the build fails loud —
  // returning [] on a failed read would silently un-prerender the
  // entire category surface (the silent-empty disease at build scale).
  const nodes = await flattenTaxonomyDb()
  const seen = new Set<string>()
  const params: { slug: string[] }[] = []
  for (const n of nodes) {
    const slug = n.path.replace(/^\/shop\//, "").split("/").filter(Boolean)
    if (slug.length === 0) continue
    const key = slug.join("/")
    if (seen.has(key)) continue
    seen.add(key)
    params.push({ slug })
  }
  return params
}

export async function generateMetadata(props: CategoryPageProps): Promise<Metadata> {
  return categoryMetadata(props)
}

export default async function CategoryPage({ params }: Pick<CategoryPageProps, "params">) {
  // searchParams deliberately NOT read here: filter/sort URLs are rewritten
  // by proxy.ts to the /shop-filtered dynamic twin so this ISR route stays
  // cacheable per canonical URL (same architecture as the original repo).
  return <CategoryView params={params} searchParams={Promise.resolve({})} />
}
