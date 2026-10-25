import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/pawz-auth"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { fetchLiveTracking } from "@/lib/tracking"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/customer/orders/tracking?tn=<tracking number>&carrier=<carrier>
// Live order tracking (§2.10, §6.9). The stored tracking_status was the
// only status the portal could show; this leg asks the carrier's own
// API (lib/tracking adapters) for the live status + scan events and
// persists what the carrier said back onto the order row
// (tracking_status + metadata.tracking), so every surface that reads
// the order — this page, the dashboard tracker, Order History — shows
// the carrier's status, stamped with when it was checked.
// Ownership: the tracking number must belong to one of the SESSION
// customer's orders (parent or split child) or the request is refused.
// When a carrier's API key is not provisioned the response says so
// (live.configured=false) and the stored status stands.
// ============================================================================

export async function GET(req: NextRequest) {
  const payload = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value)
  const email = payload?.email?.toLowerCase()
  if (!email) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  const tn = req.nextUrl.searchParams.get("tn")?.trim()
  const carrierParam = req.nextUrl.searchParams.get("carrier") || ""
  if (!tn) return NextResponse.json({ error: "tn is required." }, { status: 400 })
  const tenant = TENANT_ID()

  // withPg returns null when the QUERY ITSELF failed (it swallows the
  // error), which is NOT the same as "no such order". The two outcomes
  // are kept apart: a failed read is a 500 (the read throws — never a
  // designed refusal), a successful read with no row is the genuine
  // ownership 404. (Cold-start connections intermittently failed this
  // lookup and the portal told a customer their own tracking number
  // "isn't on one of your orders".)
  const lookup = await withPg(async (c) => {
    const { rows } = await c.query(
      `SELECT id, carrier, tracking_status, metadata FROM public.commerce_orders
        WHERE tenant_id = $1 AND tracking_number = $2
          AND (lower(customer_email) = $3 OR lower(email) = $3)
        LIMIT 1`,
      [tenant, tn, email],
    )
    return { order: rows[0] ?? null }
  })
  if (!lookup) return NextResponse.json({ error: "Tracking is unavailable right now — try again in a moment." }, { status: 500 })
  const order = lookup.order
  if (!order) return NextResponse.json({ error: "That tracking number isn't on one of your orders." }, { status: 404 })

  const live = await fetchLiveTracking(carrierParam || order.carrier, tn)

  // Persist the carrier's answer so the stored surfaces advance too.
  if (live?.configured && live.status) {
    await withPg(async (c) => {
      const meta = { ...((order.metadata || {}) as Record<string, unknown>) }
      meta.tracking = {
        live_status: live.status,
        events: live.events.slice(0, 25),
        last_checked_at: live.checkedAt,
        carrier: live.carrier,
      }
      await c.query(
        `UPDATE public.commerce_orders SET tracking_status = $2, metadata = $3::jsonb, updated_at = now() WHERE id = $1`,
        [order.id, live.status, JSON.stringify(meta)],
      )
    }).catch(() => {})
  }

  return NextResponse.json({
    trackingNumber: tn,
    carrier: live?.carrier || order.carrier || null,
    storedStatus: order.tracking_status || null,
    live: live
      ? {
          configured: live.configured,
          status: live.status,
          events: live.events,
          checkedAt: live.checkedAt,
        }
      : null,
  })
}
