"use client"

// ---------------------------------------------------------------------------
// SellerShopView — the /seller/[slug] public shop, converted from the
// uploaded seller_shop_page.html (the advertise-page pattern: the
// reference's sections, its scoped CSS in seller-shop.css, the GLOBAL
// DesignChrome around it — the reference's private header/footer are
// gone). Every value rendered is the seller's real record, assembled
// server-side in the route page: the seller row, their governed
// products, their live face (Mux), and the real product_reviews across
// their products. Nothing from the reference's demo shop (name, stats,
// products, reviews) survives — it was placeholder content.
//
// Interactions mirror the sibling PDP conversion: Add to bag and the
// wishlist write the REAL cart/wishlist stores; product cards route to
// the real PDP (/products/[slug]); follow is local state (no follows
// service exists yet — the PDP sets the same precedent); the contact
// modal validates locally and says plainly that seller messaging is
// not connected yet, never a fake "ticket created".
// ---------------------------------------------------------------------------

import Link from "next/link"
import React, { useMemo, useRef, useState, useSyncExternalStore } from "react"
import { useCart } from "@/lib/wizard/cart-store"
import { useWishlist } from "@/lib/wishlist-store"
import type { StorefrontProduct } from "@/lib/sellers/storefront"

export type ShopReview = {
  author: string
  rating: number
  title: string | null
  body: string
  verified: boolean
  dateLabel: string
  productName: string
  productSlug: string
}

export type ShopLive = {
  title: string
  videoUrl: string | null
  posterUrl: string | null
  whenLabel: string | null
  products: StorefrontProduct[]
}

