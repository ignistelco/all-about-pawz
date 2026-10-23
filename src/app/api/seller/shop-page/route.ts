import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context"
import { bustPublicShopFaces } from "@/lib/sellers/public-bust"

export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// /api/seller/shop-page — the seller's PUBLIC SHOP PAGE controls
// (Seller Center → Shop page). The page itself is /seller/<slug>;
// this route is how the seller runs it:
//
// GET    — publish state (public ⇔ the seller record is approved),
//          the page URL, the seller-managed fields (banner,
//          description), uploaded shop videos, and the live summary.
// PATCH  — the seller-writable fields: shop_description. Identity
//          fields (name, slug, status) stay platform-controlled via
//          the account/profile + admin paths, as elsewhere.
// ---------------------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any */

export async function GET() {
  try {
    const sc = await sellerContext()
    if (!sc.ok) {
      const err = sellerContextError(sc.reason)
      return NextResponse.json({ error: err.error }, { status: err.status })
    }
    const { tenant, sellerId, seller } = sc.ctx
    const out = await withPg(async (c) => {
      const [pageRes, videos, lives] = await Promise.all([
        c.query(
          `SELECT banner_url, shop_description FROM public.sellers
            WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
          [tenant, sellerId],
        ),
        
        c.query(
          `SELECT id::text AS id, title, status, playback_id,
                  created_at::text AS created_at
             FROM public.seller_shop_videos
            WHERE tenant_id = $1 AND seller_id = $2::uuid
            ORDER BY created_at DESC
            LIMIT 50`,
          [tenant, sellerId],
        ),
        c.query(
          `SELECT status, count(*)::int AS n
             FROM public.seller_live_streams
            WHERE tenant_id = $1 AND seller_id = $2::uuid
            GROUP BY status`,
          [tenant, sellerId],
        ),
      ])
      const page = (pageRes.rows[0] ?? {}) as any
      return {
        bannerUrl: page.banner_url ?? null,
        shopDescription: page.shop_description ?? null,
        videos: videos.rows as any[],
        lives: lives.rows as any[],
      }
    })
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    const s = seller as any
    return NextResponse.json({
      seller: {
        displayName: s.display_name ?? null,
        slug: s.slug ?? null,
        status: s.status ?? null,
        bannerUrl: out.bannerUrl,
        shopDescription: out.shopDescription,
      },
      isPublished: s.status === "approved",
      pagePath: s.slug ? `/seller/${s.slug}` : null,
      videos: out.videos,
      lives: out.lives,
    })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load shop page" },
      { status: 500 },
    )
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const sc = await sellerContext()
    if (!sc.ok) {
      const err = sellerContextError(sc.reason)
      return NextResponse.json({ error: err.error }, { status: err.status })
    }
    const { tenant, sellerId } = sc.ctx
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
    const description =
      body && typeof body.shop_description === "string"
        ? body.shop_description.trim().slice(0, 600)
        : null
    if (description == null) {
      return NextResponse.json({ error: "Nothing to update" }, { status: 400 })
    }
    const out = await withPg(async (c) => {
      const r = await c.query(
        `UPDATE public.sellers
            SET shop_description = $3
          WHERE tenant_id = $1 AND id = $2::uuid
          RETURNING shop_description`,
        [tenant, sellerId, description === "" ? null : description],
      )
      return r.rows[0] as any
    })
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    // The shop description renders on the seller's PUBLIC shop page —
    // bust it so the edit shows on the freshness contract.
    bustPublicShopFaces()
    return NextResponse.json({ ok: true, shopDescription: out.shop_description ?? null })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to save" },
      { status: 500 },
    )
  }
}
