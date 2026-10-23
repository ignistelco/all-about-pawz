import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context"
import { bustPublicShopFaces } from "@/lib/sellers/public-bust"
import { supabaseConfig, supabaseReady } from "@/lib/repo"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// POST /api/seller/shop-page/banner — the seller uploads their shop
// page's banner (cover) image. Stored in the cms-media bucket under
// seller-banners/<sellerId>/ (the brands-logo pattern), and the
// public URL is written to sellers.banner_url, which /seller/<slug>
// renders as the cover. Answers honestly when storage isn't
// configured on this deployment.
// ---------------------------------------------------------------------------

export async function POST(req: NextRequest) {
  try {
    const sc = await sellerContext()
    if (!sc.ok) {
      const err = sellerContextError(sc.reason)
      return NextResponse.json({ error: err.error }, { status: err.status })
    }
    if (!supabaseReady || !supabaseConfig.url || !supabaseConfig.key) {
      return NextResponse.json(
        { error: "Image storage is not configured on this deployment." },
        { status: 503 },
      )
    }
    const { tenant, sellerId } = sc.ctx
    const form = await req.formData().catch(() => null)
    const file = form?.get("file")
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ error: "No image file received" }, { status: 400 })
    }
    if (!file.type.startsWith("image/")) {
      return NextResponse.json({ error: "The banner must be an image file" }, { status: 400 })
    }
    const ext =
      (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg"
    const path = `seller-banners/${sellerId}/${Date.now()}.${ext}`
    const buf = Buffer.from(await file.arrayBuffer())
    const upRes = await fetch(`${supabaseConfig.url}/storage/v1/object/cms-media/${path}`, {
      method: "POST",
      headers: {
        apikey: supabaseConfig.key,
        Authorization: `Bearer ${supabaseConfig.key}`,
        "Content-Type": file.type || "image/jpeg",
        "x-upsert": "true",
      },
      body: buf,
    })
    if (!upRes.ok) {
      return NextResponse.json({ error: "The upload failed — please try again" }, { status: 502 })
    }
    const url = `${supabaseConfig.url}/storage/v1/object/public/cms-media/${path}`
    const out = await withPg(async (c) => {
      const r = await c.query(
        `UPDATE public.sellers SET banner_url = $3
          WHERE tenant_id = $1 AND id = $2::uuid
          RETURNING banner_url`,
        [tenant, sellerId, url],
      )
      return r.rows[0] as { banner_url: string } | undefined
    })
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    // The banner is the seller's PUBLIC shop-page header image.
    bustPublicShopFaces()
    return NextResponse.json({ ok: true, bannerUrl: out.banner_url })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Banner upload failed" },
      { status: 500 },
    )
  }
}
