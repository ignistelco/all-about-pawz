import { NextRequest, NextResponse } from "next/server"
import { randomUUID } from "crypto"
import { withPgStrict } from "@/lib/crm/enterprise"
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context"
import { getLive, getLiveVideoProvider, startLive } from "@/lib/sellers/live"
import { isLiveKitConfigured, mintLiveKitToken, LIVEKIT_ENV_DOC } from "@/lib/livekit"

export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// POST /api/livekit/token — mint a LiveKit room token, server-only.
// The API key/secret NEVER leave the server: the client receives only
// the minted JWT + the public server URL. The room is the live stream
// id (one room per live stream).
//
// { liveId, role: "viewer" } — public. The live must exist and be
// 'active'; a viewer token subscribes only and can never publish.
// { liveId, role: "publisher" } — the owning seller only (seller
// session + ownership in SQL). Minting a publisher token IS the
// go-live act: it flips the seller's 'idle' row to 'active' first,
// so the discovery feed and watch page read the row, never a
// webhook. Without LIVEKIT_URL/KEY/SECRET configured this answers
// 503 — a token is never minted for a server that does not exist.
// ---------------------------------------------------------------------------

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    liveId?: unknown
    role?: unknown
  }
  const liveId = typeof body.liveId === "string" ? body.liveId.trim() : ""
  const role = body.role === "publisher" ? "publisher" : body.role === "viewer" ? "viewer" : null
  if (!/^[0-9a-f-]{36}$/i.test(liveId) || !role) {
    return NextResponse.json({ ok: false, error: "A valid live id and role are required." }, { status: 400 })
  }
  if (!isLiveKitConfigured()) {
    return NextResponse.json(
      { ok: false, error: `Live video isn't configured yet. ${LIVEKIT_ENV_DOC}`, code: "livekit_unconfigured" },
      { status: 503 },
    )
  }

  try {
    if (role === "publisher") {
      const denied = await sellerSectionGuard("live")
      if (denied) return denied
      const sc = await sellerContext()
      if (!sc.ok) {
        const e = sellerContextError(sc.reason)
        return NextResponse.json({ error: e.error }, { status: e.status })
      }
      const live = await withPgStrict((c) => getLive(c, sc.ctx.tenant, sc.ctx.sellerId, liveId))
      if (!live) return NextResponse.json({ ok: false, error: "Live not found" }, { status: 404 })
      if (live.status === "ended") {
        return NextResponse.json({ ok: false, error: "That live has ended." }, { status: 409 })
      }
      // Provider honor: a LiveKit token must never be minted for a
      // live whose seller chose WebRTC or Bitmovin — those providers
      // have their own go-live acts and no LiveKit room.
      const provider = await withPgStrict((c) => getLiveVideoProvider(c, liveId))
      if (provider && provider.videoProvider !== "livekit") {
        return NextResponse.json(
          {
            ok: false,
            error: `This live uses ${provider.videoProvider}, not LiveKit — no LiveKit room token is issued for it.`,
            code: "provider_mismatch",
            videoProvider: provider.videoProvider,
          },
          { status: 409 },
        )
      }
      // Go-live act: idle → active (a re-join on an already-active
      // row is a no-op that still mints, so a dropped connection can
      // rejoin without flipping state).
      await withPgStrict((c) => startLive(c, sc.ctx.tenant, sc.ctx.sellerId, liveId))
      const minted = await mintLiveKitToken(liveId, `seller-${sc.ctx.sellerId}`, "publisher")
      return NextResponse.json({ ok: true, ...minted, role: "publisher" })
    }

    // Viewer: the live must be active right now; anything else is a
    // 404 (indistinguishable from nonexistent, same as the seller
    // routes' ownership rule).
    const found = await withPgStrict(async (c) => {
      const res = await c.query(
        `SELECT id::text AS id FROM public.seller_live_streams
          WHERE id = $1::uuid AND status = 'active' LIMIT 1`,
        [liveId],
      )
      return (res.rows[0] as { id: string } | undefined) ?? null
    })
    if (!found) return NextResponse.json({ ok: false, error: "Live not found" }, { status: 404 })
    const provider = await withPgStrict((c) => getLiveVideoProvider(c, liveId))
    if (provider && provider.videoProvider !== "livekit") {
      return NextResponse.json(
        {
          ok: false,
          error: `This live uses ${provider.videoProvider}, not LiveKit — viewers watch it through that provider, not a LiveKit room.`,
          code: "provider_mismatch",
          videoProvider: provider.videoProvider,
        },
        { status: 409 },
      )
    }
    const minted = await mintLiveKitToken(liveId, `viewer-${randomUUID()}`, "viewer")
    return NextResponse.json({ ok: true, ...minted, role: "viewer" })
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : ""
    if (msg === "livekit_unconfigured") {
      return NextResponse.json({ ok: false, error: "Live video isn't configured yet.", code: "livekit_unconfigured" }, { status: 503 })
    }
    return NextResponse.json({ ok: false, error: "Failed to mint a live token — please try again." }, { status: 500 })
  }
}
