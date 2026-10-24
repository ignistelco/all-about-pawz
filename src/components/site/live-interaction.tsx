"use client"

// ---------------------------------------------------------------------------
// live-interaction.tsx — the interaction layer, DELIBERATELY separate
// from video (owner pivot 2026-10-24): chat and viewer presence ride
// Supabase Realtime Broadcast/Presence over WebSockets on one channel
// per live room (`live:<liveId>`), as tiny JSON payloads — never
// through the video stream, never by polling the video path. Viewer
// count comes from presence (one presence key per viewer tab), never
// from a video-path poll.
//
// V1 scope cut (owner, 2026-10-24): NO auction. The seller talks and
// shows products; buying happens through the link to the seller's
// store / the featured product, not in-live bidding. No bid event is
// sent, handled, or rendered here.
//
// Events on the channel:
//   chat      { name, text, at }            — viewer/seller messages
// ---------------------------------------------------------------------------

import { useEffect, useRef, useState } from "react"
import type { RealtimeChannel } from "@supabase/supabase-js"
import { createBrowserClient } from "@/lib/adportal-supabase/client"
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/adportal-supabase/env"

export const LIVE_CHANNEL = (liveId: string) => `live:${liveId}`

type ChatMsg = { name: string; text: string; at: string }

/** Presence-only viewer count for a discovery-feed card: subscribes
 *  to the same `live:<liveId>` channel and counts presence keys —
 *  no chat UI, no polling, no video-path touch. */
export function LiveViewerCount({ liveId }: { liveId: string }) {
  const configured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)
  const [count, setCount] = useState<number | null>(null)
  useEffect(() => {
    if (!configured) return
    const supabase = createBrowserClient()
    const channel = supabase.channel(LIVE_CHANNEL(liveId), {
      config: { presence: { key: `viewer-${Math.random().toString(36).slice(2, 10)}` } },
    })
    const sync = () => {
      const state = channel.presenceState() as Record<string, unknown[]>
      setCount(Object.keys(state).length)
    }
    channel
      .on("presence", { event: "sync" }, sync)
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await channel.track({ viewing: true, at: new Date().toISOString() })
          sync()
        }
      })
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [liveId, configured])
  if (!configured || count === null) return null
  return <span>{count} watching</span>
}

export function LiveInteraction({ liveId }: { liveId: string }) {
  const configured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)
  const [viewerCount, setViewerCount] = useState<number | null>(null)
  const [chats, setChats] = useState<ChatMsg[]>([])
  const [name, setName] = useState("")
  const [text, setText] = useState("")
  const channelRef = useRef<RealtimeChannel | null>(null)

  useEffect(() => {
    if (!configured) return
    const supabase = createBrowserClient()
    const channel = supabase.channel(LIVE_CHANNEL(liveId), {
      config: { broadcast: { self: true }, presence: { key: `viewer-${Math.random().toString(36).slice(2, 10)}` } },
    })
    channelRef.current = channel
    const syncPresence = () => {
      const state = channel.presenceState() as Record<string, unknown[]>
      setViewerCount(Object.keys(state).length)
    }
    channel
      .on("broadcast", { event: "chat" }, ({ payload }) => {
        const p = payload as ChatMsg
        if (p && typeof p.text === "string") {
          setChats((prev) => [...prev.slice(-99), { name: String(p.name ?? "Viewer"), text: p.text, at: String(p.at ?? "") }])
        }
      })
      .on("presence", { event: "sync" }, syncPresence)
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await channel.track({ viewing: true, at: new Date().toISOString() })
          syncPresence()
        }
      })
    return () => {
      void supabase.removeChannel(channel)
      channelRef.current = null
    }
  }, [liveId, configured])

  if (!configured) {
    return (
      <p className="rounded-lg border border-border bg-stone-50 p-4 text-sm text-muted-foreground">
        Live chat isn&apos;t available — the platform&apos;s realtime connection isn&apos;t configured.
      </p>
    )
  }

  const send = async (event: "chat", payload: Record<string, unknown>) => {
    const ch = channelRef.current
    if (!ch) return
    await ch.send({ type: "broadcast", event, payload })
  }

  return (
    <section aria-label="Live chat" className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-semibold">Live chat</h2>
        <span className="rounded-full bg-stone-900 px-2.5 py-0.5 text-[11px] font-semibold text-white">
          {viewerCount === null ? "Counting viewers…" : `${viewerCount} watching`}
        </span>
      </div>

      <div className="max-h-64 space-y-1.5 overflow-y-auto">
        {chats.length === 0 ? (
          <p className="text-sm text-muted-foreground">No messages yet — say hello.</p>
        ) : (
          chats.map((m, i) => (
            <p key={i} className="text-sm">
              <span className="font-semibold">{m.name}: </span>
              {m.text}
            </p>
          ))
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your name"
          className="rounded border border-border bg-background p-2 text-sm"
        />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Message…"
          className="flex-1 rounded border border-border bg-background p-2 text-sm"
          onKeyDown={(e) => {
            if (e.key === "Enter" && text.trim()) {
              void send("chat", { name: name.trim() || "Viewer", text: text.trim(), at: new Date().toISOString() })
              setText("")
            }
          }}
        />
        <button
          onClick={() => {
            if (!text.trim()) return
            void send("chat", { name: name.trim() || "Viewer", text: text.trim(), at: new Date().toISOString() })
            setText("")
          }}
          className="rounded bg-stone-900 px-3 py-2 text-sm font-semibold text-white"
        >
          Send
        </button>
      </div>
      <p className="text-xs text-muted-foreground">
        Viewer count comes from live presence on this channel — it never polls the video stream.
      </p>
    </section>
  )
}