export type SellerShopRecord = {
  name: string
  slug: string
  isHouse: boolean
  typeLabel: string | null
  description: string
  sinceLabel: string | null
  website: string | null
  websiteLabel: string | null
  coverImage: string | null
  coverLabel: string
  stats: { value: string; label: string }[]
  brands: { id: string; name: string; slug: string | null }[]
  ratingAvg: number | null
  ratingCount: number
  positivePct: number | null
  distribution: { stars: number; pct: number }[]
  reviews: ShopReview[]
  products: StorefrontProduct[]
  productsNote: string | null
  live: { active: ShopLive | null; replay: ShopLive | null }
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`

const stars = (avg: number) => "★".repeat(Math.max(1, Math.min(5, Math.round(avg))))

type FilterKey = "all" | "best" | "sale" | "top" | "under25"
const FILTERS: { key: FilterKey; label: string; test: (p: StorefrontProduct) => boolean }[] = [
  { key: "all", label: "All products", test: () => true },
  { key: "best", label: "Bestsellers", test: (p) => p.isBestseller },
  {
    key: "sale",
    label: "On sale",
    test: (p) => p.compareAtPriceCents != null && p.priceCents != null && p.compareAtPriceCents > p.priceCents,
  },
  { key: "top", label: "Top rated", test: (p) => p.ratingAvg != null && p.ratingAvg >= 4.5 && p.ratingCount > 0 },
  { key: "under25", label: "Under $25", test: (p) => p.priceCents != null && p.priceCents <= 2500 },
]

type ModalKind = "support" | "message" | "review"

export function SellerShopView({ record }: { record: SellerShopRecord }) {
  const addToBag = useCart((s) => s.add)
  const wishHas = useWishlist((s) => s.has)
  const wishToggle = useWishlist((s) => s.toggle)
  const emptySubscribe = () => () => {}
  const hydrated = useSyncExternalStore(emptySubscribe, () => true, () => false)

  const [following, setFollowing] = useState(false)
  const [filter, setFilter] = useState<FilterKey>("all")
  const [sort, setSort] = useState("featured")
  const [modal, setModal] = useState<ModalKind | null>(null)
  const [feedback, setFeedback] = useState("")
  const [toastMsg, setToastMsg] = useState("")
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const toast = (msg: string) => {
    setToastMsg(msg)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToastMsg(""), 2600)
  }

  const setFollow = (value: boolean) => {
    setFollowing(value)
    toast(value ? `You're following ${record.name}` : `You unfollowed ${record.name}`)
  }

  const share = async () => {
    const url = `${window.location.origin}/seller/${record.slug}`
    try {
      if (navigator.share) await navigator.share({ title: `${record.name} — All About Pawz`, url })
      else if (navigator.clipboard) {
        await navigator.clipboard.writeText(url)
        toast("Shop link copied")
      } else toast("Copy this page URL to share it")
    } catch {
      /* share sheet dismissed */
    }
  }

  const visibleFilters = FILTERS.filter(
    (f) => f.key === "all" || record.products.some(f.test),
  )
  const activeTest = FILTERS.find((f) => f.key === filter)?.test ?? (() => true)
  const visibleProducts = useMemo(() => {
    const list = record.products.filter(activeTest)
    const sorted = [...list]
    if (sort === "priceLow") sorted.sort((a, b) => (a.priceCents ?? Infinity) - (b.priceCents ?? Infinity))
    if (sort === "priceHigh") sorted.sort((a, b) => (b.priceCents ?? -1) - (a.priceCents ?? -1))
    if (sort === "rating")
      sorted.sort((a, b) => (b.ratingAvg ?? 0) - (a.ratingAvg ?? 0) || b.ratingCount - a.ratingCount)
    return sorted
  }, [record.products, activeTest, sort])

  const handleAdd = (p: StorefrontProduct) => {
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
      badge: p.isBestseller ? "BEST SELLER" : null,
      category: undefined,
    })
    toast(`${p.name} added to bag`)
  }

  const modalCopy: Record<ModalKind, { eyebrow: string; title: string; desc: string; submit: string; placeholder: string }> = {
    support: {
      eyebrow: "SHOP SUPPORT",
      title: "How can we help?",
      desc: `Send a message to ${record.name} or start a support request.`,
      submit: "Create support request ↗",
      placeholder: "Include any details that will help us resolve this.",
    },
    message: {
      eyebrow: "CONTACT THE SELLER",
      title: `Send ${record.name} a message.`,
      desc: "Ask a product question or get help with an order.",
      submit: "Send message ↗",
      placeholder: "How can the seller help?",
    },
    review: {
      eyebrow: "SHOPPER NOTES",
      title: "Share your experience.",
      desc: "Reviews are for verified purchases.",
      submit: "Submit review ↗",
      placeholder: "What did you buy and how was your experience?",
    },
  }

  const submitModal = (e: React.FormEvent) => {
    e.preventDefault()
    setFeedback(
      modal === "review"
        ? "Thanks — reviews post against a verified purchase, and this shop's review form opens with the marketplace launch. Nothing was published."
        : "Your message is ready. Direct seller messaging opens with the marketplace launch — for anything urgent, reach us through Help → Contact Us and mention " +
            record.name +
            ".",
    )
    toast(modal === "review" ? "Review noted" : "Message prepared")
  }

  const hasLive = Boolean(record.live.active || record.live.replay)
  const initial = record.name.trim().charAt(0).toUpperCase() || "P"

  return (
    <div className="seller-shop-page">
      {/* ---- Hero / profile ---- */}
      <section className="shop-hero">
        <div className="container">
          <nav className="shop-nav" aria-label="Shop navigation">
            {hasLive && <a href="#live">Live &amp; replays</a>}
            <a href="#products">Shop products</a>
            {record.reviews.length > 0 && <a href="#reviews">Reviews</a>}
            <a href="#community">Community</a>
          </nav>
          <div className="cover">
            {record.coverImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={record.coverImage} alt="" />
            ) : (
              <div className="cover-empty" aria-hidden="true" />
            )}
            <div className="cover-label">{record.coverLabel}</div>
          </div>
          <div className="shop-profile">
            <div className={`avatar${record.isHouse ? " house" : ""}`} aria-hidden="true">
              {record.isHouse ? "p" : initial}
            </div>
            <div className="profile-main">
              <div className="name-line">
                <h1>{record.name}</h1>
                <span className="verified">✓ Verified seller</span>
              </div>
              <p className="profile-desc">{record.description}</p>
              <div className="profile-meta">
                {record.ratingAvg != null && (
                  <span>
                    ★ <strong>{record.ratingAvg.toFixed(1)}</strong> ({record.ratingCount.toLocaleString()} reviews)
                  </span>
                )}
                {record.sinceLabel && <span>Member since {record.sinceLabel}</span>}
                {record.typeLabel && !record.isHouse && <span>{record.typeLabel}</span>}
                {record.website && record.websiteLabel && (
                  <a href={record.website} target="_blank" rel="noreferrer">
                    {record.websiteLabel} ↗
                  </a>
                )}
              </div>
              {record.brands.length > 0 && (
                <div className="brand-row">
                  <span className="meta">Brands they sell</span>
                  {record.brands.map((b) =>
                    b.slug ? (
                      <Link key={b.id} className="brand-chip" href={`/shop/brands/${b.slug}`}>
                        {b.name}
                      </Link>
                    ) : (
                      <span key={b.id} className="brand-chip">
                        {b.name}
                      </span>
                    ),
                  )}
                </div>
              )}
            </div>
            <div className="profile-actions">
              <button className="btn primary" aria-pressed={following} onClick={() => setFollow(!following)}>
                {following ? "✓ " : "＋ "}
                <span>{following ? "Following" : "Follow shop"}</span>
              </button>
              <button className="btn quiet" onClick={() => { setFeedback(""); setModal("message") }}>
                Contact seller ↗
              </button>
              <button className="iconbtn" onClick={share} aria-label="Share shop" title="Share shop">
                ↗
              </button>
            </div>
          </div>
          {record.stats.length > 0 && (
            <div
              className="stats"
              style={{ gridTemplateColumns: `repeat(${record.stats.length}, 1fr)` }}
              aria-label="Seller shop statistics"
            >
              {record.stats.map((s) => (
                <div className="stat" key={s.label}>
                  <strong>{s.value}</strong>
                  <span>{s.label}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ---- Live & replays ---- */}
      {hasLive && (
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
                Watch {record.name} demo products, answer questions, and share what&apos;s new.
                Catch a stream live or watch a replay whenever it suits you.
              </p>
            </div>
            <div className="live-layout">
              {record.live.active ? (
                <article className="live-feature">
                  {record.live.active.videoUrl ? (
                    <video
                      src={record.live.active.videoUrl}
                      poster={record.live.active.posterUrl ?? undefined}
                      controls
                      playsInline
                      preload="metadata"
                      aria-label={`Live: ${record.live.active.title}`}
                    />
                  ) : record.live.active.posterUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="poster" src={record.live.active.posterUrl} alt="" />
                  ) : null}
                  <div className="live-feature-content">
                    <span className="live-pill">
                      <span className="live-dot" /> Live now
                    </span>
                    <h3>{record.live.active.title}</h3>
                    <p>The products under this stream are the ones being promoted — sold through their normal product pages.</p>
                    <a className="btn" href="#products">
                      Shop featured items ↗
                    </a>
                  </div>
                </article>
              ) : (
                <article className="live-feature">
                  {record.live.replay?.posterUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="poster" src={record.live.replay.posterUrl} alt="" />
                  ) : null}
                  <div className="live-feature-content">
                    <span className="live-pill">
                      <span className="live-dot" /> Latest replay
                    </span>
                    <h3>{record.live.replay?.title}</h3>
                    <p>{record.live.replay?.whenLabel ?? ""} — the products it promoted are still sold below.</p>
                    <a className="btn" href="#products">
                      Shop featured items ↗
                    </a>
                  </div>
                </article>
              )}
              <div className="live-side">
                {record.live.active && record.live.replay && (
                  <article className="stream-card">
                    <div className="stream-thumb">
                      {record.live.replay.posterUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={record.live.replay.posterUrl} alt="" />
                      ) : null}
                    </div>
                    <div className="stream-info">
                      <span className="meta" style={{ color: "var(--lime)" }}>
                        Replay{record.live.replay.whenLabel ? ` · ${record.live.replay.whenLabel}` : ""}
                      </span>
                      <h3>{record.live.replay.title}</h3>
                      <p>The products it promoted are still sold in the shop.</p>
                      <a className="textlink" href="#products">
                        Shop featured items ↗
                      </a>
                    </div>
                  </article>
                )}
                <article className="stream-card">
                  <div className="stream-thumb">
                    {record.products[0]?.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={record.products[0].image} alt="" />
                    ) : null}
                  </div>
                  <div className="stream-info">
                    <span className="meta" style={{ color: "var(--lime)" }}>
                      The shop edit
                    </span>
                    <h3>Shop the full collection</h3>
                    <p>Every product {record.name} sells on All About Pawz, in one place.</p>
                    <a className="textlink" href="#products">
                      Browse products ↗
                    </a>
                  </div>
                </article>
              </div>
            </div>
            {record.live.active && record.live.active.products.length > 0 && (
              <div className="live-products">
                {record.live.active.products.slice(0, 3).map((p) => (
                  <Link key={p.id} className="live-product" href={`/products/${p.slug}`}>
                    {p.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.image} alt="" />
                    ) : null}
                    <span>
                      <strong>{p.name}</strong>
                      <span>{p.priceCents != null ? money(p.priceCents) : "See product page"}</span>
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* ---- Products ---- */}
      <section className="light-section" id="products">
        <div className="container">
          <div className="section-head light">
            <div>
              <div className="eyebrow">The {record.name} edit</div>
              <h2>
                Good things for <em>every day.</em>
              </h2>
            </div>
            <p>
              {record.productsNote ??
                "Browse the full shop or narrow it down — product cards keep the essentials close and the shopping flow simple."}
            </p>
          </div>
          {record.products.length > 0 ? (
            <>
              <div className="toolbar">
                <div className="filters" role="group" aria-label="Filter products">
                  {visibleFilters.map((f) => (
                    <button
                      key={f.key}
                      className={`chip${filter === f.key ? " active" : ""}`}
                      aria-pressed={filter === f.key}
                      onClick={() => setFilter(f.key)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <label className="sort-control">
                  Sort by{" "}
                  <select value={sort} onChange={(e) => setSort(e.target.value)}>
                    <option value="featured">Featured</option>
                    <option value="priceLow">Price: low to high</option>
                    <option value="priceHigh">Price: high to low</option>
                    <option value="rating">Top rated</option>
                  </select>
                </label>
                <span className="product-count" aria-live="polite">
                  {visibleProducts.length} product{visibleProducts.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="product-grid">
                {visibleProducts.map((p) => {
                  const onSale =
                    p.compareAtPriceCents != null && p.priceCents != null && p.compareAtPriceCents > p.priceCents
                  const badge = onSale
                    ? { text: "Sale", cls: "product-badge sale" }
                    : p.isBestseller
                      ? { text: "Bestseller", cls: "product-badge" }
                      : p.ratingAvg != null && p.ratingAvg >= 4.8 && p.ratingCount >= 10
                        ? { text: "Top rated", cls: "product-badge" }
                        : null
                  const saved = hydrated ? wishHas(p.id) : false
                  return (
                    <article className="product-card" key={p.id}>
                      <div className="product-image">
                        <Link href={`/products/${p.slug}`} aria-label={`View ${p.name}`}>
                          {p.image ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={p.image} alt={p.imageAlt ?? p.name} loading="lazy" />
                          ) : null}
                        </Link>
                        {badge && <span className={badge.cls}>{badge.text}</span>}
                        <button
                          className="wish"
                          aria-label={`Save ${p.name}`}
                          aria-pressed={saved}
                          onClick={() => {
                            wishToggle(p.id)
                            toast(saved ? "Removed from your wishlist" : "Saved to your wishlist")
                          }}
                        >
                          {saved ? "♥" : "♡"}
                        </button>
                      </div>
                      <div className="product-info">
                        {p.shortDescription && <div className="kind">{p.shortDescription}</div>}
                        <h3>
                          <Link href={`/products/${p.slug}`}>{p.name}</Link>
                        </h3>
                        {p.ratingAvg != null && p.ratingCount > 0 ? (
                          <div className="rating">
                            {stars(p.ratingAvg)} <span>{p.ratingAvg.toFixed(1)} ({p.ratingCount})</span>
                          </div>
                        ) : (
                          <div className="rating">
                            <span>No reviews yet</span>
                          </div>
                        )}
                        <div className="product-bottom">
                          <strong>{p.priceCents != null ? money(p.priceCents) : "Price on product page"}</strong>
                          {onSale && p.compareAtPriceCents != null && <s>{money(p.compareAtPriceCents)}</s>}
                        </div>
                      </div>
                      <div className="product-actions">
                        {p.priceCents != null && p.priceCents > 0 ? (
                          <button onClick={() => handleAdd(p)}>Add to bag +</button>
                        ) : (
                          <Link className="view-btn" href={`/products/${p.slug}`}>
                            View product ↗
                          </Link>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            </>
          ) : (
            <p className="empty-note">No products listed yet — check back soon.</p>
          )}
        </div>
      </section>

      {/* ---- Reviews ---- */}
      {record.reviews.length > 0 && record.ratingAvg != null && (
        <section className="reviews-section" id="reviews">
          <div className="container review-layout">
            <aside className="review-summary">
              <div className="eyebrow">Real buyers, real feedback</div>
              <h2>
                Trust is built
                <br />
                one order at a time.
              </h2>
              <div className="review-score">
                {record.ratingAvg.toFixed(1)} <span className="stars">{stars(record.ratingAvg)}</span>
              </div>
              <p>
                Based on {record.ratingCount.toLocaleString()} verified buyer reviews across this
                shop&apos;s products — product quality, shipping, and the seller experience.
              </p>
              {record.distribution.length > 0 && (
                <div className="rating-bars">
                  {record.distribution.map((d) => (
                    <div className="rating-row" key={d.stars}>
                      <span>{d.stars} stars</span>
                      <div className="bar">
                        <span style={{ width: `${d.pct}%` }} />
                      </div>
                      <span>{d.pct}%</span>
                    </div>
                  ))}
                </div>
              )}
              <button className="btn primary" style={{ marginTop: 20 }} onClick={() => { setFeedback(""); setModal("review") }}>
                Write a review ↗
              </button>
            </aside>
            <div>
              <div className="section-head light">
                <div>
                  <div className="eyebrow">Shopper notes</div>
                  <h2>
                    Good experiences <em>travel.</em>
                  </h2>
                </div>
                <p>Reviews from customers who have purchased from this shop.</p>
              </div>
              <div className="review-list">
                {record.reviews.map((r, i) => (
                  <article className="review" key={`${r.author}-${i}`}>
                    <div className="review-top">
                      <div className="reviewer">
                        <div className="reviewer-avatar" aria-hidden="true">
                          {r.author.trim().charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <strong>{r.author}</strong>
                          <small>
                            {r.verified ? "Verified purchase" : "Review"} · {r.dateLabel}
                          </small>
                        </div>
                      </div>
                    </div>
                    <div className="stars" style={{ marginTop: 10 }}>
                      {"★".repeat(Math.max(1, Math.min(5, r.rating)))}
                    </div>
                    {r.title && <h3>{r.title}</h3>}
                    <p>{r.body}</p>
                    <Link className="review-product" href={`/products/${r.productSlug}`}>
                      Purchased: {r.productName} ↗
                    </Link>
                  </article>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ---- Community ---- */}
      <section className="community" id="community">
        <div className="container">
          <div className="section-head light">
            <div>
              <div className="eyebrow">More than a transaction</div>
              <h2>
                Follow along. <em>Stay connected.</em>
              </h2>
            </div>
            <p>
              Build a relationship with the seller beyond a single order — follow the shop for new
              drops and live streams, and reach the right support path when you need a hand.
            </p>
          </div>
          <div className="community-grid">
            <article className="community-card">
              <div className="eyebrow" style={{ color: "var(--lime)" }}>
                Your next shop update
              </div>
              <h3>Be here when we&apos;re live.</h3>
              <p>
                Follow the shop to keep its new products and scheduled streams close.
              </p>
              <button className="btn" onClick={() => setFollow(!following)}>
                {following ? `✓ Following ${record.name}` : `＋ Follow ${record.name}`}
              </button>
            </article>
            <article className="community-card">
              <div className="eyebrow">Need a hand?</div>
              <h3>Let&apos;s get it sorted.</h3>
              <p>
                Ask a product question or start a support request about an order, shipping,
                returns, or another shop issue.
              </p>
              <button className="btn primary" onClick={() => { setFeedback(""); setModal("support") }}>
                Contact shop support ↗
              </button>
            </article>
          </div>
          <p className="apply-line" style={{ marginTop: 34 }}>
            Want to sell on All About Pawz? <Link href="/seller">Apply as a partner</Link>
          </p>
        </div>
      </section>

      {/* ---- Contact / review modal ---- */}
      {modal && (
        <div
          className="modal-backdrop open"
          role="dialog"
          aria-modal="true"
          aria-labelledby="shopModalTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModal(null)
          }}
        >
          <div className="modal">
            <div className="modal-head">
              <div>
                <div className="eyebrow">{modalCopy[modal].eyebrow}</div>
                <h2 id="shopModalTitle">{modalCopy[modal].title}</h2>
                <p>{modalCopy[modal].desc}</p>
              </div>
              <button className="modal-close" onClick={() => setModal(null)} aria-label="Close dialog">
                ×
              </button>
            </div>
            <form onSubmit={submitModal}>
              <div className="form-grid">
                <div className="form-field">
                  <label htmlFor="shopName">Your name</label>
                  <input id="shopName" name="name" required placeholder="Name" />
                </div>
                <div className="form-field">
                  <label htmlFor="shopEmail">Email address</label>
                  <input id="shopEmail" name="email" type="email" required placeholder="you@example.com" />
                </div>
                <div className="form-field">
                  <label htmlFor="shopTopic">What is this about?</label>
                  <select id="shopTopic" name="topic">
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
                  <label htmlFor="shopOrder">Order number (optional)</label>
                  <input id="shopOrder" name="order" placeholder="e.g. AAP-10482" />
                </div>
                <div className="form-field wide">
                  <label htmlFor="shopMessage">Tell us what happened</label>
                  <textarea id="shopMessage" name="message" required placeholder={modalCopy[modal].placeholder} />
                </div>
              </div>
              <button className="btn primary modal-submit" type="submit">
                {modalCopy[modal].submit}
              </button>
              <div className={`form-feedback${feedback ? " show" : ""}`} role="status">
                {feedback}
              </div>
              <p className="modal-note">
                Seller messaging is not connected yet — nothing is sent from this form today. For
                anything urgent, use Help → Contact Us and mention {record.name}.
              </p>
            </form>
          </div>
        </div>
      )}

      <div className={`toast${toastMsg ? " show" : ""}`} role="status" aria-live="polite">
        {toastMsg}
      </div>
    </div>
  )
}
