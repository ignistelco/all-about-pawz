'use client'

// ---------------------------------------------------------------------------
// Seller Center → Go Live: the live-selling console.
// A seller creates a live (title + the products it promotes),
// broadcasts from the browser over WebRTC (LiveKit room = the live
// id), and the live runs ON their public storefront page and the
// /live discovery feed — viewers buy the promoted products through
// the normal product pages and checkout. Creation no longer waits
// on the legacy Mux account: a live is born 'idle' and ready, and
// the publisher-token request flips it to 'active'. States are the
// record's own: provisioning (the brief setup step), idle (ready),
// active (the seller is publishing), ended — the console never
// invents a state the record doesn't carry.
// ---------------------------------------------------------------------------

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Radio, Eye, EyeOff, Square, Plus } from "lucide-react"
import {
  SellerEmptyState,
  SellerPageHeader,
} from "@/components/pawz/seller/SellerShared"
import { WatchPlayer } from "@/components/site/watch-player"
import { LivePublisherStage, type VideoProvider } from "@/components/site/live-provider-video"
import { muxThumbnailUrl } from "@/lib/streaming/mux"
import {
  SellerLoadError,
  SellerLoading,
  StatusPill,
  fmtDateTime,
} from "@/components/pawz/seller/SellerData"

type Promotable = {
  listingId: string
  title: string
  sku: string
  brand: string | null
  eligible: boolean
  reason: string | null
}

type Live = {
  id: string
  title: string
  status: "provisioning" | "idle" | "active" | "ended"
  promotedCount: number
  mux_playback_id: string | null
  recording_playback_id: string | null
  created_at: string
  started_at: string | null
  ended_at: string | null
  replay_ready_at: string | null
}

type LiveDetail = Live & {
  featured_listing_id: string | null
  promotions: Array<{
    listingId: string
    title: string
    eligibleNow: boolean
    reason: string | null
  }>
}

type ConsoleData = {
  ok: boolean
  muxConfigured: boolean
  lives: Live[]
  promotable: Promotable[]
}

type LiveSettings = {
  videoProvider: VideoProvider
  streamUrl: string | null
}

const PROVIDER_OPTIONS: Array<{
  value: VideoProvider
  label: string
  blurb: string
}> = [
  {
    value: "livekit",
    label: "LiveKit",
    blurb: "The platform's own rooms — buyers watch a relayed stream on the feed and your live page. This is the default when you never pick.",
  },
  {
    value: "webrtc",
    label: "Standard WebRTC (no relay server)",
    blurb: "Plain browser WebRTC from your own browser, no LiveKit room and no relay. Buyers see your live listed with a direct-stream note — there is no relayed video for them to receive.",
  },
  {
    value: "bitmovin",
    label: "Bitmovin player (your own stream URL)",
    blurb: "Buyers watch through the Bitmovin player, playing the HLS/DASH stream URL you set below from your own origin. No URL, no stream — the page says so instead of showing a fake one.",
  },
]

const STATUS_COPY: Record<Live["status"], string> = {
  provisioning:
    "Setting up streaming — this clears to Ready as soon as provisioning lands.",
  idle: "Ready. Broadcast from your browser below, or reveal the ingest details for a legacy encoder stream.",
  active: "Live now on your storefront page.",
  ended: "Ended.",
}

