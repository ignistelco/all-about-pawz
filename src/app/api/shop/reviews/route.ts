import { NextRequest, NextResponse } from "next/server"
import { repo } from "@/lib/repo"
import { resolveTenantId } from "@/lib/admin-api"
import { pgQuery } from "@/lib/pg"

// /api/shop/reviews — public product reviews.
//
//   GET  ?productId=<uuid>   → visible reviews for the product, newest first.
//   POST { productId, author, rating, title?, body }
//        → creates a review with visible:false (pending moderation) → 201 + row.
//
// Validation: author ≥ 2 chars, rating integer 1–5, body ≥ 10 chars,
// productId must exist AND belong to a visible product — in either
// product id space (commerce_products or commerce_catalog_items;
// the PDP carries the catalog id).

const asString = (v: unknown) => (typeof v === "string" ? v.trim() : "")

export async function GET(req: NextRequest) {
  const productId = req.nextUrl.searchParams.get("productId")
  if (!productId) {
    return NextResponse.json({ error: "productId required" }, { status: 400 })
  }
  try {
    // Scoped at the QUERY (2026-10-14 security fix): tenant + product +
    // visible are WHERE predicates — the whole review table (including
    // unmoderated, pending reviews) no longer leaves the data layer on
    // a public path. (The previous version listed the table whole and
    // filtered in memory.)
    const tenant = resolveTenantId(req)
    const rows = await repo.listWhere(
      "product_reviews",
      `tenant_id=eq.${tenant}&productId=eq.${encodeURIComponent(productId)}&visible=eq.true`,
    )
    const reviews = rows.sort(
      (a: any, b: any) =>
        new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
    )
    return NextResponse.json({ reviews })
  } catch (e: any) {
    console.error("[shop/reviews GET]", e)
    return NextResponse.json({ error: e.message || "Could not load reviews" }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  let payload: any
  try {
    payload = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const productId = asString(payload.productId)
  const author = asString(payload.author)
  const body = asString(payload.body)
  const title = asString(payload.title)
  const rating = Number(payload.rating)

  if (author.length < 2) {
    return NextResponse.json({ error: "Please add your name (at least 2 characters)." }, { status: 400 })
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return NextResponse.json({ error: "Rating must be between 1 and 5." }, { status: 400 })
  }
  if (body.length < 10) {
    return NextResponse.json({ error: "Please write a few words (at least 10 characters)." }, { status: 400 })
  }
  if (!productId) {
    return NextResponse.json({ error: "productId required" }, { status: 400 })
  }

  try {
    // Product must exist and be publicly visible. Two id spaces are
    // legitimate here (2026-10-24): commerce_products (the salon-era
    // table this route was written against) AND commerce_catalog_items
    // — the PDP's record carries the CATALOG id, and a submission
    // keyed to it must not 404 for every catalog product. The PDP
    // loader merges both spaces' reviews by slug, so a review stored
    // under either id surfaces on the product.
    let product = await repo.get("products", productId)
    if (!product) {
      const rows = await pgQuery<{ id: string }>(
        `SELECT id FROM public.commerce_catalog_items WHERE id = $1::uuid LIMIT 1`,
        [productId],
      ).catch(() => [])
      if (rows.length > 0) product = { id: productId }
    }
    if (!product || product.visible === false) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 })
    }

    const review = await repo.create("product_reviews", {
      productId,
      author,
      rating,
      title: title || null,
      body,
      verified: false, // becomes "Verified buyer" only after salon moderation
      visible: false,  // pending moderation — hidden from the public list
    })
    return NextResponse.json({ review }, { status: 201 })
  } catch (e: any) {
    console.error("[shop/reviews POST]", e)
    return NextResponse.json({ error: e.message || "Could not save review" }, { status: 500 })
  }
}
