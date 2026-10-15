// ---------------------------------------------------------------------------
// streaming/mux.ts — Mux, the live-selling transport (Sunny, 2026-10-14
// ~19:35 CDT: Zoom handles live classroom; Mux is live selling — the
// hybrid layer over the static marketplace).
//
// DESCRIPTOR DISCIPLINE (the platform's rule, the Zoom/Connect
// pattern): the builders below are PURE — they construct the exact
// requests production will send to Mux and parse the exact responses
// production will receive. NO live Mux call is made by any code in
// this build. The live executor is ONE named seam —
// createMuxLiveStreamLive() — which throws here; production wiring
// performs: resolveMuxCredentials → the create request →
// recordProvisioning(response) in lib/sellers/live.ts.
//
// MUX'S DOCUMENTED MODEL, as built against:
//   · Create: POST https://api.mux.com/video/v1/live-streams, HTTP
//     Basic (Token ID : Token Secret). Body carries
//     playback_policy ["public"] (a public live: anyone with the
//     playback id can watch — the storefront is public) and
//     new_asset_settings.playback_policy ["public"] so the recording
//     becomes a public replay asset when the stream ends.
//     Response data: { id, stream_key, status, playback_ids: [{ id,
//     policy }] }. The stream_key is a CREDENTIAL — it provisions the
//     record and is thereafter read ONLY by the owner ingest read.
//   · Ingest: the seller pushes RTMP to Mux's global ingest with the
//     stream key — rtmps://global-live.mux.com:443/app (the standard
//     endpoint; rtmp://global-live.mux.com:5222/app is the same door
//     on the RTMP port).
//   · Webhooks: video.live_stream.active / .idle / .disconnected /
//     .recording_completed / .deleted carry the stream object;
//     video.asset.ready carries the recording asset WITH its
//     live_stream_id — that is the join that attaches the replay.
//     Deliveries are signed: header `mux-signature: t=<unix>,
//     v1=<hex>` where v1 = HMAC-SHA256("<t>.<raw body>") keyed by
//     the webhook signing secret.
//   · Playback: https://stream.mux.com/{playbackId}.m3u8 (HLS) and
//     https://image.mux.com/{playbackId}/thumbnail.jpg (poster).
// ---------------------------------------------------------------------------

import { createHmac, timingSafeEqual } from "node:crypto"
import type { MuxCredentials } from "./mux-settings"

export const MUX_INGEST_URL = "rtmps://global-live.mux.com:443/app"
export const MUX_EVENTS_ENDPOINT_PATH = "/api/seller/live/events"

export interface HttpDescriptor {
  method: string
  url: string
  headers: Record<string, string>
  body?: unknown
}

const basicAuth = (creds: MuxCredentials): string =>
  `Basic ${Buffer.from(`${creds.tokenId}:${creds.tokenSecret}`).toString("base64")}`

/** Mux create-live-stream request (secret-carrying — server-internal).
 *  Mux live streams carry no title field of their own; the platform's
 *  record (seller_live_streams.title) is the title of record, so the
 *  title is not sent. */
export function buildMuxCreateLiveStreamRequest(
  creds: MuxCredentials,
): HttpDescriptor {
  return {
    method: "POST",
    url: "https://api.mux.com/video/v1/live-streams",
    headers: {
      Authorization: basicAuth(creds),
      "Content-Type": "application/json",
    },
    body: {
      playback_policy: ["public"],
      new_asset_settings: { playback_policy: ["public"] },
      reconnect_window: 60,
      test: false,
    },
  }
}

/** Mux disable-live-stream request (the production end-live call:
 *  PUT /video/v1/live-streams/{id}/disable — the stream can no longer
 *  be streamed to; its recording still completes). */
export function buildMuxDisableLiveStreamRequest(
  creds: MuxCredentials,
  muxLiveStreamId: string,
): HttpDescriptor {
  return {
    method: "PUT",
    url: `https://api.mux.com/video/v1/live-streams/${encodeURIComponent(muxLiveStreamId)}/disable`,
    headers: { Authorization: basicAuth(creds) },
  }
}

export interface ProvisionedStream {
  muxLiveStreamId: string
  streamKey: string
  playbackId: string | null
}

export function parseMuxCreateLiveStreamResponse(json: any): ProvisionedStream {
  const data = json?.data ?? json
  const id = data?.id != null ? String(data.id) : ""
  const streamKey = typeof data?.stream_key === "string" ? data.stream_key : ""
  if (!id || !streamKey) throw new Error("mux_response_missing_id_or_stream_key")
  const playback = Array.isArray(data?.playback_ids) ? data.playback_ids : []
  const pub = playback.find((p: any) => p?.policy === "public") ?? playback[0]
  return {
    muxLiveStreamId: id,
    streamKey,
    playbackId: pub?.id != null ? String(pub.id) : null,
  }
}

