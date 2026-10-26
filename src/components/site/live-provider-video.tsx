"use client"

// ---------------------------------------------------------------------------
// live-provider-video.tsx — the per-seller video-provider surfaces
// (owner ruling 2026-10-24). LiveKit stays an option, not the only
// path; the seller's choice (seller_live_settings, read by the feed
// and watch page at render time) decides which island renders:
//
//   livekit  → the shipped LiveKit viewer/publisher (live-video.tsx).
//   bitmovin → the Bitmovin player over the seller's OWN HLS/DASH
//     stream URL. No URL → an honest not-configured state, never a
//     fake stream, never a placeholder URL. No Bitmovin player
//     license key (env BITMOVIN_LICENSE_KEY, a domain-restricted
//     public player key by Bitmovin's own design — it is meant to be
//     embedded in client player config) → an honest not-licensed
//     state, never a player that cannot play.
//   webrtc   → standard browser WebRTC, NO SFU. The seller publishes
//     from her own browser via getUserMedia; there is no relay, so
//     viewers are NOT handed a relayed stream — the viewer surface
//     says so plainly, with its limits. This is deliberately NOT
//     LiveKit relabelled: LiveKit is a WebRTC SFU with a server;
//     this path has neither.
//
// Nothing here touches live-interaction.tsx (chat + viewer count
// stay provider-independent, on Supabase Realtime).
// ---------------------------------------------------------------------------

import { useEffect, useRef, useState } from "react"
import Script from "next/script"
import { LiveViewer, LivePublisher } from "@/components/site/live-video"
import { WatchPlayer } from "@/components/site/watch-player"
import { muxThumbnailUrl } from "@/lib/streaming/mux"

export type VideoProvider = "livekit" | "webrtc" | "bitmovin"

const BITMOVIN_CDN = "https://cdn.jsdelivr.net/npm/bitmovin-player@8/bitmovinplayer.js"

declare global {
  interface Window {
    bitmovin?: {
      player: {
        Player: new (
          container: HTMLElement,
          config: Record<string, unknown>,
        ) => {
          load: (source: Record<string, unknown>) => Promise<unknown>
          destroy: () => Promise<unknown> | void
          on: (event: string, cb: (...args: unknown[]) => void) => void
        }
        PlayerEvent?: Record<string, string>
      }
    }
  }
}

