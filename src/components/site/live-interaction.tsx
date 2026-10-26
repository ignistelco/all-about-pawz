"use client"

// ---------------------------------------------------------------------------
// live-interaction.tsx — the interaction layer, DELIBERATELY separate
// from video (owner pivot 2026-10-24): chat, bids, countdowns and
// viewer presence ride Supabase Realtime Broadcast/Presence over
// WebSockets on one channel per live room (`live:<liveId>`), as tiny
// JSON payloads — never through the video stream, never by polling
// the video path. Viewer count comes from presence (one presence key
// per viewer tab), never from a video-path poll.
//
// Events on the channel:
//   chat      { name, text, at }            — viewer/seller messages
//   bid       { name, amountCents, at }     — a bid event, end to end
//   countdown { endsAt, label }             — seller-set countdown state
// ---------------------------------------------------------------------------

import { useEffect, useRef, useState } from "react"
import type { RealtimeChannel } from "@supabase/supabase-js"
import { createBrowserClient } from "@/lib/adportal-supabase/client"
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/adportal-supabase/env"

export const LIVE_CHANNEL = (liveId: string) => `live:${liveId}`

type ChatMsg = { name: string; text: string; at: string }
type BidEvent = { name: string; amountCents: number; at: string }

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`
}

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
  const [bids, setBids] = useState<BidEvent[]>([])
  const [countdownEndsAt, setCountdownEndsAt] = useState<string | null>(null)
  const [countdownLabel, setCountdownLabel] = useState("Auction ends in")
  const [countdownLeft, setCountdownLeft] = useState<string | null>(null)
  const [name, setName] = useState("")
  const [text, setText] = useState("")
  const [bidAmount, setBidAmount] = useState("")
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
      .on("broadcast", { event: "bid" }, ({ payload }) => {
        const p = payload as BidEvent
        if (p && typeof p.amountCents === "number") {
          setBids((prev) => [...prev.slice(-49), { name: String(p.name ?? "Viewer"), amountCents: p.amountCents, at: String(p.at ?? "") }])
        }
      })
      .on("broadcast", { event: "countdown" }, ({ payload }) => {
        const p = payload as { endsAt?: unknown; label?: unknown }
        if (p && typeof p.endsAt === "string") {
          setCountdownEndsAt(p.endsAt)
          if (typeof p.label === "string") setCountdownLabel(p.label)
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

  // Countdown ticks locally from the broadcast endsAt — the STATE
  // rides the channel, the ticking is just rendering.
  useEffect(() => {
    if (!countdownEndsAt) {
      setCountdownLeft(null)
      return
    }
    const tick = () => {
      const ms = new Date(countdownEndsAt).getTime() - Date.now()
      if (ms <= 0) {
        setCountdownLeft("Ended")
        return
      }
      const s = Math.floor(ms / 1000)
      setCountdownLeft(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`)
    }
    tick()
    const t = setInterval(tick, 1000)
    return () => clearInterval(t)
  }, [countdownEndsAt])

  if (!configured) {
    return (
      <p className="rounded-lg border border-border bg-stone-50 p-4 text-sm text-muted-foreground">
        Live chat isn&apos;t available — the platform&apos;s realtime connection isn&apos;t configured.
      </p>
    )
  }

  const send = async (event: "chat" | "bid", payload: Record<string, unknown>) => {
    const ch = channelRef.current
    if (!ch) return
    await ch.send({ type: "broadcast", event, payload })
  }

  return (
    <section aria-label="Live chat and bids" className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-semibold">Live chat</h2>
        <span className="rounded-full bg-stone-900 px-2.5 py-0.5 text-[11px] font-semibold text-white">
          {viewerCount === null ? "Counting viewers…" : `${viewerCount} watching`}
        </span>
        {countdownLeft && (
          <span className="text-sm font-semibold">
            {countdownLabel}: {countdownLeft}
          </span>
        )}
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

      {bids.length > 0 && (
        <div className="space-y-1 border-t border-border pt-3">
          <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Bids</p>
          {bids.slice(-5).map((b, i) => (
            <p key={i} className="text-sm">
              <span className="font-semibold">{b.name}</span> bid {money(b.amountCents)}
            </p>
          ))}
        </div>
      )}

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
          className="rounded border border-border bg-white px-3 py-2 text-sm font-semibold text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5"
        >
          Send
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          value={bidAmount}
          onChange={(e) => setBidAmount(e.target.value)}
          placeholder="Bid amount ($)"
          inputMode="decimal"
          className="rounded border border-border bg-background p-2 text-sm"
        />
        <button
          onClick={() => {
            const cents = Math.round(Number(bidAmount) * 100)
            if (!Number.isFinite(cents) || cents <= 0) return
            void send("bid", { name: name.trim() || "Viewer", amountCents: cents, at: new Date().toISOString() })
            setBidAmount("")
          }}
          className="rounded border border-border px-3 py-2 text-sm font-semibold"
        >
          Place bid
        </button>
      </div>
      <p className="text-xs text-muted-foreground">
        Viewer count comes from live presence on this channel — it never polls the video stream.
      </p>
    </section>
  )
}
