import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context"
import {
  DEFAULT_LIVE_SETTINGS,
  getLiveSettings,
  parseStreamUrl,
  parseVideoProvider,
  setLiveSettings,
} from "@/lib/sellers/live"

export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// /api/seller/live/settings — the seller's OWN video-provider choice
// (owner ruling 2026-10-24). GET: her settings, or the LiveKit
// default when she never picked. POST: pick a provider; a stream URL
// is accepted only for Bitmovin and must be an https URL — anything
// else is refused, never stored as a stream. The choice governs her
// lives: the feed and watch page read it at render time. No admin
// route writes here — the seller picks her own provider.
// ---------------------------------------------------------------------------

export async function GET() {
  const denied = await sellerSectionGuard("live")
  if (denied) return denied
  const sc = await sellerContext()
  if (!sc.ok) {
    const e = sellerContextError(sc.reason)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
  const settings = await withPg((c) => getLiveSettings(c, sc.ctx.tenant, sc.ctx.sellerId))
  return NextResponse.json({ ok: true, settings: settings ?? { ...DEFAULT_LIVE_SETTINGS } })
}

export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("live")
  if (denied) return denied
  const sc = await sellerContext()
  if (!sc.ok) {
    const e = sellerContextError(sc.reason)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
  const body = (await req.json().catch(() => ({}))) as {
    videoProvider?: unknown
    streamUrl?: unknown
  }
  const videoProvider = parseVideoProvider(body.videoProvider)
  if (!videoProvider) {
    return NextResponse.json(
      { ok: false, error: "Pick a video provider: livekit, webrtc, or bitmovin." },
      { status: 400 },
    )
  }
  if (videoProvider === "bitmovin" && typeof body.streamUrl === "string" && body.streamUrl.trim()) {
    if (!parseStreamUrl(body.streamUrl)) {
      return NextResponse.json(
        { ok: false, error: "That stream URL isn't a valid https URL — no URL was saved." },
        { status: 400 },
      )
    }
  }
  const settings = await withPg((c) =>
    setLiveSettings(c, sc.ctx.tenant, sc.ctx.sellerId, {
      videoProvider,
      streamUrl:
        typeof body.streamUrl === "string" && body.streamUrl.trim() ? body.streamUrl.trim() : null,
    }),
  )
  if (!settings) {
    return NextResponse.json({ ok: false, error: "Failed to save video settings" }, { status: 500 })
  }
  return NextResponse.json({ ok: true, settings })
}
