import { NextResponse, type NextRequest } from "next/server"
import { resolveTaxPath, getTaxFacets, getNodeFacetSections, queryTaxProducts } from "@/lib/shop/taxonomy-db"
import { getCategorySidebar } from "@/lib/shop/market-data"

// TEMPORARY diagnostic (bird-500 investigation): runs the exact server
// steps of a 2-segment category render one by one and reports which one
// throws. Read-only SELECTs, no writes. REMOVE in the fix commit.
export const dynamic = "force-dynamic"

type Step = { ok: boolean; detail?: unknown; error?: string }

async function run<T>(fn: () => Promise<T>, detail: (v: T) => unknown): Promise<Step> {
  try {
    const v = await fn()
    return { ok: true, detail: detail(v) }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) }
  }
}

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("path") || "dog/sale-clearance"
  const segments = raw.split("/").filter(Boolean)
  const out: Record<string, Step> = {}

  const resolved = await run(() => resolveTaxPath(segments), (r) => ({
    animal: r?.animal?.slug ?? null,
    group: r?.group?.slug ?? null,
    sub: r?.sub?.slug ?? null,
    nodeIds: r?.nodeIds?.length ?? null,
    notFound: r?.notFound ?? null,
    canonicalPath: r?.canonicalPath ?? null,
  }))
  out.resolveTaxPath = resolved

  out.categorySidebar = await run(
    () => getCategorySidebar(`/shop/${segments.join("/")}`),
    (s) => (s ? { root: s.root?.label ?? null, children: s.root?.children?.length ?? null } : null),
  )

  // Re-resolve for the legs (independent of the sidebar step).
  let nodeIds: string[] = []
  let rootId = ""
  try {
    const r = await resolveTaxPath(segments)
    nodeIds = r?.nodeIds ?? []
    rootId = r?.group?.id ?? r?.animal?.id ?? ""
  } catch (e) {
    out.legsResolve = { ok: false, error: e instanceof Error ? e.message : String(e) }
  }

  out.taxFacets = await run(() => getTaxFacets(nodeIds), (f) => ({
    brands: f.brands.length,
    priceBuckets: f.priceBuckets.length,
    inStock: f.inStock,
  }))
  out.nodeFacetSections = await run(() => getNodeFacetSections(rootId), (s) => ({ sections: s.length }))
  out.taxProducts = await run(
    () => queryTaxProducts({ nodeIds, sort: "best-selling", page: 1, perPage: 48, filters: {} }),
    (t) => ({ total: t.total, items: t.items.length, pages: t.pages }),
  )

  return NextResponse.json({ path: raw, segments, nodeIds: nodeIds.length, rootId, steps: out })
}
