import { NextResponse } from "next/server"
import { resolveShopSeller, loadShopGridPage } from "@/lib/sellers/shop-grid"

// ---------------------------------------------------------------------------
// GET /api/shop/seller-products?slug=…&offset=… — the seller shop
// grid's Load More batches. Same paginated read the page server-
// renders batch 1 from (lib/sellers/shop-grid), so ordering and
// shaping can never drift between the first paint and later batches.
// Response: { products: ShopGridProduct[], hasMore: boolean }
// ---------------------------------------------------------------------------

export const dynamic = "force-dynamic"

const PAGE_SIZE = 24

export async function GET(req: Request) {
  const url = new URL(req.url)
  const slug = url.searchParams.get("slug")?.trim().toLowerCase()
  const offsetRaw = Number(url.searchParams.get("offset") ?? "0")
  const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? Math.floor(offsetRaw) : 0
  if (!slug) {
    return NextResponse.json({ error: "Missing slug" }, { status: 400 })
  }
  try {
    const { isPublic, seller } = await resolveShopSeller(slug)
    if (!isPublic || !seller) {
      return NextResponse.json({ error: "Seller not found" }, { status: 404 })
    }
    const isHouse = seller.sellerType === "first_party"
    const { products, hasMore } = await loadShopGridPage(seller, isHouse, offset, PAGE_SIZE)
    return NextResponse.json({ products, hasMore })
  } catch {
    return NextResponse.json({ error: "Grid unavailable" }, { status: 500 })
  }
}
