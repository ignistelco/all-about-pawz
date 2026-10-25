import type { Metadata } from "next"
import { CategoryView, categoryMetadata, type CategoryPageProps } from "@/components/site/market/category-view"

// ---------------------------------------------------------------------------
// /shop/[...slug] — the category system, in the MARKETPLACE design (Task 3,
// 2026-10-20). Moved from (site) to (marketing): the pages carry the full
// market chrome (utility bar + market header + streamlined footer — the SAME
// shell /shop renders) instead of SiteChrome.
//
// ROUTING (rewritten 2026-10-25): this route renders BOTH the bare
// category page and every filtered/sorted/paged variant, server-side, at
// the canonical URL. It used to be an ISR page (revalidate 86400,
// build-zero generateStaticParams) paired with a /shop-filtered dynamic
// twin that proxy.ts rewrote param'd URLs to. That architecture failed
// in production, measured end to end on 2026-10-25: a middleware
// REWRITE loses to an existing prerender of the source path on
// document loads, so direct arrivals on a filtered URL (shared links,
// refresh, back button) were served the bare page's prerender — the URL
// said ?brand=KONG, the grid showed all 1,702 products, no chip. RSC
// fetches rewrote correctly, which is why in-site filter clicks always
// worked and the defect hid. Three client-side rescues (replace to the
// same URL, replace with a bust param, router.refresh) all failed live
// against the client router cache. The route itself was the defect, so
// the route is what changed: force-dynamic, real searchParams, one
// render path — the same pattern the twin proved. Performance rides on
// the data layer (cached taxonomy tree, cached enterprise catalog
// reads, grid staging), which already carried every filtered view.
//
// Filtered variants stay noindex with the bare category URL as
// canonical (the override the twin's metadata carried), so search
// consolidation is unchanged.
// ---------------------------------------------------------------------------

export const dynamic = "force-dynamic"

export async function generateMetadata(props: CategoryPageProps): Promise<Metadata> {
  const m = await categoryMetadata(props)
  const sp = (await props.searchParams) ?? {}
  const filtered = Object.keys(sp).some(
    (k) => !/^(utm_|gclid|fbclid|msclkid)/.test(k),
  )
  return filtered ? { ...m, robots: { index: false, follow: true } } : m
}

export default function CategoryPage(props: CategoryPageProps) {
  return <CategoryView {...props} />
}
