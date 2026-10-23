import type { Metadata } from "next"
import { CategoryView, categoryMetadata, type CategoryPageProps } from "@/components/site/market/category-view"

// ---------------------------------------------------------------------------
// /shop/[...slug] — the category system, in the MARKETPLACE design (Task 3,
// 2026-10-20). Moved from (site) to (marketing): the pages carry the full
// market chrome (utility bar + market header + streamlined footer — the SAME
// shell /shop renders) instead of SiteChrome.
//
// ISR: category pages render ON DEMAND on first hit and cache (daily
// revalidation) — build ZERO, the same discipline as /products/[slug].
// The full-prerender experiment (0c864709, "Prerender v2": every taxonomy
// path generated at build) put the category data layer inside static
// generation, where a single failing page export kills the whole build —
// it died on /shop/cat/carriers-travel/cat-strollers, a published node
// with zero catalog items, when the grid's empty result fell through to
// a STRICT query against the dropped feed-era `products` table
// (`relation "products" does not exist`, deployment for cc5078af). The
// census counts this as Class B build-time DB exposure: no page whose
// render path reads the database belongs in the static-generation set.
// On-demand ISR keeps the database out of the build entirely; the
// first visitor pays one render, everyone after is edge-cached.
// ---------------------------------------------------------------------------

export const revalidate = 86400
export const dynamicParams = true

export async function generateStaticParams() {
  // BUILD-ZERO (owner doctrine): no category paths are generated at
  // build. Paths render on first hit and serve from the ISR cache
  // after (dynamicParams above). Returning the live taxonomy set here
  // made static generation execute the category data layer ~422 times
  // per build against the production database — the exposure that
  // killed consecutive production builds.
  return []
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
