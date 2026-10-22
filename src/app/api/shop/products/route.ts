import { NextResponse } from "next/server"
import { getAllProductsPage, ALL_PRODUCTS_PER_PAGE } from "@/lib/shop/market-data"

// ---------------------------------------------------------------------------
// GET /api/shop/products — the /shop ALL PRODUCTS pages (owner spec,
// 2026-10-22). The /shop grid server-renders page 1 and the Load More button
// appends further pages from here. Params: animal (toolbar pill key or
// department slug; default = the whole catalog), sort (featured / price-low
// / price-high / rating / newest), page, perPage (≤ 96). Response:
// { items: MarketProduct[], total, page, pages } — real catalog data only;
// a failed read returns an honest empty page, never fabricated products.
// ---------------------------------------------------------------------------

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams
  const page = Math.max(1, Number(sp.get("page")) || 1)
  const perPage = Math.min(
    96,
    Math.max(1, Number(sp.get("perPage")) || ALL_PRODUCTS_PER_PAGE),
  )
  const result = await getAllProductsPage({
    animal: sp.get("animal") || "All",
    sort: sp.get("sort") || "featured",
    page,
    perPage,
  })
  return NextResponse.json(result)
}
