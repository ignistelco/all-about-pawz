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
// POST /api/seller/packages/[id]/label — buy the Shippo label for ONE
// of the signed-in seller's fulfillment packages (contract step 9).
//
// The package carries the state (step 8): only ready_for_label buys;
// a repeat call returns the stored label (no second purchase); a
// package left in label_requested by an unknown provider outcome
// reconciles with Shippo and adopts what it finds before any new
// spend. Credentials resolve through the ONE gate
// (lib/fulfillment/label.resolvePackageShippoAuth): the seller's own
// connected Shippo account (gray label) — never the house key. A
// seller without a connection gets an honest 422, not a house label.
// ============================================================================

async function authedEmail(): Promise<string | null> {
  const store = await cookies()
  const payload = verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value)
  return payload ? ((payload as any).email || "") : null
}

const q: SellerQueryFn = async (sql, params) =>
  (await pgQuery(sql, params as any[])) as Record<string, unknown>[]

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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

    const { purchaseLabelForPackage, ShippoSellerNotConnectedError } = await import(
      "@/lib/fulfillment/label"
    )
    let result: Awaited<ReturnType<typeof purchaseLabelForPackage>>
    try {
      result = await purchaseLabelForPackage(q, {
        tenantId: tenant,
        packageId: id,
        actor: { kind: "seller", sellerId },
      })
    } catch (e: any) {
      if (e instanceof ShippoSellerNotConnectedError || e?.message === "shippo_seller_not_connected") {
        return NextResponse.json(
          {
            error: "shippo_seller_not_connected",
            message:
              "Connect your Shippo account in Shipping → Carriers before buying labels — your shipments bill to your own Shippo account.",
          },
          { status: 422 },
        )
      }
      if (e?.message === "shippo_not_configured") {
        return NextResponse.json(
          { error: "shippo_not_configured", message: "Shipping is not configured yet." },
          { status: 503 },
        )
      }
      throw e
    }

    if (!result.available) {
      return NextResponse.json(
        {
          error: "label_store_not_installed",
          message: "Package labels are not enabled yet (the fulfillment store is still being installed).",
        },
        { status: 503 },
      )
    }
    if (!result.found) {
      return NextResponse.json({ error: "Package not found" }, { status: 404 })
    }
    const o = result.outcome
    if (o.ok) {
      return NextResponse.json({
        ok: true,
        packageId: id,
        outcome: o.outcome,
        state: o.state,
        label: {
          labelUrl: o.label.labelUrl,
          trackingNumber: o.label.trackingNumber,
          trackingUrl: o.label.trackingUrl,
          carrier: o.label.carrier,
          service: o.label.service,
          rateCents: o.label.rateCents,
          testMode: o.label.testMode,
        },
      })
    }
    const status =
      o.reason === "not_owner"
        ? 404
        : o.reason === "wrong_state" || o.reason === "pickup_package"
          ? 409
          : o.reason === "unknown_outcome"
            ? 502
            : o.reason === "provider_failed"
              ? 502
              : 422
    return NextResponse.json(
      { error: o.reason, message: o.message, retryable: !!o.retryable },
      { status },
    )
  } catch (e: any) {
    console.error("[seller/packages/label] purchase failed:", e?.message || e)
    return NextResponse.json({ error: "label_purchase_failed", message: e?.message || "Label purchase failed" }, { status: 502 })
  }
}
