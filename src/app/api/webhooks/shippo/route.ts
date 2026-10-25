import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import type { SellerQueryFn } from "@/lib/sellers/attribution"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/webhooks/shippo — Shippo tracking webhook intake
// (Marketplace Closed-Loop Commerce contract, step 10).
//
// Shippo posts track_updated events as a parcel moves. Shippo does
// NOT sign webhook payloads, so the posture matches the provider:
//   • when SHIPPO_WEBHOOK_SECRET is configured, the request must
//     carry it (?secret= or the x-shippo-webhook-secret header) —
//     configure the same value in the Shippo dashboard webhook URL;
//   • in all cases the payload is treated as a HINT, never as
//     truth: the ingest re-reads the authoritative track state
//     from Shippo on the package's own credential before applying
//     (lib/fulfillment/tracking.ingestShippoTrackingWebhook), and
//     the monotonic idempotent writer guards what lands either way.
//
// Responses: a body we cannot use (not JSON, not a track update)
// is a 400 — Shippo should fix its config, not retry forever. A
// tracking number we never labeled acks 200 as ignored (retrying
// will never make it ours). Durable-handling failures answer 500
// so Shippo retries — the ingest is idempotent, so a retry is
// safe. Pre-cutover (plan store uninstalled) acks 200 as
// store-absent: there is nothing to write to yet, and a retry storm
// against an uninstalled store helps nobody.
// ============================================================================

const q: SellerQueryFn = async (sql, params) =>
  (await pgQuery(sql, params as any[])) as Record<string, unknown>[]

export async function POST(req: NextRequest) {
  const secret = process.env.SHIPPO_WEBHOOK_SECRET
  if (secret) {
    const provided =
      req.nextUrl.searchParams.get("secret") || req.headers.get("x-shippo-webhook-secret") || ""
    if (provided !== secret) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
  }

  let payload: unknown
  try {
    payload = await req.json()
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 })
  }

  try {
    const { ingestShippoTrackingWebhook } = await import("@/lib/fulfillment/tracking")
    const out = await ingestShippoTrackingWebhook(q, payload)
    if (!out.handled && out.reason === "unrecognized") {
      return NextResponse.json({ error: "Not a tracking update" }, { status: 400 })
    }
    return NextResponse.json({
      ok: true,
      handled: out.handled,
      ...(out.reason ? { reason: out.reason } : {}),
      ...(out.confirmed !== undefined ? { confirmed: out.confirmed } : {}),
      ...(out.result
        ? {
            action: out.result.decision.action,
            notified: out.result.notified,
          }
        : {}),
    })
  } catch (e: any) {
    console.error("[webhooks/shippo] ingest failed:", e?.message || e)
    return NextResponse.json({ error: "Ingest failed — retry" }, { status: 500 })
  }
}