function NoteBox({
  title,
  provider,
  children,
}: {
  title: string
  provider: VideoProvider
  children?: React.ReactNode
}) {
  return (
    <div
      data-video-provider={provider}
      className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-lg border border-border bg-stone-100 p-4 text-center"
    >
      <span className="rounded-full bg-stone-900 px-2.5 py-0.5 text-[11px] font-semibold text-white">
        {title}
      </span>
      {children}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Bitmovin viewer
// ---------------------------------------------------------------------------

export function BitmovinPlayer({
  streamUrl,
  licenseKey,
  title,
}: {
  streamUrl: string | null
  licenseKey: string | null
  title: string
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [scriptReady, setScriptReady] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!streamUrl || !licenseKey || !scriptReady) return
    const container = containerRef.current
    const Bitmovin = window.bitmovin
    if (!container || !Bitmovin) return
    type BitmovinInstance = {
      load: (source: Record<string, unknown>) => Promise<unknown>
      destroy: () => Promise<unknown> | void
    }
    let player: BitmovinInstance | null = null
    let cancelled = false
    try {
      const p = new Bitmovin.player.Player(container, {
        key: licenseKey,
        playback: { muted: true, autoplay: false },
      }) as unknown as BitmovinInstance
      player = p
      const source = streamUrl.toLowerCase().includes(".mpd")
        ? { dash: streamUrl, title }
        : { hls: streamUrl, title }
      p.load(source).catch((e: unknown) => {
        if (!cancelled) {
          setError(
            `Bitmovin couldn't play this stream URL${e instanceof Error && e.message ? ` (${e.message})` : ""}. The URL may be offline or not a playable HLS/DASH stream — nothing else is shown in its place.`,
          )
        }
      })
    } catch (e) {
      if (!cancelled) {
        setError(
          `Bitmovin couldn't start${e instanceof Error && e.message ? ` (${e.message})` : ""}.`,
        )
      }
    }
    return () => {
      cancelled = true
      if (player?.destroy) void Promise.resolve(player.destroy()).catch(() => {})
    }
  }, [streamUrl, licenseKey, scriptReady, title])

  if (!streamUrl) {
    return (
      <NoteBox title="Stream not configured" provider="bitmovin">
        <p className="text-sm text-muted-foreground" data-bitmovin-state="no-url">
          This seller chose the Bitmovin player but hasn&apos;t added a stream URL yet, so there
          is no stream to play here. No placeholder video is shown.
        </p>
      </NoteBox>
    )
  }
  if (!licenseKey) {
    return (
      <NoteBox title="Bitmovin player not connected" provider="bitmovin">
        <p className="text-sm text-muted-foreground" data-bitmovin-state="no-license">
          This seller streams through Bitmovin and has set a stream URL, but the
          platform&apos;s Bitmovin player license isn&apos;t connected yet, so the player
          can&apos;t start. No video is faked in its place.
        </p>
      </NoteBox>
    )
  }
  if (error) {
    return (
      <NoteBox title="Stream unavailable" provider="bitmovin">
        <p className="text-sm text-muted-foreground">{error}</p>
      </NoteBox>
    )
  }
  return (
    <div data-video-provider="bitmovin">
      <Script src={BITMOVIN_CDN} strategy="afterInteractive" onLoad={() => setScriptReady(true)} />
      <div ref={containerRef} className="aspect-video w-full overflow-hidden rounded-lg border border-border bg-stone-900" />
      {!scriptReady && (
        <p className="mt-1 text-xs text-muted-foreground">Loading the Bitmovin player…</p>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Standard WebRTC — seller publisher (getUserMedia, no SFU) + viewer note
// ---------------------------------------------------------------------------

export function WebRtcPublisher({ liveId }: { liveId: string }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [live, setLive] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const stop = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setLive(false)
  }

  useEffect(
    () => () => {
      streamRef.current?.getTracks().forEach((t) => t.stop())
    },
    [],
  )

  const start = async () => {
    setError(null)
    setBusy(true)
    try {
      // The go-live act: flip the row to 'active' so the feed lists
      // this live. LiveKit tokens are NOT minted for this provider.
      const r = await fetch(`/api/seller/live/${liveId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start" }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || !j.ok) throw new Error(j.error || "Couldn't mark this live as started.")
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("This browser doesn't support camera capture (getUserMedia).")
      }
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
      streamRef.current = stream
      if (videoRef.current) videoRef.current.srcObject = stream
      setLive(true)
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Couldn't start the camera.",
      )
    } finally {
      setBusy(false)
    }
  }

  if (!live) {
    return (
      <div className="space-y-2">
        <NoteBox title="Ready to broadcast (standard WebRTC)" provider="webrtc">
          <p className="text-sm text-muted-foreground">
            Broadcast from this browser with plain WebRTC — no LiveKit room, no
            relay server. Your camera and mic run here, in this browser.
          </p>
          <p className="text-xs text-muted-foreground">
            Limit, stated plainly: without a relay server there is no stream for
            remote viewers to receive — buyers see this live listed with a note
            that it is a direct browser stream. For a relayed stream viewers can
            watch, pick LiveKit in your video settings instead.
          </p>
        </NoteBox>
        {error && <p className="text-sm text-red-700">{error}</p>}
        <button
          onClick={() => void start()}
          disabled={busy}
          className="rounded border border-border bg-white px-4 py-2 text-sm font-semibold text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-40"
        >
          {busy ? "Starting…" : "Go live from browser (WebRTC)"}
        </button>
      </div>
    )
  }
  return (
    <div data-video-provider="webrtc" className="space-y-2">
      <div className="overflow-hidden rounded-lg border border-border bg-stone-900">
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <video ref={videoRef} autoPlay playsInline muted className="aspect-video w-full object-cover" />
      </div>
      <p className="text-xs text-muted-foreground">
        You are live via standard WebRTC from this browser — no relay server.
        Buyers see this live listed on the discovery feed with a direct-stream
        note. End the live below when you finish.
      </p>
      <button
        onClick={stop}
        className="rounded border border-border px-4 py-2 text-sm font-semibold"
      >
        Stop camera
      </button>
    </div>
  )
}

function WebRtcViewerNote({ title }: { title: string }) {
  return (
    <NoteBox title="Live via direct WebRTC" provider="webrtc">
      <p className="text-sm text-muted-foreground">
        {title} is broadcasting with standard WebRTC straight from their browser —
        there is no relay server, so there is no relayed video to play here.
        Visit their store to shop what they&apos;re showing.
      </p>
    </NoteBox>
  )
}

// ---------------------------------------------------------------------------
// Switches: one place decides what a live renders as, everywhere.
// ---------------------------------------------------------------------------

/** Buyer stage for one live: provider first, legacy Mux playback only
 *  for a LiveKit live that carries one (replays keep their own path
 *  and never reach this component for a live stage). */
export function LiveStage({
  liveId,
  title,
  videoProvider,
  streamUrl,
  bitmovinLicenseKey,
  playbackId,
}: {
  liveId: string
  title: string
  videoProvider: VideoProvider
  streamUrl: string | null
  bitmovinLicenseKey: string | null
  playbackId: string | null
}) {
  if (videoProvider === "bitmovin") {
    return <BitmovinPlayer streamUrl={streamUrl} licenseKey={bitmovinLicenseKey} title={title} />
  }
  if (videoProvider === "webrtc") {
    return <WebRtcViewerNote title={title} />
  }
  if (playbackId) {
    return (
      <div data-video-provider="livekit">
        <WatchPlayer
          playbackId={playbackId}
          streamType="live"
          posterUrl={muxThumbnailUrl(playbackId)}
          title={title}
        />
      </div>
    )
  }
  return (
    <div data-video-provider="livekit">
      <LiveViewer liveId={liveId} title={title} />
    </div>
  )
}

/** Seller console publisher for one live, by the seller's provider.
 *  Bitmovin has no browser publisher: the seller publishes from her
 *  own encoder to the origin serving her stream URL, and marks the
 *  live started here so buyers are sent to the Bitmovin player. */
export function LivePublisherStage({
  liveId,
  videoProvider,
  streamUrl,
}: {
  liveId: string
  videoProvider: VideoProvider
  streamUrl: string | null
}) {
  const [started, setStarted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (videoProvider === "webrtc") {
    return <WebRtcPublisher liveId={liveId} />
  }
  if (videoProvider === "bitmovin") {
    const goLive = async () => {
      setError(null)
      setBusy(true)
      try {
        const r = await fetch(`/api/seller/live/${liveId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "start" }),
        })
        const j = await r.json().catch(() => ({}))
        if (!r.ok || !j.ok) throw new Error(j.error || "Couldn't mark this live as started.")
        setStarted(true)
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't mark this live as started.")
      } finally {
        setBusy(false)
      }
    }
    return (
      <div className="space-y-2" data-video-provider="bitmovin">
        <NoteBox title="Bitmovin — your own stream" provider="bitmovin">
          <p className="text-sm text-muted-foreground">
            Buyers watch through the Bitmovin player on your live page. Publish
            from your own encoder to the origin that serves your stream URL —
            this console does not publish video itself.
          </p>
          {streamUrl ? (
            <p className="font-mono text-xs break-all text-muted-foreground">{streamUrl}</p>
          ) : (
            <p className="text-sm text-amber-800" data-bitmovin-state="no-url">
              No stream URL is set yet — add one in your video settings below, or
              buyers will see a not-configured state instead of a stream.
            </p>
          )}
          {started && (
            <p className="text-sm text-green-800">
              You&apos;re listed live — buyers on the discovery feed and your live page
              get the Bitmovin player for your stream URL.
            </p>
          )}
        </NoteBox>
        {error && <p className="text-sm text-red-700">{error}</p>}
        <button
          onClick={() => void goLive()}
          disabled={busy || !streamUrl}
          className="rounded border border-border bg-white px-4 py-2 text-sm font-semibold text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-40"
        >
          {busy ? "Starting…" : started ? "Listed live" : "Go live (Bitmovin stream)"}
        </button>
      </div>
    )
  }
  return <LivePublisher liveId={liveId} />
}
