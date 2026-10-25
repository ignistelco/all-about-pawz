import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { pgQuery } from "@/lib/pg"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import { sellerSectionGuard } from "@/lib/sellers/api-context"
import type { SellerQueryFn } from "@/lib/sellers/attribution"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/seller/packages/[id]/tracking/refresh — re-read the
// carrier's current state for ONE of the signed-in seller's
// packages and apply it through the one tracking writer (contract
// step 10: missed-event recovery). This is the same door the
// Shippo webhook and the cron sweep feed — a webhook event the
// platform never received is recovered by asking the carrier
// directly, and the monotonic writer makes the recovery
// indistinguishable from the event having arrived.
//
// The read runs on the credential the label was bought with (the
// step-9 gate): the seller's own connected Shippo account. A
// package that isn't this seller's is a 404 — the load is scoped
// in SQL, never a leak. A carrier that doesn't answer is an honest
// 200 with refreshed:false, not an invented status.
// ============================================================================

async function authedEmail(): Promise<string | null> {
  const store = await cookies()
  const payload = verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value)
  return payload ? ((payload as any).email || "") : null
}

const q: SellerQueryFn = async (sql, params) =>
  (await pgQuery(sql, params as any[])) as Record<string, unknown>[]

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await sellerSectionGuard("orders")
  if (denied) return denied
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const { id } = await params
    if (!id) return NextResponse.json({ error: "Missing package id" }, { status: 400 })
    const tenant = TENANT_ID()

    const sellerRows = await q(
      `SELECT id::text AS id FROM public.sellers WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1`,
      [tenant, email],
    )
    const sellerId = sellerRows[0]?.id ? String(sellerRows[0].id) : null
    if (!sellerId) return NextResponse.json({ error: "Seller not found" }, { status: 404 })

    const { refreshPackageTracking } = await import("@/lib/fulfillment/tracking")
    const result = await refreshPackageTracking(q, {
      tenantId: tenant,
      packageId: id,
      actor: { kind: "seller", sellerId },
    })
    if (!result.available) {
      return NextResponse.json(
        {
          error: "tracking_store_not_installed",
          message: "Package tracking is not enabled yet (the fulfillment store is still being installed).",
        },
        { status: 503 },
      )
    }
    if (!result.found) {
      return NextResponse.json({ error: "Package not found" }, { status: 404 })
    }
    return NextResponse.json({
      ok: true,
      packageId: id,
      refreshed: result.ok,
      ...(result.reason ? { reason: result.reason } : {}),
      ...(result.source ? { source: result.source } : {}),
      ...(result.result
        ? { action: result.result.decision.action, notified: result.result.notified }
        : {}),
    })
  } catch (e: any) {
    console.error("[seller/packages/tracking/refresh]", e?.message || e)
    return NextResponse.json({ error: "Tracking refresh failed" }, { status: 500 })
  }
}