export const muxPlaybackUrl = (playbackId: string): string =>
  `https://stream.mux.com/${playbackId}.m3u8`

export const muxThumbnailUrl = (playbackId: string): string =>
  `https://image.mux.com/${playbackId}/thumbnail.jpg`

// ----------------------------------------------------------------------------
// Webhook signature verification — pure. Mux signs with the header
// `mux-signature: t=<unix seconds>,v1=<hex hmac>`; the signed payload
// is "<t>.<raw body>" under HMAC-SHA256 with the signing secret.
// ----------------------------------------------------------------------------

export function buildMuxSignatureHeader(
  signingSecret: string,
  rawBody: string,
  timestampSec: number,
): string {
  const sig = createHmac("sha256", signingSecret)
    .update(`${timestampSec}.${rawBody}`)
    .digest("hex")
  return `t=${timestampSec},v1=${sig}`
}

export function verifyMuxSignature(
  signingSecret: string,
  rawBody: string,
  header: string | null | undefined,
  toleranceSec = 300,
  nowSec = Math.floor(Date.now() / 1000),
): boolean {
  if (!header) return false
  let t: string | null = null
  let v1: string | null = null
  for (const part of header.split(",")) {
    const eq = part.indexOf("=")
    if (eq < 0) continue
    const k = part.slice(0, eq).trim()
    const v = part.slice(eq + 1).trim()
    if (k === "t") t = v
    if (k === "v1" && !v1) v1 = v
  }
  if (!t || !v1) return false
  const ts = Number(t)
  if (!Number.isFinite(ts)) return false
  if (Math.abs(nowSec - ts) > toleranceSec) return false
  const expected = createHmac("sha256", signingSecret)
    .update(`${t}.${rawBody}`)
    .digest("hex")
  const a = Buffer.from(expected, "utf8")
  const b = Buffer.from(v1, "utf8")
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

// ----------------------------------------------------------------------------
// Webhook event normalization — the shapes the record acts consume.
// ----------------------------------------------------------------------------

export type MuxEvent =
  | { type: "live_stream.active"; muxLiveStreamId: string }
  | { type: "live_stream.idle"; muxLiveStreamId: string }
  | { type: "live_stream.disconnected"; muxLiveStreamId: string }
  | { type: "live_stream.recording_completed"; muxLiveStreamId: string }
  | { type: "live_stream.deleted"; muxLiveStreamId: string }
  | {
      type: "asset.ready"
      muxLiveStreamId: string
      assetId: string
      playbackId: string | null
    }
  | { type: "other"; rawType: string }

export function parseMuxEvent(json: any): MuxEvent {
  const type = typeof json?.type === "string" ? json.type : ""
  const data = json?.data ?? {}
  switch (type) {
    case "video.live_stream.active":
      return { type: "live_stream.active", muxLiveStreamId: String(data?.id ?? "") }
    case "video.live_stream.idle":
      return { type: "live_stream.idle", muxLiveStreamId: String(data?.id ?? "") }
    case "video.live_stream.disconnected":
      return { type: "live_stream.disconnected", muxLiveStreamId: String(data?.id ?? "") }
    case "video.live_stream.recording_completed":
      return { type: "live_stream.recording_completed", muxLiveStreamId: String(data?.id ?? "") }
    case "video.live_stream.deleted":
      return { type: "live_stream.deleted", muxLiveStreamId: String(data?.id ?? "") }
    case "video.asset.ready": {
      const playback = Array.isArray(data?.playback_ids) ? data.playback_ids : []
      const pub = playback.find((p: any) => p?.policy === "public") ?? playback[0]
      return {
        type: "asset.ready",
        muxLiveStreamId: String(data?.live_stream_id ?? ""),
        assetId: String(data?.id ?? ""),
        playbackId: pub?.id != null ? String(pub.id) : null,
      }
    }
    default:
      return { type: "other", rawType: type }
  }
}

/**
 * ⚠️ THE LIVE EXECUTOR SEAM — production-side, deliberately not
 * implemented in this build. Production wiring performs, server-side
 * only: resolveMuxCredentials → buildMuxCreateLiveStreamRequest →
 * the Mux call → recordProvisioning(parsed response) in
 * lib/sellers/live.ts. NO live Mux call is made by any code path in
 * this build; the seam throws so no caller can mistake a descriptor
 * for a provisioned stream.
 */
export async function createMuxLiveStreamLive(): Promise<never> {
  throw new Error(
    "mux_create_production_side: live stream creation executes server-side in production with the platform's plugged Mux credentials",
  )
}
