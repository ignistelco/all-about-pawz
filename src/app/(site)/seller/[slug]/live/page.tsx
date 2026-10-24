import { notFound } from "next/navigation"
import type { Metadata } from "next"
import Link from "next/link"
import { resolveShopSeller } from "@/lib/sellers/shop-grid"
import { loadSellerLiveFace, type PublicLive } from "@/lib/sellers/live"
import { muxThumbnailUrl } from "@/lib/streaming/mux"
import { pgQuery } from "@/lib/pg"
import { TENANT_ID, withPg } from "@/lib/crm/enterprise"
import { WatchPlayer } from "@/components/site/watch-player"
import { LiveStage, type VideoProvider } from "@/components/site/live-provider-video"
import { LiveInteraction } from "@/components/site/live-interaction"

// See /live: Bitmovin's player license key is a domain-restricted
// public player key, not an API secret. Absent → Bitmovin lives show
// the honest not-connected state.
const BITMOVIN_LICENSE_KEY = process.env.BITMOVIN_LICENSE_KEY?.trim() || null
import "./seller-live.css"

// Chrome: the (site) layout wraps this page in DesignChrome, exactly
// like the seller shop page itself — no chrome is added here.

// ---------------------------------------------------------------------------
// /seller/[slug]/live — the dedicated WATCH page (owner directive
// 2026-10-21). One seller, one stage: when the seller is live the whole
// page is the broadcast; when they're not, the newest replay (or a
// chosen one via ?v=<sessionId>) takes the same stage, with past
// broadcasts below — the YouTube pattern. Uploaded shop videos can be
// featured via ?pv=<muxPlaybackId>. The seller shop page's Live &
// Replays section links HERE — never out to a raw stream URL.
// ---------------------------------------------------------------------------

type Params = {
  params: Promise<{ slug: string }>
  searchParams?: Promise<{ v?: string; pv?: string }>
}

type ShopVideo = { title: string; playbackId: string }

type Feature = {
  kind: "live" | "replay" | "video"
  id: string
  title: string
  playbackId: string | null
  startedAt: string | null
  endedAt: string | null
  videoProvider: VideoProvider
  streamUrl: string | null
  products: PublicLive["products"]
}

async function loadShopVideos(sellerId: string): Promise<ShopVideo[]> {
  const rows = await pgQuery<{ title: string; playback_id: string }>(
    `SELECT title, playback_id
       FROM public.seller_shop_videos
      WHERE seller_id = $1::uuid AND status = 'ready' AND playback_id IS NOT NULL
      ORDER BY created_at DESC
      LIMIT 12`,
    [sellerId],
  )
  return rows.map((r) => ({ title: r.title, playbackId: r.playback_id }))
}

