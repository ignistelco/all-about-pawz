// ---------------------------------------------------------------------------
// lib/livekit.ts — LIVEKIT (owner pivot 2026-10-24): the platform's OWN
// live video. Mux's free plan blocks live streams and its pair is the
// only one on file, so live video moves to LiveKit (open-source WebRTC
// SFU, sub-second latency — HLS's 15–20s delay breaks auctions/Q&A).
// SRS is the fallback ONLY if an RTMP/OBS ingest path demands it;
// this module builds LiveKit first and does not build both.
//
// SERVER-ONLY: LIVEKIT_API_KEY / LIVEKIT_API_SECRET are read here and
// NEVER reach the client. The client receives only a minted JWT (from
// POST /api/livekit/token) plus the public server URL that endpoint
// returns alongside it. A token is scoped to exactly one room, and the
// room name IS the seller_live_streams id — one LiveKit room per live
// stream, no separate room registry to drift from the live rows.
//
// Interaction (chat, bids, countdowns, viewer presence) is SEPARATE
// from video by design: Supabase Realtime Broadcast/Presence over
// WebSockets (components/site/live-interaction.tsx), tiny JSON
// payloads that never ride the video stream.
// ---------------------------------------------------------------------------

import { AccessToken } from "livekit-server-sdk"

export const LIVEKIT_ENV_DOC =
  "Set LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET (Vercel env) to a reachable LiveKit server — self-hosted via Docker or LiveKit Cloud. Without them, lives can be created and listed, but no publisher or viewer can join a room."

export function liveKitConfig(): {
  url: string
  apiKey: string
  apiSecret: string
} | null {
  const url = (process.env.LIVEKIT_URL ?? "").trim()
  const apiKey = (process.env.LIVEKIT_API_KEY ?? "").trim()
  const apiSecret = (process.env.LIVEKIT_API_SECRET ?? "").trim()
  if (!url || !apiKey || !apiSecret) return null
  return { url, apiKey, apiSecret }
}

export function isLiveKitConfigured(): boolean {
  return liveKitConfig() !== null
}

/** One LiveKit room per live stream: the room name is the stream id. */
export function liveKitRoomName(liveStreamId: string): string {
  return liveStreamId
}

export type LiveKitRole = "publisher" | "viewer"

/**
 * Mint a room token. Throws when LiveKit is unconfigured (the caller
 * answers 503 — a live is never handed a token for a server that does
 * not exist). Publisher tokens can publish + subscribe; viewer tokens
 * subscribe only and can never publish into someone else's live.
 */
export async function mintLiveKitToken(
  liveStreamId: string,
  identity: string,
  role: LiveKitRole,
): Promise<{ token: string; url: string; room: string }> {
  const cfg = liveKitConfig()
  if (!cfg) throw new Error("livekit_unconfigured")
  const room = liveKitRoomName(liveStreamId)
  const at = new AccessToken(cfg.apiKey, cfg.apiSecret, {
    identity,
    ttl: role === "publisher" ? "12h" : "6h",
  })
  at.addGrant({
    roomJoin: true,
    room,
    canPublish: role === "publisher",
    canSubscribe: true,
  })
  return { token: await at.toJwt(), url: cfg.url, room }
}
