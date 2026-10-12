import type { Metadata } from "next"
import { allPublishedTaxonomyPaths } from "@/lib/shop/taxonomy-db"
import { CategoryView, categoryMetadata, type CategoryPageProps } from "../category-view"

// Force dynamic: DB is unavailable during build (products table dropped,
// Supabase throttled). Pre-rendering 1726 pages times out the build.
// Pages render on demand at request time instead.
export const dynamic = 'force-dynamic'
export const dynamicParams = true

export async function generateStaticParams() {
  try {
    const paths = await allPublishedTaxonomyPaths()
    return paths
      .map((p) => p.replace(/^\/shop\//, "").split("/"))
      .filter((slug) => slug.length > 0 && slug[0])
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