function priceLabel(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`
}

function dateLabel(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params
  const { isPublic, seller } = await resolveShopSeller(slug)
  const name = isPublic && seller ? seller.displayName : "Seller"
  return {
    title: `${name} — Live & Replays | All About Pawz`,
    description: `Watch ${name} live on All About Pawz, or catch up on past broadcasts.`,
  }
}

export default async function SellerWatchPage({ params, searchParams }: Params) {
  const { slug } = await params
  const sp = (await searchParams) ?? {}
  const { isPublic, seller } = await resolveShopSeller(slug)
  if (!isPublic || !seller) notFound()

  const face = await withPg((c) => loadSellerLiveFace(c, TENANT_ID(), seller.id))
  const videos = await loadShopVideos(seller.id)

  const active = face?.active ?? null
  const next = face?.next ?? null
  const replays = face?.replays ?? []

  // Feature resolution: an explicitly chosen replay (?v=) or uploaded
  // video (?pv=) wins; otherwise the live broadcast; otherwise the
  // newest replay; otherwise the newest uploaded video.
  let feature: Feature | null = null
  if (sp.pv) {
    const vid = videos.find((v) => v.playbackId === sp.pv)
    if (vid) feature = { kind: "video", id: "", title: vid.title, playbackId: vid.playbackId, startedAt: null, endedAt: null, videoProvider: "livekit", streamUrl: null, products: [] }
  }
  if (!feature && sp.v) {
    const sess = [active, ...replays].find((s): s is PublicLive => !!s && s.id === sp.v)
    if (sess) {
      feature = {
        kind: sess.id === active?.id ? "live" : "replay",
        id: sess.id,
        title: sess.title,
        playbackId: sess.playbackId,
        startedAt: sess.startedAt,
        endedAt: sess.endedAt,
        videoProvider: sess.videoProvider,
        streamUrl: sess.streamUrl,
        products: sess.products,
      }
    }
  }
  if (!feature && active) {
    feature = { kind: "live", id: active.id, title: active.title, playbackId: active.playbackId, startedAt: active.startedAt, endedAt: active.endedAt, videoProvider: active.videoProvider, streamUrl: active.streamUrl, products: active.products }
  }
  if (!feature && replays.length > 0) {
    const r = replays[0]
    feature = { kind: "replay", id: r.id, title: r.title, playbackId: r.playbackId, startedAt: r.startedAt, endedAt: r.endedAt, videoProvider: r.videoProvider, streamUrl: r.streamUrl, products: r.products }
  }
  if (!feature && videos.length > 0) {
    const vid = videos[0]
    feature = { kind: "video", id: "", title: vid.title, playbackId: vid.playbackId, startedAt: null, endedAt: null, videoProvider: "livekit", streamUrl: null, products: [] }
  }

  const shopHref = `/seller/${slug}`
  const initial = (seller.displayName || "S").charAt(0).toUpperCase()

  return (
      <div className="watch-page">
        <div className="container">
          <nav className="watch-crumb" aria-label="Breadcrumb">
            <Link href="/shop">Shop</Link>
            <span className="sep">/</span>
            <Link href={shopHref}>{seller.displayName}</Link>
            <span className="sep">/</span>
            <span>Live &amp; replays</span>
          </nav>

          <div className="watch-stage">
            {feature ? (
              feature.kind === "live" ? (
                // The seller's chosen provider decides the stage:
                // LiveKit room, Bitmovin player over her stream URL,
                // or the direct-WebRTC note. Legacy Mux playback only
                // wins for a LiveKit live that carries one.
                <LiveStage
                  liveId={feature.id}
                  title={feature.title}
                  videoProvider={feature.videoProvider}
                  streamUrl={feature.streamUrl}
                  bitmovinLicenseKey={BITMOVIN_LICENSE_KEY}
                  playbackId={feature.playbackId}
                />
              ) : feature.playbackId ? (
                <WatchPlayer
                  playbackId={feature.playbackId}
                  // A live stage never reaches this branch (LiveStage
                  // handles kind === "live" above), so this is always a
                  // replay or an uploaded video.
                  streamType="on-demand"
                  posterUrl={muxThumbnailUrl(feature.playbackId)}
                  title={feature.title}
                />
              ) : (
                <div className="watch-stage-empty">
                  <span className="watch-badge replay">Not live right now</span>
                  <h2>{seller.displayName} isn&apos;t live at the moment.</h2>
                </div>
              )
            ) : (
              <div className="watch-stage-empty">
                <span className="watch-badge replay">Not live right now</span>
                <h2>{seller.displayName} isn&apos;t live at the moment.</h2>
                <p>
                  When they go live, the broadcast takes over this page.
                  {next ? ` Next up: "${next.title}".` : ""} Browse the shop
                  meanwhile — new replays land here after every stream.
                </p>
                <Link className="watch-cta" href={shopHref}>
                  Visit the shop <span aria-hidden="true">↗</span>
                </Link>
              </div>
            )}
          </div>

          {feature && feature.kind === "live" && (
            <div className="watch-section">
              <LiveInteraction liveId={feature.id} />
            </div>
          )}

          {feature && (
            <div className="watch-head">
              <div>
                {feature.kind === "live" && (
                  <span className="watch-badge live">
                    <span className="dot" /> Live now
                  </span>
                )}
                {feature.kind === "replay" && <span className="watch-badge replay">Replay</span>}
                {feature.kind === "video" && <span className="watch-badge video">Shop video</span>}
                <h1>{feature.title}</h1>
                <p className="watch-meta">
                  {feature.kind === "live" && feature.startedAt
                    ? `Started ${dateLabel(feature.startedAt) ?? ""}`
                    : feature.endedAt
                      ? `Streamed ${dateLabel(feature.endedAt) ?? ""}`
                      : feature.kind === "video"
                        ? "From the shop's video library"
                        : ""}
                </p>
              </div>
              <Link className="watch-seller" href={shopHref}>
                <span className="avatar" aria-hidden="true">{initial}</span>
                <span>
                  <span className="sname">{seller.displayName}</span>
                  <br />
                  <span className="ssub">Visit the shop ↗</span>
                </span>
              </Link>
            </div>
          )}

          {feature && feature.products.length > 0 && (
            <section className="watch-section" aria-label="Featured in this broadcast">
              <h2>Featured in this broadcast</h2>
              <p className="sub">Products the seller showed on this stream.</p>
              <div className="watch-products">
                {feature.products.map((p, i) => (
                  <Link key={p.id} className="watch-product" href={`/products/${p.slug}`}>
                    {p.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.image} alt={p.imageAlt ?? p.name} />
                    ) : null}
                    <span>
                      {i === 0 && feature.kind !== "video" && (
                        <span className="watch-badge live" style={{ marginBottom: 6 }}>Featured now</span>
                      )}
                      <span className="pname">{p.name}</span>
                      {p.priceCents != null && (
                        <>
                          <br />
                          <span className="pprice">{priceLabel(p.priceCents)}</span>
                        </>
                      )}
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {active && feature?.playbackId !== active.playbackId && (
            <section className="watch-section" aria-label="Live now">
              <h2>Live now</h2>
              <p className="sub">This seller is broadcasting right now.</p>
              <div className="watch-grid">
                <Link className="watch-card" href={`/seller/${slug}/live`}>
                  <span className="thumb">
                    {active.playbackId ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={muxThumbnailUrl(active.playbackId)} alt={active.title} />
                    ) : null}
                    <span className="watch-badge live"><span className="dot" /> Live</span>
                  </span>
                  <span className="cbody">
                    <h3>{active.title}</h3>
                    <span className="cmeta">Watch the broadcast</span>
                  </span>
                </Link>
              </div>
            </section>
          )}

          {replays.length > 0 && (
            <section className="watch-section" aria-label="Past broadcasts">
              <h2>Past broadcasts</h2>
              <p className="sub">Replays stay up for 30 days after each stream.</p>
              <div className="watch-grid">
                {replays.map((r) => (
                  <Link
                    key={r.id}
                    className={`watch-card${feature?.playbackId === r.playbackId ? " active" : ""}`}
                    href={`/seller/${slug}/live?v=${r.id}`}
                  >
                    <span className="thumb">
                      {r.playbackId ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={muxThumbnailUrl(r.playbackId)} alt={r.title} />
                      ) : null}
                      <span className="watch-badge replay">Replay</span>
                    </span>
                    <span className="cbody">
                      <h3>{r.title}</h3>
                      <span className="cmeta">
                        {r.endedAt ? `Streamed ${dateLabel(r.endedAt) ?? ""}` : "Watch replay"}
                      </span>
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {videos.length > 0 && (
            <section className="watch-section" aria-label="Shop videos">
              <h2>Shop videos</h2>
              <p className="sub">Short videos from the seller&apos;s library.</p>
              <div className="watch-grid">
                {videos.map((v) => (
                  <Link
                    key={v.playbackId}
                    className={`watch-card${feature?.playbackId === v.playbackId ? " active" : ""}`}
                    href={`/seller/${slug}/live?pv=${v.playbackId}`}
                  >
                    <span className="thumb">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={muxThumbnailUrl(v.playbackId)} alt={v.title} />
                      <span className="watch-badge video">Video</span>
                    </span>
                    <span className="cbody">
                      <h3>{v.title}</h3>
                      <span className="cmeta">Watch video</span>
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          <div className="watch-foot">
            <Link className="watch-cta" href={shopHref}>
              ← Back to {seller.displayName}
            </Link>
            {" · "}
            <Link className="watch-cta" href="/live">
              All sellers live now ↗
            </Link>
          </div>
        </div>
      </div>
  )
}
