import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  applyZoomEvent,
  listZoomWebhookCandidates,
  verifyZoomSignature,
  zoomWebhookCrcResponse,
} from "@/lib/telemedicine/video-events"
import { fetchConsultEncounterLive } from "@/lib/telemedicine/video-encounter"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/telemed/video/events — §2.4.2: Zoom event subscriptions
// for the §2.4.1 video provider plug (the production URL the admin
// pastes into the Zoom app is https://aapawz.com/api/telemed/video/events).
//
// Unauthenticated BY DESIGN — the credential on this door is the
// subscription's Secret Token itself, held write-only on the
// tenant's telemed_video_settings row (zoom_webhook_secret_token,
// 20261066). Every delivery is verified against it before anything
// is recorded:
//   · endpoint.url_validation → the CRC answer (HMAC-SHA256 of the
//     plainToken), so Zoom can validate this URL when the admin
//     saves the subscription.
//   · any other event → x-zm-signature must verify as
//     'v0=' + HMAC-SHA256(`v0:{x-zm-request-timestamp}:{raw body}`)
//     against a configured tenant's token; the verifying token
//     names the tenant, and the event is applied only inside it.
// Refusals are honest: no token configured anywhere → 503 (the B14
// inbound precedent); a signature that verifies against no tenant →
// 403 and NOTHING is recorded; a verified event naming no recorded
// meeting → 200 with matched:false (Zoom retries non-200s; an
// unmatched delivery is not an error) and NOTHING is recorded.
// Google Meet has no equivalent subscription in this leg — this
// endpoint is Zoom-scoped.
// ============================================================================

export async function POST(req: NextRequest) {
  const rawBody = await req.text()
  let body: { event?: unknown; payload?: unknown }
  try {
    body = JSON.parse(rawBody) as { event?: unknown; payload?: unknown }
  } catch {
    return NextResponse.json(
      { ok: false, error: "invalid_json" },
      { status: 400 },
    )
  }
  const event = typeof body.event === "string" ? body.event : ""
  const payload =
    typeof body.payload === "object" && body.payload !== null
      ? (body.payload as Record<string, unknown>)
      : {}

  const result = await withPg(async (client) => {
    const candidates = await listZoomWebhookCandidates(client)
    if (candidates.length === 0) return { kind: "unconfigured" as const }

    if (event === "endpoint.url_validation") {
      const plainToken = payload.plainToken
      if (typeof plainToken !== "string" || plainToken.length === 0) {
        return { kind: "bad_request" as const }
      }
      // The CRC request carries no signature — with more than one
      // Zoom-configured tenant there is no honest way to know whose
      // validation this is. Refuse rather than guess.
      if (candidates.length > 1) return { kind: "ambiguous" as const }
      return {
        kind: "crc" as const,
        body: zoomWebhookCrcResponse(plainToken, candidates[0].secretToken),
      }
    }

    const signature = req.headers.get("x-zm-signature")
    const timestamp = req.headers.get("x-zm-request-timestamp")
    if (!signature || !timestamp) return { kind: "forbidden" as const }
    const tenant = candidates.find((c) =>
      verifyZoomSignature(c.secretToken, timestamp, rawBody, signature),
    )
    if (!tenant) return { kind: "forbidden" as const }

    const outcome = await applyZoomEvent(client, {
      tenantId: tenant.tenantId,
      event,
      payload,
      req,
    })
    // §2.4 encounter leg: once Zoom reports the recording is complete,
    // fetch the encounter (chat transcript + attendance) onto the
    // consult record. FAIL-SOFT by design: the webhook's answer to
    // Zoom never depends on the fetch — a failed fetch records
    // nothing false, and a redelivery re-runs it (both record acts
    // converge). The fetch gates on the ended stamp meeting.ended
    // recorded, so an out-of-order delivery simply records nothing.
    if (event === "recording.completed" && outcome.matched && outcome.sessionId) {
      try {
        await fetchConsultEncounterLive(client, {
          tenantId: tenant.tenantId,
          sessionId: outcome.sessionId,
          actorId: null,
          actorType: "zoom_webhook",
          req,
        })
      } catch (err) {
        console.error(
          "[telemed video] encounter fetch threw (non-fatal):",
          err instanceof Error ? err.message : "unknown",
        )
      }
    }
    return { kind: "event" as const, outcome }
  })

  if (!result) {
    return NextResponse.json(
      { ok: false, error: "Database unavailable." },
      { status: 503 },
    )
  }
  switch (result.kind) {
    case "unconfigured":
      return NextResponse.json(
        { ok: false, error: "video_events_not_configured" },
        { status: 503 },
      )
    case "ambiguous":
      return NextResponse.json(
        { ok: false, error: "video_events_ambiguous_tenant" },
        { status: 503 },
      )
    case "bad_request":
      return NextResponse.json(
        { ok: false, error: "missing_plain_token" },
        { status: 400 },
      )
    case "forbidden":
      return NextResponse.json(
        { ok: false, error: "invalid_signature" },
        { status: 403 },
      )
    case "crc":
      return NextResponse.json(result.body, { status: 200 })
    case "event":
      return NextResponse.json(
        { ok: true, matched: result.outcome.matched, action: result.outcome.action },
        { status: 200 },
      )
  }
}
