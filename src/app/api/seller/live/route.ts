import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context"
import {
  LiveRefusal,
  createLive,
  listLives,
  listPromotableListings,
} from "@/lib/sellers/live"
import { isMuxApiConfigured } from "@/lib/streaming/mux-settings"

export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// /api/seller/live — the go-live console's API.
// GET: the seller's own lives + the promotion picker (their listings
// with eligibility already judged on the storefront's predicates) +
// whether the platform's Mux plug is configured.
// POST: create a live (title + promoted listing ids). createLive
// provisions a REAL Mux live stream first (createMuxLiveStreamLive
// with the platform's plugged credentials) and only then records
// it — an unconfigured plug or a failed Mux call refuses the
// creation (503 / 502) and writes NO record.
// The stream key is NEVER in any response from these routes.
// ---------------------------------------------------------------------------

export async function GET(_req: NextRequest) {
  const denied = await sellerSectionGuard("live");
  if (denied) return denied;
  const sc = await sellerContext()
  if (!sc.ok) {
    const e = sellerContextError(sc.reason)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
  try {
    const [data, apiConfigured] = await Promise.all([
      withPg(async (c) => {
        const [lives, promotable] = await Promise.all([
          listLives(c, sc.ctx.tenant, sc.ctx.sellerId),
          listPromotableListings(c, sc.ctx.tenant, sc.ctx.sellerId),
        ])
        return { lives, promotable }
      }),
      isMuxApiConfigured(),
    ])
    return NextResponse.json({
      ok: true,
      muxConfigured: apiConfigured,
      lives: data?.lives ?? [],
      promotable: data?.promotable ?? [],
    })
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Failed to load lives" },
      { status: 500 },
    )
  }
}

export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("live");
  if (denied) return denied;
  const sc = await sellerContext()
  if (!sc.ok) {
    const e = sellerContextError(sc.reason)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
  try {
    const body = (await req.json()) as { title?: unknown; listingIds?: unknown }
    const title = typeof body.title === "string" ? body.title : ""
    const listingIds = Array.isArray(body.listingIds)
      ? body.listingIds.filter((x): x is string => typeof x === "string")
      : []
    // withPg swallows throws from its callback (logs + returns
    // null), which would bury a LiveRefusal — including the Mux
    // provisioning failures createLive raises. Capture it inside the
    // callback so the refusal reaches the seller honestly.
    let stream: Awaited<ReturnType<typeof createLive>> | null = null
    let failure: unknown = null
    await withPg(async (c) => {
      try {
        stream = await createLive(c, sc.ctx.tenant, sc.ctx.sellerId, {
          title,
          listingIds,
        })
      } catch (e) {
        failure = e
      }
      return null
    })
    if (failure) throw failure
    if (!stream) {
      return NextResponse.json(
        { ok: false, error: "Failed to create live" },
        { status: 500 },
      )
    }
    return NextResponse.json({ ok: true, live: stream }, { status: 201 })
  } catch (e: any) {
    if (e instanceof LiveRefusal) {
      return NextResponse.json(
        { ok: false, error: e.message, ...(e.code ? { code: e.code } : {}) },
        { status: e.status },
      )
    }
    return NextResponse.json(
      { ok: false, error: e?.message || "Failed to create live" },
      { status: 500 },
    )
  }
}
