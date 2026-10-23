import { NextResponse } from "next/server"
import { loadPdpData } from "@/lib/shop/pdp"
import { loadSoldByForItems } from "@/lib/sellers/sold-by"
import { soldByAttribution } from "@/lib/shop/types"
import { displayBrand } from "@/lib/shop/supplier-blocklist"

// ---------------------------------------------------------------------------
// GET /api/shop/pdp?slug=… — the product subset the /shop marketplace's PDP
// overlay needs (Task 2, 2026-10-20). Backed by the REAL loader behind
// /products/[slug] (lib/shop/pdp loadPdpData: live feed catalog first, the
// legacy enterprise catalog second — 5min TTL; a failed load throws and
// surfaces as the 502 below, never as a fabricated 404). The overlay
// ALSO holds pool fallback data, so a failed fetch never breaks it — this
// endpoint simply upgrades the overlay to the full record (real variants,
// real media, real spec copy, real seller attribution).
//
// Response (all fields optional-safe for the client merge):
//   { slug, name, brand, petKind, priceCents, compareAtPriceCents, inStock,
//     ratingAvg, ratingCount, media[], description, ingredients, directions,
//     warranty, specifications, options[{label,slug,priceCents,inStock,isCurrent}],
//     seller{ name, href } }
// ---------------------------------------------------------------------------

export async function GET(req: Request) {
  const slug = new URL(req.url).searchParams.get("slug")?.trim().toLowerCase()
  if (!slug) {
    return NextResponse.json({ error: "Missing slug" }, { status: 400 })
  }
  try {
    const data = await loadPdpData(slug)
    if (!data) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 })
    }

    const soldByMap = await loadSoldByForItems([data.id]).catch(
      () => new Map<string, ReturnType<typeof soldByAttribution>>(),
    )
    const soldBy = soldByMap.get(data.id) ?? soldByAttribution([])

    return NextResponse.json(
      {
        slug: data.slug,
        name: data.name,
        brand: displayBrand(data.brand),
        petKind: data.petKind,
        priceCents: data.priceCents,
        compareAtPriceCents: data.compareAtPriceCents,
        inStock: data.inStock,
        ratingAvg: data.ratingAvg,
        ratingCount: data.ratingCount,
        media: data.media.slice(0, 4).map((m) => ({ url: m.url, alt: m.alt })),
        breadcrumb: data.breadcrumb.map((b) => ({ name: b.name, path: b.path })),
        description: data.description ?? data.shortDescription ?? null,
        ingredients: data.ingredients,
        directions: data.directions,
        warranty: data.warranty,
        specifications: data.specifications,
        options: [...data.ownVariants, ...data.siblingOptions]
          .slice(0, 8)
          .map((o) => ({
            label: o.label,
            slug: o.slug,
            priceCents: o.priceCents,
            inStock: o.inStock,
            isCurrent: o.isCurrent,
          })),
        seller: { name: soldBy.name, href: soldBy.href },
      },
      { headers: { "Cache-Control": "no-store" } },
    )
  } catch (err) {
    console.error("[api/shop/pdp] failed:", err instanceof Error ? err.message : String(err))
    return NextResponse.json({ error: "Product lookup failed" }, { status: 502 })
  }
}
