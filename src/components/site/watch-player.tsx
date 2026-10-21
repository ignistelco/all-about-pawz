"use client"

// Watch stage player for /seller/[slug]/live — plays a Mux playback id
// (public playback, stream.mux.com HLS). Safari/iOS play HLS natively;
// everywhere else hls.js (CDN) attaches. No player package is bundled
// in this repo, so the CDN script + this island is the whole mechanism.

import Script from "next/script"
import { useEffect, useRef } from "react"

declare global {
  interface Window {
    Hls?: {
      isSupported: () => boolean
      new (config?: Record<string, unknown>): {
        loadSource: (src: string) => void
        attachMedia: (el: HTMLVideoElement) => void
        destroy: () => void
      }
    }
  }
}

export function WatchPlayer({
  playbackId,
  streamType,
  posterUrl,
  title,
}: {
  playbackId: string
  streamType: "live" | "on-demand"
  posterUrl: string | null
  title: string
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const src = `https://stream.mux.com/${playbackId}.m3u8`

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    let hls: InstanceType<NonNullable<Window["Hls"]>> | null = null
    let cancelled = false

    const attach = () => {
      if (cancelled || !videoRef.current) return
      if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = src
      } else if (window.Hls?.isSupported()) {
        hls = new window.Hls({ lowLatencyMode: streamType === "live" })
        hls.loadSource(src)
        hls.attachMedia(video)
      } else {
        video.src = src
      }
      if (streamType === "live") {
        video.play().catch(() => {
          // Autoplay with sound is blocked; retry muted (live stages
          // conventionally start muted), the viewer un-mutes.
          video.muted = true
          video.play().catch(() => {})
        })
      }
    }

    if (window.Hls || video.canPlayType("application/vnd.apple.mpegurl")) {
      attach()
    } else {
      const t = setInterval(() => {
        if (window.Hls) {
          clearInterval(t)
          attach()
        }
      }, 150)
      const stop = setTimeout(() => clearInterval(t), 6000)
      return () => {
        cancelled = true
        clearInterval(t)
        clearTimeout(stop)
        hls?.destroy()
      }
    }
    return () => {
      cancelled = true
      hls?.destroy()
    }
  }, [src, streamType])

  return (
    <>
      <Script
        src="https://cdn.jsdelivr.net/npm/hls.js@1.5.13/dist/hls.min.js"
        strategy="afterInteractive"
      />
      <video
        ref={videoRef}
        className="watch-video"
        controls
        playsInline
        preload="metadata"
        poster={posterUrl ?? undefined}
        aria-label={title}
      />
    </>
  )
}
