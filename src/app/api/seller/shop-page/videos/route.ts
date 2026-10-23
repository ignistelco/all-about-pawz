import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context"
import { createMuxDirectUpload, muxConfig } from "@/lib/mux"
import { bustPublicShopFaces } from "@/lib/sellers/public-bust"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// /api/seller/shop-page/videos — the shop page's VIDEO BOX.
//
// POST { title } — creates the seller_shop_videos row FIRST (its id
//   rides as the Mux passthrough "shopvideo:<id>" so the webhook can
//   complete the record), then returns a Mux direct-upload URL; the
//   portal uploads the file browser-side straight to Mux. Playback
//   policy is PUBLIC — these are storefront videos, shown in the
//   shop page's Replays & videos switcher once the webhook marks
//   them ready.
// DELETE ?id= — removes the seller's own video from their page.
// ---------------------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any */

export async function POST(req: NextRequest) {
  try {
    const sc = await sellerContext()
    if (!sc.ok) {
      const err = sellerContextError(sc.reason)
      return NextResponse.json({ error: err.error }, { status: err.status })
    }
    if (!muxConfig().apiConfigured) {
      return NextResponse.json(
        { error: "Video is not configured on this deployment (Mux credentials missing)." },
        { status: 503 },
      )
    }
    const { tenant, sellerId } = sc.ctx
    const body = (await req.json().catch(() => null)) as { title?: unknown } | null
    const title =
      typeof body?.title === "string" && body.title.trim()
        ? body.title.trim().slice(0, 140)
        : "Shop video"
    const origin =
      req.headers.get("origin") || process.env.NEXT_PUBLIC_SITE_URL || "https://www.aapawz.com"

    const row = await withPg(async (c) => {
      const r = await c.query(
        `INSERT INTO public.seller_shop_videos (tenant_id, seller_id, title)
         VALUES ($1, $2::uuid, $3)
         RETURNING id::text AS id`,
        [tenant, sellerId, title],
      )
      return r.rows[0] as { id: string } | undefined
    })
    if (!row) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })

    const upload = await createMuxDirectUpload({
      corsOrigin: origin,
      passthrough: `shopvideo:${row.id}`,
      playbackPolicy: "public",
    })
    await withPg(async (c) => {
      await c.query(
        `UPDATE public.seller_shop_videos SET mux_upload_id = $2 WHERE id = $1::uuid`,
        [row.id, upload.id],
      )
    })
    return NextResponse.json({ ok: true, videoId: row.id, uploadUrl: upload.url })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not start the upload" },
      { status: 500 },
    )
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const sc = await sellerContext()
    if (!sc.ok) {
      const err = sellerContextError(sc.reason)
      return NextResponse.json({ error: err.error }, { status: err.status })
    }
    const { tenant, sellerId } = sc.ctx
    const id = new URL(req.url).searchParams.get("id")
    if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 })
    const out = await withPg(async (c) => {
      const r = await c.query(
        `DELETE FROM public.seller_shop_videos
          WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = $3::uuid`,
        [tenant, sellerId, id],
      )
      return r.rowCount ?? 0
    })
    // A removed video leaves the seller's PUBLIC shop page at once.
    if ((out ?? 0) > 0) bustPublicShopFaces()
    return NextResponse.json({ ok: true, removed: out ?? 0 })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not remove the video" },
      { status: 500 },
    )
  }
}
