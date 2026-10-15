import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { parseMuxEvent, verifyMuxSignature } from "@/lib/streaming/mux"
import { resolveMuxSigningSecret } from "@/lib/streaming/mux-settings"
import { applyMuxEvent } from "@/lib/sellers/live"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// POST /api/seller/live/events — Mux's webhook door for live selling.
// Production URL: https://www.aapawz.com/api/seller/live/events
// (the www host is canonical — the apex 308-redirects to it and
// webhook validators do not follow redirects; registered in the
// platform's Mux dashboard at activation).
//
// The Zoom events discipline, Mux's signature scheme:
//   · no signing secret plugged in → 503 (honest unconfigured state)
//   · mux-signature fails verification → 403, NOTHING recorded
//   · a verified event records onto its stream record (active / idle
//     / disconnected / recording_completed / deleted, and
//     video.asset.ready attaching the replay)
//   · an unknown Mux stream id (or an event type the layer doesn't
//     consume) → 200 { matched: false }, nothing recorded — Mux
//     retries non-200s, and an event for a stream this platform
//     never provisioned is not an error.
// Event payloads carry no stream key and no credential; nothing in
// this route logs payloads.
// ---------------------------------------------------------------------------

export async function POST(req: NextRequest) {
  const signingSecret = await resolveMuxSigningSecret()
  if (!signingSecret) {
    return NextResponse.json(
      { ok: false, error: "mux_events_not_configured" },
      { status: 503 },
    )
  }
  const rawBody = await req.text()
  const signature = req.headers.get("mux-signature")
  if (!verifyMuxSignature(signingSecret, rawBody, signature)) {
    return NextResponse.json({ ok: false, error: "invalid_signature" }, { status: 403 })
  }
  let payload: unknown
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 })
  }
  const event = parseMuxEvent(payload)
  if (event.type === "other") {
    return NextResponse.json({ ok: true, matched: false, ignored: event.rawType })
  }
  try {
    const result = await withPg((c) => applyMuxEvent(c, event))
    if (!result || !result.matched) {
      return NextResponse.json({ ok: true, matched: false })
    }
    return NextResponse.json({ ok: true, matched: true, status: result.status })
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Failed to record event" },
      { status: 500 },
    )
  }
}
