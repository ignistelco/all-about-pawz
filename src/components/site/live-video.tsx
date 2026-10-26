"use client"

// ---------------------------------------------------------------------------
// live-video.tsx — the LiveKit viewer + publisher islands (owner pivot
// 2026-10-24). Video is WebRTC via LiveKit, NOT Mux: the client never
// sees an API key or secret — it fetches a short-lived room token
// from POST /api/livekit/token and joins the room named by the live
// stream id. When no LiveKit server is configured the token endpoint
// answers 503 and these islands render an honest idle state, never a
// fake stream, a placeholder playback id, or a spinner that pretends
// video is coming.
// ---------------------------------------------------------------------------

import { useEffect, useState } from "react"
import { LiveKitRoom, VideoConference, VideoTrack, useTracks } from "@livekit/components-react"
import { Track } from "livekit-client"
import "@livekit/components-styles"

type TokenReply =
  | { ok: true; token: string; url: string; room: string }
  | { ok: false; error: string; code?: string }

async function fetchToken(liveId: string, role: "viewer" | "publisher"): Promise<TokenReply> {
  const r = await fetch("/api/livekit/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ liveId, role }),
  })
  return (await r.json().catch(() => ({ ok: false, error: "Token request failed" }))) as TokenReply
}

function IdleBox({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div
      data-live-room="idle"
      className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-lg border border-border bg-stone-100 p-4 text-center"
    >
      <span className="rounded-full bg-stone-900 px-2.5 py-0.5 text-[11px] font-semibold text-white">
        {title}
      </span>
      {children}
    </div>
  )
}

function RemoteVideo() {
  const tracks = useTracks([Track.Source.Camera], { onlySubscribed: true })
  const track = tracks[0]
  if (!track) {
    return (
      <div className="flex aspect-video w-full items-center justify-center bg-stone-900 text-sm text-stone-300">
        Waiting for the seller&apos;s camera…
      </div>
    )
  }
  return <VideoTrack trackRef={track} className="aspect-video w-full object-cover" />
}

/** Buyer viewer: subscribes to the seller's room. Used on the /live
 *  discovery cards and the watch page. */
export function LiveViewer({ liveId, title }: { liveId: string; title: string }) {
  const [reply, setReply] = useState<TokenReply | null>(null)
  useEffect(() => {
    let cancelled = false
    fetchToken(liveId, "viewer").then((j) => {
      if (!cancelled) setReply(j)
    })
    return () => {
      cancelled = true
    }
  }, [liveId])

  if (!reply) {
    return <IdleBox title="Connecting…"><p className="text-sm text-muted-foreground">Joining {title}…</p></IdleBox>
  }
  if (!reply.ok) {
    if (reply.code === "livekit_unconfigured") {
      return (
        <IdleBox title="Video coming soon">
          <p className="text-sm text-muted-foreground">
            This seller is live, but the platform&apos;s live-video server isn&apos;t connected yet — no video can play until it is.
          </p>
        </IdleBox>
      )
    }
    return (
      <IdleBox title="Not live right now">
        <p className="text-sm text-muted-foreground">{reply.error}</p>
      </IdleBox>
    )
  }
  return (
    <div data-live-room={reply.room} className="overflow-hidden rounded-lg border border-border bg-stone-900">
      <LiveKitRoom
        token={reply.token}
        serverUrl={reply.url}
        connect
        video={false}
        audio={false}
        onDisconnected={() => setReply({ ok: false, error: "Disconnected from the live." })}
      >
        <RemoteVideo />
      </LiveKitRoom>
    </div>
  )
}

/** Seller publisher: publishes camera + mic from the browser. Minting
 *  the publisher token is itself the go-live act (the token endpoint
 *  flips the row to 'active' first). */
export function LivePublisher({ liveId }: { liveId: string }) {
  const [reply, setReply] = useState<TokenReply | null>(null)
  const [error, setError] = useState<string | null>(null)
  const start = async () => {
    setError(null)
    const j = await fetchToken(liveId, "publisher")
    if (!j.ok) setError(j.error)
    else setReply(j)
  }
  if (!reply || !reply.ok) {
    return (
      <div className="space-y-2">
        <IdleBox title="Ready to broadcast">
          <p className="text-sm text-muted-foreground">
            Broadcast from this browser — your camera and mic publish straight into the live room. Going live here also lists you on the live discovery feed.
          </p>
        </IdleBox>
        {error && <p className="text-sm text-red-700">{error}</p>}
        {reply && !reply.ok && <p className="text-sm text-red-700">{reply.error}</p>}
        <button
          onClick={() => void start()}
          className="rounded border border-border bg-white px-4 py-2 text-sm font-semibold text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5"
        >
          Go live from browser
        </button>
      </div>
    )
  }
  return (
    <div data-live-room={reply.room} className="overflow-hidden rounded-lg border border-border">
      <LiveKitRoom token={reply.token} serverUrl={reply.url} connect video audio>
        <VideoConference />
      </LiveKitRoom>
      <p className="mt-1 text-xs text-muted-foreground">
        You are live — buyers on the discovery feed and your live page are watching this room.
      </p>
    </div>
  )
}
