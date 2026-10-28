import { NextRequest, NextResponse } from "next/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300

// ---------------------------------------------------------------------------
// GET /api/cron/cj-inventory — the CJ inventory sync pass (2026-10-28).
// Pulls CJ's live count for a bounded batch of catalog variants and
// writes it into erp_product_variants.attributes.stock_quantity — the
// field the catalog, the PDP, the Google feed and the Merchant API sync
// all read. Before this sync existed, nothing imported or refreshed CJ
// counts: most CJ variants had no count and Google could not publish
// the products.
//
// CJ rate-limits to 1 call/second, so one pass covers ~250 variants
// (maxDuration-bounded); scheduled every 2 hours in vercel.json,
// missing-count variants first, then round-robin by updated_at.
// ?limit= raises the batch (max 1000). Per-variant failures are counted
// in the response, never fatal to the pass.
//
// Gate: CRON_SECRET (Authorization: Bearer <secret> or ?secret=
// <secret>), the platform cron rule — when CRON_SECRET is not set, the
// route is open (local/dev convenience, matching the pattern).
// ---------------------------------------------------------------------------

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret) {
    const auth = req.headers.get("authorization") || ""
    const querySecret = new URL(req.url).searchParams.get("secret") || ""
    const authorized = auth === `Bearer ${cronSecret}` || querySecret === cronSecret
    if (!authorized) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
  }

  try {
    const { syncCjInventoryStock } = await import("@/lib/suppliers/cj-sync")
    const { resolveTenantId } = await import("@/lib/tenant-id")
    const limitParam = Number(new URL(req.url).searchParams.get("limit") || "")
    const result = await syncCjInventoryStock(resolveTenantId(), {
      limit: Number.isFinite(limitParam) && limitParam > 0 ? limitParam : undefined,
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    const status = message.startsWith("TENANT_NOT_CONFIGURED") || message.includes("not configured") ? 503 : 500
    return NextResponse.json({ ok: false, error: message }, { status })
  }
}
