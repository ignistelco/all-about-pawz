import { NextRequest, NextResponse } from "next/server"
import { getCatalogProductById } from "@/lib/enterprise/catalog"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/customer/products/resolve — { ids: string[] } → the CURRENT
// catalog rows for those ids (name, slug, live RETAIL price, primary
// image, stock), via the same enterprise catalog read the shop uses.
// Backs Buy Again and Wish List: order history and the wishlist store
// carry only product ids, so prices shown there must resolve against the
// live catalog — never the price frozen on an old order. Ids that no
// longer resolve to a visible product are simply absent from the result
// (callers render those as no longer available). Public catalog data —
// the same rows any shop visitor sees.
// ============================================================================

export async function POST(req: NextRequest) {
  try {
    const body: any = await req.json().catch(() => ({}))
    const ids: string[] = Array.isArray(body?.ids)
      ? [...new Set<string>(body.ids.map((x: any) => String(x || "")).filter(Boolean))].slice(0, 60)
      : []
    if (ids.length === 0) return NextResponse.json({ products: [] })

    const found = await Promise.all(ids.map((id) => getCatalogProductById(id).catch(() => null)))
    const products = found
      .filter((p): p is NonNullable<typeof p> => !!p && p.visible)
      .map((p) => ({
        id: p.id,
        name: p.name,
        slug: p.slug,
        brand: p.brand,
        priceCents: p.priceCents,
        price: `$${(p.priceCents / 100).toFixed(2)}`,
        compareAtPriceCents: p.compareAtPriceCents,
        isOnSale: p.isOnSale,
        image: p.image,
        inStock: p.stock > 0,
        stock: p.stock,
      }))
    return NextResponse.json({ products })
  } catch (e: any) {
    console.error("[POST /api/customer/products/resolve]", e)
    return NextResponse.json({ error: e.message || "Failed to resolve products" }, { status: 500 })
  }
}
