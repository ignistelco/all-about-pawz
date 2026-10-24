import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context"
import { endLive, getLive, setFeaturedLiveProduct, startLive, LiveRefusal } from "@/lib/sellers/live"
import { disableMuxLiveStreamLive } from "@/lib/streaming/mux"
import { resolveMuxApiCredentials } from "@/lib/streaming/mux-settings"

export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// /api/seller/live/[id] — one of the seller's OWN lives.
// Ownership is in the SQL of every lib read: another seller's live
// reads as null and answers 404, indistinguishable from nonexistent.
// The stream key is never in these responses (the ingest reveal is
// its own route).
// ---------------------------------------------------------------------------

type Params = { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, { params }: Params) {
  const denied = await sellerSectionGuard("live");
  if (denied) return denied;
  const sc = await sellerContext()
  if (!sc.ok) {
    const e = sellerContextError(sc.reason)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
  const { id } = await params
  try {
    const live = await withPg((c) => getLive(c, sc.ctx.tenant, sc.ctx.sellerId, id))
    if (!live) return NextResponse.json({ error: "Live not found" }, { status: 404 })
    return NextResponse.json({ ok: true, live })
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Failed to load live" },
      { status: 500 },
    )
  }
}

// POST { action: "end" } — the seller's own end act (recorded, then
// the Mux stream is disabled server-side so it can no longer be
// streamed to; its recording still completes via webhook. The
// record is the platform's truth: a failed or unconfigured disable
// never un-ends it, and the disable error is never surfaced with
// credential detail — it carries only a stable code).
export async function POST(req: NextRequest, { params }: Params) {
  const denied = await sellerSectionGuard("live");
  if (denied) return denied;
  const sc = await sellerContext()
  if (!sc.ok) {
    const e = sellerContextError(sc.reason)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
  const { id } = await params
  try {
    const body = (await req.json().catch(() => ({}))) as { action?: unknown; listingId?: unknown }
    if (body.action === "start") {
      // The go-live act for non-LiveKit providers (WebRTC + Bitmovin):
      // 'idle' → 'active' so the feed lists the live. LiveKit lives
      // flip through the publisher-token endpoint instead; calling
      // this for one is a harmless no-op on an already-active row.
      // An ended live cannot be restarted through here.
      const existing = await withPg((c) => getLive(c, sc.ctx.tenant, sc.ctx.sellerId, id))
      if (!existing) return NextResponse.json({ error: "Live not found" }, { status: 404 })
      if (existing.status === "ended") {
        return NextResponse.json({ error: "That live has ended." }, { status: 409 })
      }
      const live = await withPg((c) => startLive(c, sc.ctx.tenant, sc.ctx.sellerId, id))
      if (!live) return NextResponse.json({ error: "Live not found" }, { status: 404 })
      return NextResponse.json({ ok: true, live })
    }
    if (body.action === "feature") {
      const listingId =
        typeof body.listingId === "string" && body.listingId.trim() ? body.listingId.trim() : null
      if (listingId && !/^[0-9a-f-]{36}$/i.test(listingId)) {
        return NextResponse.json({ ok: false, error: "That product isn't valid." }, { status: 400 })
      }
      const live = await withPg((c) =>
        setFeaturedLiveProduct(c, sc.ctx.tenant, sc.ctx.sellerId, id, listingId),
      )
      if (!live) return NextResponse.json({ error: "Live not found" }, { status: 404 })
      return NextResponse.json({ ok: true, live })
    }
    if (body.action !== "end") {
      return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 })
    }
    const live = await withPg((c) => endLive(c, sc.ctx.tenant, sc.ctx.sellerId, id))
    if (!live) return NextResponse.json({ error: "Live not found" }, { status: 404 })
    if (live.mux_live_stream_id) {
      const creds = await resolveMuxApiCredentials().catch(() => null)
      if (creds) {
        await disableMuxLiveStreamLive(creds, live.mux_live_stream_id).catch(
          () => {},
        )
      }
    }
    return NextResponse.json({ ok: true, live })
  } catch (e: any) {
    if (e instanceof LiveRefusal) {
      return NextResponse.json(
        { ok: false, error: e.message, ...(e.code ? { code: e.code } : {}) },
        { status: e.status },
      )
    }
    return NextResponse.json(
      { ok: false, error: e?.message || "Failed to end live" },
      { status: 500 },
    )
  }
}
