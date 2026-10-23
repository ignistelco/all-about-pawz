"use client"

// ---------------------------------------------------------------------------
// SellerShopExact — /seller/[slug]: the owner's uploaded
// seller_shop_page.html, pixel-for-pixel in its sections (cover +
// profile hero, five-slot stats band, live & replays, the product
// edit, reviews, community, modal, toast), riding INSIDE the site
// chrome per his 2026-10-21 directives: the global header/footer
// wrap the page, and the design's own navigation drops to a
// SECONDARY nav bar under the global header. His file's private
// header/footer/announcement do not render — the chrome owns those.
//
// Production wiring (owner, 2026-10-21 — "this isn't just design"):
// - Live & Replays reads the real seller_live_streams face: active
//   stream leads, a prepared stream is the next live, and replays
//   stay visible for REPLAY_VISIBILITY_DAYS after the stream ends
//   (server-side window in lib/sellers/live). No live data → the
//   design's editorial cards carry the section.
// - The banner under the hero is a real CMS ad slot (Admin → CMS
//   banners), with the house Free Shipping Club promo as fallback.
// - Load More paginates the grid from /api/shop/seller-products —
//   the same read that server-rendered batch 1.
// Product names go through the marketplace's displayTitle — a NAME,
// never the raw supplier description-string.
// ---------------------------------------------------------------------------

import Link from "next/link"
import { useEffect, useMemo, useRef, useState } from "react"
import { useCart } from "@/lib/wizard/cart-store"
import { useWishlist } from "@/lib/wishlist-store"
import type { ShopGridProduct } from "@/lib/sellers/shop-grid"
import { displayTitle, money } from "./market-ui"

export type ExactReview = {
  author: string
  rating: number
  title: string | null
  body: string
  verified: boolean
  dateLabel: string
  productName: string
  productSlug: string
}

export type ExactLive = {
  id: string | null
  title: string
  videoUrl: string | null
  posterUrl: string | null
  whenLabel: string | null
  isActive: boolean
}

export type ShopPromo = {
  headline: string
  subheadline: string | null
  ctaLabel: string | null
  ctaUrl: string | null
  imageUrl: string | null
}

type Props = {
  name: string
  slug: string
  isHouse: boolean
  /** The seller's own banner from Seller Center → Shop page; the
   *  design's cover image when they haven't uploaded one. */
  bannerUrl: string | null
  /** Uploaded shop videos (Mux, ready) for the Replays switcher. */
  shopVideos: { title: string; playbackId: string }[]
  description: string
  locationLabel: string | null
  memberSinceYear: string | null
  ratingAvg: number | null
  ratingCount: number
  positivePct: number | null
  distribution: { stars: number; pct: number }[]
  reviews: ExactReview[]
  products: ShopGridProduct[]
  initialHasMore: boolean
  liveActive: ExactLive | null
  liveNext: { id: string; title: string } | null
  liveReplays: ExactLive[]
  promo: ShopPromo | null
}

type ModalKind = "support" | "message" | "review"

// The reference file's cover URL (…c8e7) is a dead Unsplash ID —
// 404. The live ID is …c87b (the same photo); the seller's uploaded
// banner (bannerUrl) replaces both when set.
const COVER_SRC =
  "https://images.unsplash.com/photo-1548199973-03cce0bbc87b?auto=format&fit=crop&w=1800&q=85"
const COVER_FALLBACK =
  "https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=1800&q=85"
const AVATAR_SRC =
  "https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=300&q=85"
const LIVE_FEATURE_IMG =
  "https://images.unsplash.com/photo-1583337130417-3346a1be7dee?auto=format&fit=crop&w=1200&q=85"
const REPLAY_IMGS = [
  "https://images.unsplash.com/photo-1589924691995-400dc9ecc119?auto=format&fit=crop&w=500&q=80",
  "https://images.unsplash.com/photo-1514888286974-6c03e2ca1dba?auto=format&fit=crop&w=500&q=80",
]

function stars(n: number): string {
  return "★".repeat(Math.max(0, Math.min(5, Math.round(n))))
}