export default function SellerLivePage() {
  const [data, setData] = useState<ConsoleData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [title, setTitle] = useState("")
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  const [openId, setOpenId] = useState<string | null>(null)
  const [detail, setDetail] = useState<LiveDetail | null>(null)
  const [ingest, setIngest] = useState<{ rtmpUrl: string; streamKey: string } | null>(null)
  const [ingestError, setIngestError] = useState<string | null>(null)
  const [ending, setEnding] = useState(false)
  const [endError, setEndError] = useState<string | null>(null)
  const [featuring, setFeaturing] = useState<string | null>(null)
  const [featureError, setFeatureError] = useState<string | null>(null)

  const [settings, setSettings] = useState<LiveSettings | null>(null)
  const [draftProvider, setDraftProvider] = useState<VideoProvider>("livekit")
  const [draftStreamUrl, setDraftStreamUrl] = useState("")
  const [savingSettings, setSavingSettings] = useState(false)
  const [settingsError, setSettingsError] = useState<string | null>(null)
  const [settingsSaved, setSettingsSaved] = useState(false)

  const featureProduct = async (liveId: string, listingId: string | null) => {
    setFeaturing(listingId ?? "clear")
    setFeatureError(null)
    try {
      const r = await fetch(`/api/seller/live/${liveId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "feature", listingId }),
      })
      const j = await r.json()
      if (!r.ok || !j.ok) throw new Error(j.error || "Failed to switch featured product")
      const d = await fetch(`/api/seller/live/${liveId}`)
      const dj = await d.json()
      if (d.ok && dj.ok) setDetail(dj.live as LiveDetail)
    } catch (e: any) {
      setFeatureError(e?.message || "Failed to switch featured product")
    } finally {
      setFeaturing(null)
    }
  }

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch("/api/seller/live")
      const j = await r.json()
      if (!r.ok || !j.ok) throw new Error(j.error || "Failed to load")
      setData(j as ConsoleData)
      setError(null)
    } catch (e: any) {
      setError(e?.message || "Failed to load")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    let cancelled = false
    fetch("/api/seller/live/settings")
      .then((r) => r.json())
      .then((j) => {
        if (cancelled || !j.ok || !j.settings) return
        const s = j.settings as LiveSettings
        setSettings(s)
        setDraftProvider(s.videoProvider)
        setDraftStreamUrl(s.streamUrl ?? "")
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const saveSettings = async () => {
    setSavingSettings(true)
    setSettingsError(null)
    setSettingsSaved(false)
    try {
      const r = await fetch("/api/seller/live/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoProvider: draftProvider,
          streamUrl: draftProvider === "bitmovin" ? draftStreamUrl.trim() : "",
        }),
      })
      const j = await r.json()
      if (!r.ok || !j.ok) throw new Error(j.error || "Failed to save video settings")
      setSettings(j.settings as LiveSettings)
      setDraftStreamUrl((j.settings as LiveSettings).streamUrl ?? "")
      setSettingsSaved(true)
    } catch (e: any) {
      setSettingsError(e?.message || "Failed to save video settings")
    } finally {
      setSavingSettings(false)
    }
  }

  const togglePick = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const create = async () => {
    setCreating(true)
    setCreateError(null)
    try {
      const r = await fetch("/api/seller/live", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, listingIds: [...picked] }),
      })
      const j = await r.json()
      if (!r.ok || !j.ok) throw new Error(j.error || "Failed to create live")
      setTitle("")
      setPicked(new Set())
      await load()
    } catch (e: any) {
      setCreateError(e?.message || "Failed to create live")
    } finally {
      setCreating(false)
    }
  }

  const openLive = async (id: string) => {
    if (openId === id) {
      setOpenId(null)
      setDetail(null)
      setIngest(null)
      return
    }
    setOpenId(id)
    setDetail(null)
    setIngest(null)
    setIngestError(null)
    try {
      const r = await fetch(`/api/seller/live/${id}`)
      const j = await r.json()
      if (r.ok && j.ok) setDetail(j.live as LiveDetail)
    } catch {
      // The list row still shows the live's own state.
    }
  }

  const revealIngest = async (id: string) => {
    setIngestError(null)
    try {
      const r = await fetch(`/api/seller/live/${id}/ingest`)
      const j = await r.json()
      if (!r.ok || !j.ok) {
        throw new Error(
          j.error === "Live not found"
            ? "Ingest isn't available yet — this live is still being set up on the platform side."
            : j.error || "Failed to load ingest",
        )
      }
      setIngest(j.ingest)
    } catch (e: any) {
      setIngestError(e?.message || "Failed to load ingest")
    }
  }

  const endLive = async (id: string) => {
    setEnding(true)
    setEndError(null)
    try {
      const r = await fetch(`/api/seller/live/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "end" }),
      })
      const j = await r.json()
      if (!r.ok || !j.ok) throw new Error(j.error || "Failed to end live")
      setIngest(null)
      await load()
      if (openId === id) {
        const d = await fetch(`/api/seller/live/${id}`)
        const dj = await d.json()
        if (d.ok && dj.ok) setDetail(dj.live as LiveDetail)
      }
    } catch (e: any) {
      // Surface it honestly — a silent swallow left the seller
      // believing the live had ended when the end call failed.
      setEndError(e?.message || "Failed to end live — please try again.")
    } finally {
      setEnding(false)
    }
  }

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Go live"
        description="Sell live from your storefront page. Viewers watch there and buy the products you promote through the normal product pages and checkout — the live promotes your marketplace listings, it isn't a separate store."
      />
      <p className="-mt-3 text-sm text-muted-foreground">
        Your banner, description and uploaded videos live under{" "}
        <Link href="/seller/shop-page" className="underline">
          Shop page
        </Link>
        .
      </p>
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : (
        <>
          <p className="rounded-lg border border-border bg-neutral-50 px-4 py-3 text-sm text-muted-foreground">
            Live video runs on the provider you pick below — LiveKit by
            default, so a live no longer waits on the old streaming account. Create a
            live, broadcast from your browser, and buyers find you on{" "}
            <Link href="/live" className="underline">
              the live discovery feed
            </Link>
            .{data.muxConfigured
              ? " The legacy streaming account is still connected for older lives and replays."
              : ""}
          </p>

          {/* ---- Video provider settings: the seller picks her own
              provider for her lives. This is HER choice, not a platform
              default imposed per live — the feed and watch page read
              it at render time. ---- */}
          <section className="space-y-3 rounded-xl border border-border bg-card p-5">
            <h3 className="font-semibold">Video provider — how your lives stream</h3>
            <p className="text-sm text-muted-foreground">
              Pick one provider for your lives. LiveKit is the default until you
              pick something else — changing this flips how your lives render on
              the discovery feed and your live page.
            </p>
            <div className="space-y-2">
              {PROVIDER_OPTIONS.map((opt) => (
                <label key={opt.value} className="flex items-start gap-2 rounded-lg border border-border p-3 text-sm">
                  <input
                    type="radio"
                    name="video-provider"
                    className="mt-0.5"
                    checked={draftProvider === opt.value}
                    onChange={() => setDraftProvider(opt.value)}
                  />
                  <span>
                    <span className="font-semibold">{opt.label}</span>
                    <span className="block text-xs text-muted-foreground">{opt.blurb}</span>
                  </span>
                </label>
              ))}
            </div>
            {draftProvider === "bitmovin" && (
              <div>
                <label className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  Your stream URL (HLS or DASH, https)
                </label>
                <input
                  value={draftStreamUrl}
                  onChange={(e) => setDraftStreamUrl(e.target.value)}
                  placeholder="https://…"
                  className="mt-1 w-full rounded border border-border bg-background p-2 font-mono text-sm"
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  This is your own origin&apos;s URL — the platform never invents one.
                  Leave it blank and buyers see a not-configured state instead of a stream.
                </p>
              </div>
            )}
            {settingsError && <p className="text-sm text-red-700">{settingsError}</p>}
            {settingsSaved && <p className="text-sm text-green-800">Video provider saved.</p>}
            <button
              onClick={saveSettings}
              disabled={savingSettings}
              className="rounded border border-border bg-card px-4 py-2 text-sm font-semibold text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-40"
            >
              {savingSettings ? "Saving…" : "Save video provider"}
            </button>
            {settings && (
              <p className="text-xs text-muted-foreground">
                Currently: {PROVIDER_OPTIONS.find((o) => o.value === settings.videoProvider)?.label ?? settings.videoProvider}
                {settings.videoProvider === "bitmovin" && settings.streamUrl ? " — stream URL set." : ""}
                {settings.videoProvider === "bitmovin" && !settings.streamUrl ? " — no stream URL set yet." : ""}
              </p>
            )}
          </section>

          {/* ---- Create ---- */}
          <section className="space-y-3 rounded-xl border border-border bg-card p-5">
            <h3 className="flex items-center gap-2 font-semibold">
              <Plus className="h-4 w-4" aria-hidden="true" /> New live
            </h3>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Live title — e.g. Fall grooming favorites, live"
              className="w-full rounded border border-border bg-background p-2 text-sm"
            />
            <div>
              <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Products this live promotes
              </p>
              {data.promotable.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">
                  No listings yet — a live promotes your approved listings, so
                  there's nothing to promote until your first listing is
                  approved.
                </p>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {data.promotable.map((p) => (
                    <li key={p.listingId} className="flex items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        disabled={!p.eligible}
                        checked={picked.has(p.listingId)}
                        onChange={() => togglePick(p.listingId)}
                      />
                      <span>
                        <span className={p.eligible ? "" : "text-muted-foreground"}>
                          {p.title}
                          {p.brand ? ` · ${p.brand}` : ""}
                        </span>
                        {!p.eligible && p.reason && (
                          <span className="block text-xs text-red-700">{p.reason}</span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {createError && <p className="text-sm text-red-700">{createError}</p>}
            <button
              onClick={create}
              disabled={creating || !title.trim() || picked.size === 0}
              className="rounded border border-border bg-card px-4 py-2 text-sm font-semibold text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-40"
            >
              {creating ? "Creating…" : "Create live"}
            </button>
          </section>

          {/* ---- Lives ---- */}
          <section className="space-y-3">
            <h3 className="font-semibold">Your lives</h3>
            {endError && <p className="text-sm text-red-700">{endError}</p>}
            {data.lives.length === 0 ? (
              <SellerEmptyState
                icon={Radio}
                title="No lives yet"
                description="Create your first live above. When it runs, it leads your public storefront page with the products you promote."
              />
            ) : (
              <ul className="space-y-3">
                {data.lives.map((live) => (
                  <li key={live.id} className="rounded-xl border border-border bg-card p-5">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-semibold">{live.title}</span>
                      <StatusPill status={live.status} />
                      <span className="text-xs text-muted-foreground">
                        {live.promotedCount} promoted product
                        {live.promotedCount === 1 ? "" : "s"} · created{" "}
                        {fmtDateTime(live.created_at)}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {STATUS_COPY[live.status]}
                      {live.status === "ended" &&
                        (live.recording_playback_id
                          ? " Its replay is on your storefront page."
                          : " No replay is attached to this live.")}
                      {live.started_at && ` Started ${fmtDateTime(live.started_at)}.`}
                      {live.ended_at && ` Ended ${fmtDateTime(live.ended_at)}.`}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        onClick={() => openLive(live.id)}
                        className="rounded border border-border px-3 py-1.5 text-xs font-semibold"
                      >
                        {openId === live.id ? "Hide details" : "Details"}
                      </button>
                      {live.status !== "ended" && (
                        <>
                          <button
                            onClick={() => {
                              if (ingest && openId === live.id) {
                                setIngest(null)
                                return
                              }
                              setOpenId(live.id)
                              void revealIngest(live.id)
                            }}
                            className="inline-flex items-center gap-1.5 rounded border border-border px-3 py-1.5 text-xs font-semibold"
                          >
                            {ingest && openId === live.id ? (
                              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            Ingest details
                          </button>
                          <button
                            onClick={() => endLive(live.id)}
                            disabled={ending}
                            className="inline-flex items-center gap-1.5 rounded border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-700 disabled:opacity-40"
                          >
                            <Square className="h-3.5 w-3.5" aria-hidden="true" />
                            End live
                          </button>
                        </>
                      )}
                    </div>
                    {openId === live.id && ingestError && (
                      <p className="mt-2 text-sm text-amber-800">{ingestError}</p>
                    )}
                    {openId === live.id && ingest && (
                      <div className="mt-3 space-y-1 rounded-lg bg-neutral-100 p-3 font-mono text-xs break-all">
                        <p>
                          <span className="font-sans font-semibold">Stream server:</span>{" "}
                          {ingest.rtmpUrl}
                        </p>
                        <p>
                          <span className="font-sans font-semibold">Stream key:</span>{" "}
                          {ingest.streamKey}
                        </p>
                        <p className="font-sans text-[11px] text-muted-foreground">
                          Your stream key is a credential — it is shown only to
                          you, only here. Anyone holding it can stream as this
                          live.
                        </p>
                      </div>
                    )}
                    {openId === live.id && detail && (
                      <div className="mt-4 space-y-4">
                        {/* Broadcast, by the seller's chosen provider:
                            LiveKit (publisher token is the go-live
                            act — the row flips to 'active' and the
                            live appears on /live), standard WebRTC
                            (getUserMedia, no relay), or Bitmovin
                            (the seller's own encoder + stream URL). */}
                        {live.status !== "ended" && (
                          <div>
                            <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                              Broadcast — {settings?.videoProvider === "webrtc" ? "standard WebRTC" : settings?.videoProvider === "bitmovin" ? "Bitmovin (your own stream)" : "LiveKit"}
                            </p>
                            <div className="mt-2">
                              <LivePublisherStage
                                liveId={live.id}
                                videoProvider={settings?.videoProvider ?? "livekit"}
                                streamUrl={settings?.streamUrl ?? null}
                              />
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">
                              When you go live here, buyers find you on{" "}
                              <Link href="/live" className="underline">
                                the live discovery feed
                              </Link>{" "}
                              and your live page.
                            </p>
                          </div>
                        )}
                        {/* Video box: the seller's own broadcast, embedded
                            here — not just ingest keys. Mux playback is
                            public; the preview appears once the stream
                            (or its replay) carries a playback id. */}
                        <div>
                          <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                            Video preview
                          </p>
                          {(() => {
                            const playbackId =
                              live.status === "ended"
                                ? live.recording_playback_id
                                : live.mux_playback_id
                            if (!playbackId) {
                              return (
                                <p className="mt-2 rounded-lg border border-border bg-neutral-50 p-4 text-sm text-muted-foreground">
                                  {live.status === "active"
                                    ? "Your stream is live on the storefront — the preview loads here as soon as Mux reports the stream."
                                    : "The video preview appears here once you start streaming — point your encoder at the ingest details above."}
                                </p>
                              )
                            }
                            return (
                              <div className="mt-2 overflow-hidden rounded-lg border border-border">
                                <WatchPlayer
                                  playbackId={playbackId}
                                  streamType={live.status === "active" ? "live" : "on-demand"}
                                  posterUrl={muxThumbnailUrl(playbackId)}
                                  title={live.title}
                                />
                              </div>
                            )
                          })()}
                          <p className="mt-1 text-xs text-muted-foreground">
                            Buyers watch the same broadcast on your storefront live page and buy from the featured product below.
                          </p>
                        </div>

                        {/* Product switcher: feature one promoted product
                            mid-live, TikTok Shop style. The featured
                            product orders first on the buyer watch page. */}
                        <div>
                          <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                            Featured product — switch it live
                          </p>
                          {featureError && <p className="mt-1 text-sm text-red-700">{featureError}</p>}
                          {detail.featured_listing_id && (
                            <p className="mt-2 text-sm">
                              <span className="font-semibold">Featured now: </span>
                              {detail.promotions.find((p) => p.listingId === detail.featured_listing_id)?.title ?? "A promoted product"}
                              <button
                                onClick={() => void featureProduct(live.id, null)}
                                disabled={featuring !== null}
                                className="ml-2 rounded border border-border px-2 py-0.5 text-xs font-semibold disabled:opacity-40"
                              >
                                Clear feature
                              </button>
                            </p>
                          )}
                          <ul className="mt-2 space-y-1.5 text-sm">
                            {detail.promotions.map((p) => {
                              const isFeatured = detail.featured_listing_id === p.listingId
                              return (
                                <li key={p.listingId} className="flex flex-wrap items-center gap-2">
                                  <span className={isFeatured ? "font-semibold" : ""}>{p.title}</span>
                                  {isFeatured && (
                                    <span className="rounded-full bg-neutral-900 px-2 py-0.5 text-[11px] font-semibold text-white">
                                      Featured
                                    </span>
                                  )}
                                  {!isFeatured && (
                                    <button
                                      onClick={() => void featureProduct(live.id, p.listingId)}
                                      disabled={!p.eligibleNow || featuring !== null}
                                      className="rounded border border-border px-2 py-0.5 text-xs font-semibold disabled:opacity-40"
                                    >
                                      {featuring === p.listingId ? "Featuring…" : "Feature this product"}
                                    </button>
                                  )}
                                  {!p.eligibleNow && p.reason && (
                                    <span className="block w-full text-xs text-red-700">
                                      No longer promotable: {p.reason}
                                    </span>
                                  )}
                                </li>
                              )
                            })}
                          </ul>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  )
}
