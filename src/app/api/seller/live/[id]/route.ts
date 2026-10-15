import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context"
import { endLive, getLive } from "@/lib/sellers/live"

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

// POST { action: "end" } — the seller's own end act (recorded).
export async function POST(req: NextRequest, { params }: Params) {
  const sc = await sellerContext()
  if (!sc.ok) {
    const e = sellerContextError(sc.reason)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
  const { id } = await params
  try {
    const body = (await req.json().catch(() => ({}))) as { action?: unknown }
    if (body.action !== "end") {
      return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 })
    }
    const live = await withPg((c) => endLive(c, sc.ctx.tenant, sc.ctx.sellerId, id))
    if (!live) return NextResponse.json({ error: "Live not found" }, { status: 404 })
    return NextResponse.json({ ok: true, live })
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Failed to end live" },
      { status: 500 },
    )
  }
}