function initialAvatar(author: string): string {
  const ch = (author.trim().charAt(0) || "P").toUpperCase()
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120'><rect width='120' height='120' fill='#dcebe6'/><text x='60' y='78' font-family='Inter,system-ui,sans-serif' font-size='52' fill='#126e68' text-anchor='middle'>${ch}</text></svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

export function SellerShopExact(props: Props) {
  const { name, reviews } = props
  const addToBag = useCart((s) => s.add)
  const wishHas = useWishlist((s) => s.has)
  const wishToggle = useWishlist((s) => s.toggle)

  const [following, setFollowing] = useState(false)
  const [filter, setFilter] = useState("All")
  const [sort, setSort] = useState("featured")
  const [toastMsg, setToastMsg] = useState("")
  const [modal, setModal] = useState<ModalKind | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [helpful, setHelpful] = useState<Set<number>>(new Set())
  const [reminded, setReminded] = useState(false)
  const [liveTab, setLiveTab] = useState<"live" | "replays">("live")
  const [loaded, setLoaded] = useState<ShopGridProduct[]>(props.products)
  const [hasMore, setHasMore] = useState(props.initialHasMore)
  const [loadingMore, setLoadingMore] = useState(false)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const nameRef = useRef<HTMLInputElement | null>(null)

  const toast = (msg: string) => {
    setToastMsg(msg)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToastMsg(""), 2600)
  }

  useEffect(() => {
    document.body.style.overflow = modal ? "hidden" : ""
    if (modal) setTimeout(() => nameRef.current?.focus(), 50)
    return () => {
      document.body.style.overflow = ""
    }
  }, [modal])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModal(null)
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [])

  const setFollow = (v: boolean) => {
    setFollowing(v)
    toast(v ? `You're following ${name}.` : `You unfollowed ${name}.`)
  }

  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: `${name} — All About Pawz`, url: location.href })
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(location.href)
        toast("Shop link copied")
      } else {
        toast("Copy this page URL to share it")
      }
    } catch {
      /* share dismissed */
    }
  }

  const visible = useMemo(() => {
    const list = loaded.filter((p) => {
      if (filter === "All") return true
      return p.category.split(" ").includes(filter)
    })
    const sorted = [...list]
    if (sort === "priceLow") sorted.sort((a, b) => (a.priceCents ?? 0) - (b.priceCents ?? 0))
    if (sort === "priceHigh") sorted.sort((a, b) => (b.priceCents ?? 0) - (a.priceCents ?? 0))
    if (sort === "rating") sorted.sort((a, b) => (b.ratingAvg ?? 0) - (a.ratingAvg ?? 0))
    return sorted
  }, [loaded, filter, sort])

  const loadMore = async () => {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    try {
      const res = await fetch(
        `/api/shop/seller-products?slug=${encodeURIComponent(props.slug)}&offset=${loaded.length}`,
      )
      if (!res.ok) throw new Error("batch failed")
      const data = (await res.json()) as { products: ShopGridProduct[]; hasMore: boolean }
      setLoaded((prev) => {
        const seen = new Set(prev.map((p) => p.id))
        return [...prev, ...data.products.filter((p) => !seen.has(p.id))]
      })
      setHasMore(data.hasMore)
    } catch {
      toast("Couldn't load more products — try again")
    } finally {
      setLoadingMore(false)
    }
  }

  const handleAdd = (p: ShopGridProduct) => {
    if (p.priceCents == null || p.priceCents <= 0) {
      toast("Pricing for this listing is confirmed at checkout")
      return
    }
    addToBag({
      productId: p.id,
      name: p.name,
      price: money(p.priceCents),
      image: p.image,
      alt: p.imageAlt ?? p.name,
      badge: p.badge === "BESTSELLER" ? "BEST SELLER" : null,
      category: undefined,
    })
    toast(`${displayTitle(p.name)} added to bag`)
  }

  const toggleHelpful = (i: number) => {
    setHelpful((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })
  }

  const openModal = (kind: ModalKind) => {
    setFeedback(null)
    setModal(kind)
  }

  const modalCopy: Record<ModalKind, { eyebrow: string; title: string; desc: string; placeholder: string }> = {
    support: {
      eyebrow: "SHOP SUPPORT",
      title: "How can we help?",
      desc: `Send a message to ${name} or start a support request.`,
      placeholder: "Include any details that will help us resolve this.",
    },
    message: {
      eyebrow: "CONTACT THE SELLER",
      title: `Send ${name} a message.`,
      desc: "Ask a product question or get help with an order.",
      placeholder: "How can the seller help?",
    },
    review: {
      eyebrow: "SHOPPER NOTES",
      title: "Share your experience.",
      desc: "Reviews are for verified purchases.",
      placeholder: "What did you buy and how was your experience?",
    },
  }
  const mc = modal ? modalCopy[modal] : modalCopy.support

  // Live feature priority: live now → next prepared stream → newest
  // in-window replay → the design's editorial scheduled card.
  const featureReplay = !props.liveActive && !props.liveNext ? props.liveReplays[0] ?? null : null
  const sideReplays = props.liveReplays.slice(featureReplay ? 1 : 0, featureReplay ? 3 : 2)
  const editorialSide = !props.liveActive && !props.liveNext && props.liveReplays.length === 0

  return (
    <div className="ss-page" id="top">
      {/* Secondary navigation — the design's own nav, demoted under
          the global site header (owner directive 2026-10-21). */}
      <div className="subnav">
        <div className="container subnav-in">
          <nav className="nav" aria-label="Shop navigation">
            <a className="navlink" href="#live">LIVE &amp; REPLAYS</a>
            <a className="navlink" href="#products">SHOP PRODUCTS</a>
            <a className="navlink" href="#reviews">REVIEWS</a>
            <a className="navlink" href="#community">COMMUNITY</a>
          </nav>
          <div className="head-actions">
            <button className="iconbtn desktop-action" aria-label="Share shop" title="Share shop" onClick={share}>
              ↗
            </button>
            <button className="iconbtn" aria-label="Contact seller support" title="Contact seller support" onClick={() => openModal("support")}>
              ?
            </button>
          </div>
        </div>
      </div>

      <section className="shop-hero">
        <div className="container">
          {/* The shop's name sits ABOVE its banner (owner directive
              2026-10-21) — no overlap, no collision with the cover
              label. The banner itself is the seller's own upload
              when they have one. */}
          <div className="shop-profile">
            <div className="avatar">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={AVATAR_SRC} alt={`${name} shop avatar`} />
            </div>
            <div className="profile-main">
              <div className="name-line">
                <h1>{name}</h1>
                <span className="verified">✓ VERIFIED SELLER</span>
              </div>
              <p className="profile-desc">{props.description}</p>
              <div className="profile-meta">
                {props.ratingAvg != null && (
                  <span>
                    ★ <strong>{props.ratingAvg.toFixed(1)}</strong> ({props.ratingCount.toLocaleString()} reviews)
                  </span>
                )}
                {props.locationLabel && <span>⌖ {props.locationLabel}</span>}
                {props.memberSinceYear && <span>Member since {props.memberSinceYear}</span>}
              </div>
            </div>
            <div className="profile-actions">
              <button className="btn primary" aria-pressed={following} onClick={() => setFollow(!following)}>
                {following ? "✓ " : "＋ "}
                <span>{following ? "Following" : "Follow shop"}</span>
              </button>
              <button className="btn quiet" onClick={() => openModal("message")}>
                Contact seller ↗
              </button>
            </div>
          </div>
          <div className="cover">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={props.bannerUrl ?? COVER_SRC}
              onError={(e) => {
                const img = e.currentTarget
                img.onerror = null
                img.src = COVER_FALLBACK
              }}
              alt="Shop cover featuring dogs outdoors"
            />
            <div className="cover-label">
              {props.isHouse ? "THE HOUSE SHOP · ALL ABOUT PAWZ" : "INDEPENDENT SELLER · COMMUNITY-LED SHOPPING"}
            </div>
          </div>
          <div className="stats" aria-label="Seller shop statistics">
            <div className="stat">
              <strong>—</strong>
              <span>Followers</span>
            </div>
            <div className="stat">
              <strong>—</strong>
              <span>Items sold</span>
            </div>
            <div className="stat">
              <strong>{props.ratingAvg != null ? `${props.ratingAvg.toFixed(1)} / 5` : "—"}</strong>
              <span>Shop rating</span>
            </div>
            <div className="stat">
              <strong>{props.positivePct != null ? `${props.positivePct}%` : "—"}</strong>
              <span>Positive reviews</span>
            </div>
            <div className="stat">
              <strong>—</strong>
              <span>Returning buyers</span>
            </div>
          </div>
        </div>
      </section>

      {/* Ads & promotions banner — a real CMS ad slot under the hero
          (Admin → CMS banners; house promo when nothing is placed). */}
      <section className="promo-slot" aria-label="Promotion">
        <div className="container">
          {props.promo ? (
            <div className="promo">
              {props.promo.imageUrl && (
                <div className="promo-media">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img loading="lazy" decoding="async" src={props.promo.imageUrl} alt="" />
                </div>
              )}
              <div className="promo-body">
                <div className="eyebrow">PROMOTION</div>
                <h3>{props.promo.headline}</h3>
                {props.promo.subheadline && <p>{props.promo.subheadline}</p>}
              </div>
              {props.promo.ctaUrl && (
                <Link className="btn primary" href={props.promo.ctaUrl}>
                  {props.promo.ctaLabel ?? "Shop now"} ↗
                </Link>
              )}
            </div>
          ) : (
            <div className="promo">
              <div className="promo-body">
                <div className="eyebrow">ALL ABOUT PAWZ</div>
                <h3>Free shipping, on repeat.</h3>
                <p>
                  Members of the Free Shipping Club never pay shipping on autoship orders — the
                  food, litter, and care staples your pet goes through, delivered on your
                  schedule.
                </p>
              </div>
              <Link className="btn primary" href="/subscriptions">
                See the club ↗
              </Link>
            </div>
          )}
        </div>
      </section>

      <section className="live-section" id="live">
        <div className="container">
          <div className="section-head">
            <div>
              <div className="eyebrow" style={{ color: "var(--lime)" }}>
                THE SHOP, LIVE
              </div>
              <h2>
                Come for the finds.
                <br />
                <em>Stay for the people.</em>
              </h2>
            </div>
            <p>
              Watch the seller demo products, answer questions, and share what&apos;s new. Catch
              the next stream or watch a replay whenever it suits you.
            </p>
          </div>
          {/* The section's own switcher (owner directive 2026-10-21):
              Live and Replays are views you switch between here, not
              places you navigate to. */}
          <div className="live-switch" role="tablist" aria-label="Live and replays">
            <button
              role="tab"
              aria-selected={liveTab === "live"}
              className={liveTab === "live" ? "active" : ""}
              onClick={() => setLiveTab("live")}
            >
              {props.liveActive ? "● Live now" : "Live"}
            </button>
            <button
              role="tab"
              aria-selected={liveTab === "replays"}
              className={liveTab === "replays" ? "active" : ""}
              onClick={() => setLiveTab("replays")}
            >
              Replays &amp; videos
              {props.liveReplays.length + props.shopVideos.length > 0
                ? ` (${props.liveReplays.length + props.shopVideos.length})`
                : ""}
            </button>
          </div>
          {liveTab === "live" && (
          <div className={`live-layout${sideReplays.length === 0 && !editorialSide ? " solo" : ""}`}>
            <article className="live-feature">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img loading="lazy" decoding="async"
                src={props.liveActive?.posterUrl ?? featureReplay?.posterUrl ?? LIVE_FEATURE_IMG}
                alt={props.liveActive?.title ?? featureReplay?.title ?? "Seller showing pet products during a live stream"}
              />
              <div className="live-feature-content">
                <span className="live-pill">
                  <span className="live-dot"></span>{" "}
                  {props.liveActive ? "LIVE NOW" : featureReplay ? "REPLAY" : "NEXT LIVE · SCHEDULED"}
                </span>
                <h3>
                  {props.liveActive?.title ??
                    props.liveNext?.title ??
                    featureReplay?.title ??
                    "New-season favorites & live demos"}
                </h3>
                <p>
                  {props.liveActive?.whenLabel ??
                    featureReplay?.whenLabel ??
                    "THURSDAY, 7:00 PM CT · Meet the maker, see products in action, and ask questions live."}
                </p>
                {props.liveActive?.videoUrl || featureReplay?.videoUrl ? (
                  <a
                    className="btn"
                    href={
                      props.liveActive
                        ? `/seller/${props.slug}/live`
                        : `/seller/${props.slug}/live?v=${featureReplay!.id ?? ""}`
                    }
                  >
                    Watch {props.liveActive ? "live" : "replay"} <span>↗</span>
                  </a>
                ) : (
                  <button
                    className="btn"
                    onClick={() => {
                      setReminded(!reminded)
                      toast(reminded ? "Reminder removed" : "We'll remind you before the next live")
                    }}
                  >
                    {reminded ? "✓ Reminder set" : "♧ Remind me"} <span>↗</span>
                  </button>
                )}
              </div>
            </article>
            {(sideReplays.length > 0 || editorialSide) && (
              <div className="live-side">
                {sideReplays.map((r, i) => (
                  <article className="stream-card" key={r.title + i}>
                    <div className="stream-thumb">
                      {r.posterUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img loading="lazy" decoding="async" src={r.posterUrl} alt={r.title} />
                      )}
                    </div>
                    <div className="stream-info">
                      <span className="meta" style={{ color: "var(--lime)" }}>
                        REPLAY{r.whenLabel ? ` · ${r.whenLabel.replace(/^Streamed /, "").toUpperCase()}` : ""}
                      </span>
                      <h3>{r.title}</h3>
                      <p>Catch up on what the shop showed live.</p>
                      <a className="textlink" href="#products">
                        Shop featured items ↗
                      </a>
                    </div>
                  </article>
                ))}
                {editorialSide &&
                  [
                    { mins: "24 MIN", title: "Everyday essentials, tested", sub: "Products we reach for every day." },
                    { mins: "18 MIN", title: "Enrichment that works", sub: "Our community's favorite play finds." },
                  ].map((r, i) => (
                    <article className="stream-card" key={r.title}>
                      <div className="stream-thumb">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img loading="lazy" decoding="async" src={REPLAY_IMGS[i]} alt={r.title} />
                      </div>
                      <div className="stream-info">
                        <span className="meta" style={{ color: "var(--lime)" }}>
                          REPLAY · {r.mins}
                        </span>
                        <h3>{r.title}</h3>
                        <p>{r.sub}</p>
                        <a className="textlink" href="#products">
                          Shop featured items ↗
                        </a>
                      </div>
                    </article>
                  ))}
              </div>
            )}
          </div>
          )}
          {liveTab === "replays" && (
            <div className="replay-grid">
              {props.liveReplays.map((r, i) => (
                <article className="stream-card" key={`rep-${i}`}>
                  <div className="stream-thumb">
                    {r.posterUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img loading="lazy" decoding="async" src={r.posterUrl} alt={r.title} />
                    )}
                  </div>
                  <div className="stream-info">
                    <span className="meta" style={{ color: "var(--lime)" }}>
                      REPLAY{r.whenLabel ? ` · ${r.whenLabel.replace(/^Streamed /, "").toUpperCase()}` : ""}
                    </span>
                    <h3>{r.title}</h3>
                    <p>Catch up on what the shop showed live.</p>
                    {r.videoUrl ? (
                      <a className="textlink" href={`/seller/${props.slug}/live?v=${r.id ?? ""}`}>
                        Watch replay ↗
                      </a>
                    ) : (
                      <a className="textlink" href="#products">
                        Shop featured items ↗
                      </a>
                    )}
                  </div>
                </article>
              ))}
              {props.shopVideos.map((v) => (
                <article className="stream-card" key={`vid-${v.playbackId}`}>
                  <div className="stream-thumb">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img loading="lazy" decoding="async"
                      src={`https://image.mux.com/${v.playbackId}/thumbnail.jpg?time=1`}
                      alt={v.title}
                    />
                  </div>
                  <div className="stream-info">
                    <span className="meta" style={{ color: "var(--lime)" }}>
                      SHOP VIDEO
                    </span>
                    <h3>{v.title}</h3>
                    <p>Uploaded by the shop.</p>
                    <a
                      className="textlink"
                      href={`/seller/${props.slug}/live?pv=${v.playbackId}`}
                    >
                      Watch video ↗
                    </a>
                  </div>
                </article>
              ))}
              {props.liveReplays.length === 0 &&
                props.shopVideos.length === 0 &&
                [
                  { mins: "24 MIN", title: "Everyday essentials, tested", sub: "Products we reach for every day." },
                  { mins: "18 MIN", title: "Enrichment that works", sub: "Our community's favorite play finds." },
                ].map((r, i) => (
                  <article className="stream-card" key={r.title}>
                    <div className="stream-thumb">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img loading="lazy" decoding="async" src={REPLAY_IMGS[i]} alt={r.title} />
                    </div>
                    <div className="stream-info">
                      <span className="meta" style={{ color: "var(--lime)" }}>
                        REPLAY · {r.mins}
                      </span>
                      <h3>{r.title}</h3>
                      <p>{r.sub}</p>
                      <a className="textlink" href="#products">
                        Shop featured items ↗
                      </a>
                    </div>
                  </article>
                ))}
            </div>
          )}
        </div>
      </section>

      <section className="light-section" id="products">
        <div className="container">
          <div className="section-head light">
            <div>
              <div className="eyebrow">THE {name.toUpperCase()} EDIT</div>
              <h2>
                Good things for <em>every day.</em>
              </h2>
            </div>
            <p>
              Browse the full shop or narrow it down to the category you&apos;re here for.
              Product cards keep the essentials close and the shopping flow simple.
            </p>
          </div>
          <div className="toolbar">
            <div className="filters" role="group" aria-label="Filter products by category">
              {[
                { v: "All", label: "All products" },
                { v: "Dog", label: "Dog" },
                { v: "Cat", label: "Cat" },
                { v: "Feeding", label: "Feeding" },
                { v: "Play", label: "Play & enrichment" },
                { v: "Care", label: "Care" },
              ].map((c) => (
                <button
                  key={c.v}
                  className={`chip${filter === c.v ? " active" : ""}`}
                  aria-pressed={filter === c.v}
                  onClick={() => setFilter(c.v)}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <label className="sort-control">
              SORT BY{" "}
              <select value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="featured">Featured</option>
                <option value="priceLow">Price: low to high</option>
                <option value="priceHigh">Price: high to low</option>
                <option value="rating">Top rated</option>
              </select>
            </label>
            <span className="product-count" aria-live="polite">
              {visible.length} products
            </span>
          </div>
          <div className="product-grid">
            {visible.map((p) => {
              const wished = wishHas(p.id)
              const title = displayTitle(p.name)
              const filled = p.ratingAvg != null && p.ratingCount > 0 ? Math.max(0, Math.min(5, Math.round(p.ratingAvg))) : 0
              return (
                <article className="product-card" key={p.id}>
                  <div className="product-image">
                    <Link href={`/products/${p.slug}`} style={{ display: "block", height: "100%" }}>
                      {p.image && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img loading="lazy" decoding="async" src={p.image} alt={p.imageAlt ?? title} />
                      )}
                    </Link>
                    {p.badge && <span className="product-badge">{p.badge}</span>}
                    <button
                      className="wish"
                      aria-label={`Save ${title}`}
                      aria-pressed={wished}
                      onClick={() => {
                        wishToggle(p.id)
                        toast(wished ? "Removed from your wishlist" : "Saved to your wishlist")
                      }}
                    >
                      {wished ? "♥" : "♡"}
                    </button>
                  </div>
                  <div className="product-info">
                    {p.kindLabel && <div className="kind">{p.kindLabel}</div>}
                    <h3>{title}</h3>
                    <div className="rating">
                      {"★".repeat(filled)}
                      {"☆".repeat(5 - filled)}
                      {p.ratingAvg != null && p.ratingCount > 0 && (
                        <>
                          {" "}
                          <span>
                            {p.ratingAvg.toFixed(1)} ({p.ratingCount})
                          </span>
                        </>
                      )}
                    </div>
                    <div className="product-bottom">
                      <strong>{p.priceCents != null ? money(p.priceCents) : "—"}</strong>
                      <span>In stock</span>
                    </div>
                  </div>
                  <div className="product-actions">
                    <button onClick={() => handleAdd(p)}>Add to bag +</button>
                  </div>
                </article>
              )
            })}
          </div>
          {hasMore && (
            <div className="load-more">
              <button className="btn" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? "Loading…" : "Load more products"}
              </button>
            </div>
          )}
          {!hasMore && loaded.length > 24 && (
            <p className="grid-end">You&apos;ve seen all {loaded.length} products in this shop.</p>
          )}
        </div>
      </section>

      {reviews.length > 0 && (
        <section className="reviews-section" id="reviews">
          <div className="container review-layout">
            <aside className="review-summary">
              <div className="eyebrow">REAL BUYERS, REAL FEEDBACK</div>
              <h2>
                Trust is built
                <br />
                one order at a time.
              </h2>
              <div className="review-score">
                {props.ratingAvg != null ? props.ratingAvg.toFixed(1) : "—"}{" "}
                <span className="stars">★★★★★</span>
              </div>
              <p>
                Based on {props.ratingCount.toLocaleString()} verified buyer reviews. See what
                shoppers say about product quality, shipping, and the seller experience.
              </p>
              <div className="rating-bars">
                {props.distribution.map((d) => (
                  <div className="rating-row" key={d.stars}>
                    <span>{d.stars} stars</span>
                    <div className="bar">
                      <span style={{ width: `${d.pct}%` }}></span>
                    </div>
                    <span>{d.pct}%</span>
                  </div>
                ))}
              </div>
              <button className="btn primary" style={{ marginTop: 20 }} onClick={() => openModal("review")}>
                Write a review ↗
              </button>
            </aside>
            <div>
              <div className="section-head light">
                <div>
                  <div className="eyebrow">SHOPPER NOTES</div>
                  <h2>
                    Good experiences <em>travel.</em>
                  </h2>
                </div>
                <p>Reviews from customers who have purchased from this shop.</p>
              </div>
              <div className="review-list">
                {reviews.map((r, i) => (
                  <article className="review" key={i}>
                    <div className="review-top">
                      <div className="reviewer">
                        <div className="reviewer-avatar">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img loading="lazy" decoding="async" src={initialAvatar(r.author)} alt="" />
                        </div>
                        <div>
                          <strong>{r.author}</strong>
                          <small>
                            {r.verified ? "Verified purchase" : "Shopper"} · {r.dateLabel}
                          </small>
                        </div>
                      </div>
                      <button
                        className="review-helpful"
                        aria-pressed={helpful.has(i)}
                        onClick={() => toggleHelpful(i)}
                      >
                        {helpful.has(i) ? "♥" : "♡"} Helpful <span>{helpful.has(i) ? 1 : 0}</span>
                      </button>
                    </div>
                    <div className="stars">{stars(r.rating)}</div>
                    <p>{r.body}</p>
                    <Link className="review-product" href={`/products/${r.productSlug}`}>
                      Purchased: {displayTitle(r.productName)} ↗
                    </Link>
                  </article>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="community" id="community">
        <div className="container">
          <div className="section-head light">
            <div>
              <div className="eyebrow">MORE THAN A TRANSACTION</div>
              <h2>
                Follow along. <em style={{ color: "var(--teal)" }}>Stay connected.</em>
              </h2>
            </div>
            <p>
              Build a relationship with the seller beyond a single order—get stream reminders,
              discover new drops, and reach the right support path.
            </p>
          </div>
          <div className="community-grid">
            <article className="community-card">
              <div className="eyebrow" style={{ color: "var(--lime)" }}>
                YOUR NEXT SHOP UPDATE
              </div>
              <h3>Be here when we&apos;re live.</h3>
              <p>
                Follow the shop to keep its new products and scheduled streams close. Turn on
                reminders for the events you care about.
              </p>
              <button className="btn" onClick={() => setFollow(!following)}>
                {following ? `✓ Following ${name}.` : `＋ Follow ${name}.`}
              </button>
            </article>
            <article className="community-card">
              <div className="eyebrow">NEED A HAND?</div>
              <h3>Let&apos;s get it sorted.</h3>
              <p>
                Ask a product question or start a support ticket about an order, shipping,
                returns, or another shop issue.
              </p>
              <button className="btn primary" onClick={() => openModal("support")}>
                Contact shop support ↗
              </button>
            </article>
          </div>
        </div>
      </section>

      <div
        className={`modal-backdrop${modal ? " open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modalTitle"
        onClick={(e) => {
          if (e.target === e.currentTarget) setModal(null)
        }}
      >
        <div className="modal">
          <div className="modal-head">
            <div>
              <div className="eyebrow">{mc.eyebrow}</div>
              <h2 id="modalTitle">{mc.title}</h2>
              <p>{mc.desc}</p>
            </div>
            <button className="modal-close" aria-label="Close dialog" onClick={() => setModal(null)}>
              ×
            </button>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const fd = new FormData(e.currentTarget)
              const topic = String(fd.get("topic") || "Product question")
              const orderRef = String(fd.get("order") || "").trim()
              const message = String(fd.get("message") || "").trim()
              if (!message) return
              setSending(true)
              setFeedback(null)
              try {
                const res = await fetch("/api/customer/seller-messages", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    sellerSlug: props.slug,
                    subject: topic,
                    body: orderRef ? `${message}\n\nOrder reference: ${orderRef}` : message,
                  }),
                })
                const data = await res.json().catch(() => ({}))
                if (!res.ok) throw new Error(data.error || "The message couldn't be sent.")
                setFeedback("Sent — the seller replies in your Messages inbox, and you'll find this conversation there too.")
                toast("Message sent to the seller")
                e.currentTarget.reset()
              } catch (err: any) {
                setFeedback(err?.message || "The message couldn't be sent — your text stays in this form.")
              } finally {
                setSending(false)
              }
            }}
          >
            <div className="form-grid">
              <div className="form-field">
                <label htmlFor="supportName">Your name</label>
                <input id="supportName" name="name" required placeholder="Name" ref={nameRef} />
              </div>
              <div className="form-field">
                <label htmlFor="supportEmail">Email address</label>
                <input id="supportEmail" name="email" type="email" required placeholder="you@example.com" />
              </div>
              <div className="form-field">
                <label htmlFor="supportTopic">What is this about?</label>
                <select id="supportTopic" name="topic" defaultValue="Product question">
                  <option>Product question</option>
                  <option>Order status</option>
                  <option>Shipping or delivery</option>
                  <option>Return or refund</option>
                  <option>Damaged or missing item</option>
                  <option>Live stream question</option>
                  <option>Other shop support</option>
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="orderNumber">Order number (optional)</label>
                <input id="orderNumber" name="order" placeholder="e.g. AAP-10482" />
              </div>
              <div className="form-field wide">
                <label htmlFor="supportMessage">Tell us what happened</label>
                <textarea id="supportMessage" name="message" required placeholder={mc.placeholder}></textarea>
              </div>
            </div>
            <button className="btn primary modal-submit" type="submit" disabled={sending}>
              {sending ? "Sending…" : "Send to the seller ↗"}
            </button>
            <div className={`form-feedback${feedback ? " show" : ""}`} role="status">
              {feedback}
            </div>
          </form>
        </div>
      </div>
      <div className={`toast${toastMsg ? " show" : ""}`} role="status" aria-live="polite">
        {toastMsg}
      </div>
    </div>
  )
}
