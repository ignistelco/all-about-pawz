import type { Metadata } from "next"
import { CategoryView, categoryMetadata, type CategoryPageProps } from "@/components/site/market/category-view"

// ---------------------------------------------------------------------------
// /shop/[...slug] — the category system, in the MARKETPLACE design (Task 3,
// 2026-10-20). Moved from (site) to (marketing): the pages carry the full
// market chrome (utility bar + market header + streamlined footer — the SAME
// shell /shop renders) instead of SiteChrome.
//
// ISR: category pages prerender and cache (daily revalidation) instead
// of rendering on every request. Catalog content is static within a day (only
// counts move). Top-level categories prerender at build; deeper paths render
// on first hit and serve from cache after.
// ---------------------------------------------------------------------------

export const revalidate = 86400
export const dynamicParams = true

export async function generateStaticParams() {
  // Build ZERO category pages (owner architecture ruling 2026-10-22).
  // These are the heaviest pages on the site — a category landing runs
  // the full taxonomy tree + node index + grid queries — and pre-render-
  // ing them at build put the build's parallel static-generation work-
  // ers in direct contention with the live site for the same database
  // pool: builds died mid-export (e.g. /shop/bird) and took production
  // down with them. Like the product pages, categories now render on
  // first request and cache via ISR (revalidate below); the build never
  // touches the database for them.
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
