import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context"
import { getLiveIngest } from "@/lib/sellers/live"

export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// GET /api/seller/live/[id]/ingest — THE ONLY STREAM-KEY READ IN THE
// PLATFORM. The owning seller, resolved from the session, asks for
// their own live's ingest door (RTMP endpoint + stream key) so they
// can point their encoder at it. Ownership is enforced in the lib's
// SQL; another seller's live — or an unprovisioned one — answers 404.
// The key is never logged here and never enters any audit payload.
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
    const ingest = await withPg((c) =>
      getLiveIngest(c, sc.ctx.tenant, sc.ctx.sellerId, id),
    )
    if (!ingest) return NextResponse.json({ error: "Live not found" }, { status: 404 })
    return NextResponse.json({ ok: true, ingest })
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Failed to load ingest" },
      { status: 500 },
    )
  }
}
