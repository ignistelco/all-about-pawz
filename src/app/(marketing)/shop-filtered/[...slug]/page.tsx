import type { Metadata } from "next"
import { CategoryView, categoryMetadata, type CategoryPageProps } from "@/components/site/market/category-view"

// ---------------------------------------------------------------------------
// /shop-filtered/[...slug] — the dynamic twin of the ISR category pages
// (proxy.ts rewrites /shop/<category>?<filters> here so the CDN-cached bare
// category URL stays clean). Same marketplace design, noindex (filtered
// variants consolidate onto the canonical category URL).
// ---------------------------------------------------------------------------

export const dynamic = "force-dynamic"

export async function generateMetadata(props: CategoryPageProps): Promise<Metadata> {
  const m = await categoryMetadata(props)
  return { ...m, robots: { index: false, follow: true } }
}

export default function FilteredCategoryPage(props: CategoryPageProps) {
  return <CategoryView {...props} />
}
