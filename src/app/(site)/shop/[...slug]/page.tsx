import type { Metadata } from "next"
import { allPublishedTaxonomyPaths } from "@/lib/shop/taxonomy-db"
import { CategoryView, categoryMetadata, type CategoryPageProps } from "../category-view"

// ISR: category pages prerender and cache (daily revalidation) instead
// of rendering on every request. The old force-dynamic dated from the
// outage era (DB unavailable at build, throttled Supabase); both platforms
// have since been upgraded. Catalog content is static within a day (only
// counts move), so hourly refresh was pure egress. Top-level categories
// prerender at build; deeper paths render on first hit and serve from
// cache after.
export const revalidate = 86400
export const dynamicParams = true

export async function generateStaticParams() {
  try {
    const paths = await allPublishedTaxonomyPaths()
    return paths
      .map((p) => p.replace(/^\/shop\//, "").split("/"))
      .filter((slug) => slug.length === 1 && slug[0])
      .map((slug) => ({ slug }))
  } catch {
    return []
  }
}

export async function generateMetadata(props: CategoryPageProps): Promise<Metadata> {
  return categoryMetadata(props)
}

export default async function CategoryPage({ params }: Pick<CategoryPageProps, "params">) {
  return <CategoryView params={params} searchParams={Promise.resolve({})} />
}
