"use client"

import React, { useEffect, useRef, useState, useSyncExternalStore } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useCart } from "@/lib/wizard/cart-store"
import { useWishlist } from "@/lib/wishlist-store"
import { displayTitle, money } from "./market-ui"
import { useMarketChrome } from "./chrome"
import { DeliveryEstimate } from "@/components/site/shop/delivery-estimate"
import { AdSlot } from "@/components/ads/ad-slot"
import { portalSessionUserFrom, type PortalSessionUser } from "@/components/site/account-nav"
import { loadSessionBootstrap } from "@/lib/session-bootstrap"

// ---------------------------------------------------------------------------
// ProductRouteView — the /products/[slug] ROUTE page body (owner spec
// 2026-10-21: "I told you that every goddamn product page has a page route…
// Where are the fucking breadcrumbs?"). The EXACT standalone product page
// (all_about_pawz_standalone_product_page.html) rendered as a real route
// under the global chrome — the same design the quick-look overlay carries,
// so the modal and the route always match:
//
//   crumbs → .pdp grid (.gallery | .pdpinfo)
//     LEFT  .gallery — .mainimage (1:1) + .thumbs + .galleryhint +
//            .media-slots (seller video / customer photos — restored
//            2026-10-24 data-gated: each slot renders ONLY when the
//            record carries real media of its type; the placeholder
//            boxes removed 2026-10-22 stay gone) + .review-panel
//            (the product's REAL published reviews + a signed-in
//            submission form posting to /api/shop/reviews)
//     RIGHT .pdpinfo — eyebrow · h1 (bold Inter clamp(32px,3.5vw,45px)) ·
//            price · REAL description only · .social · .seller · REAL
//            variants · qty + Add to bag (real cart) · Checkout as guest →
//            (real checkout entry) · .trust · .delivery · 4 accordions
//   then: Pawsly Picks (3) · "Picks for your pet." band · #community
//         Questions & conversation (＋ circle → composer) · #related
//         "You may also like" (4 REAL related products) · seller band.
//
// Server-rendered from the server page's normalized record (SEO: h1,
// description, breadcrumbs, JSON-LD all in the first HTML paint) — this is
// a client component only because the buy box, thumbs and composer are
// interactive.
// ---------------------------------------------------------------------------

export interface PdpRouteOption {
  label: string
  priceCents: number | null
  inStock: boolean
}

export interface PdpRouteRelated {
  id: string
  slug: string
  name: string
  brand: string | null
  image: string | null
  priceCents: number | null
  kind: string
}

export interface PdpRouteReview {
  id: string
  author: string
  rating: number
  title: string | null
  body: string | null
  createdAt: string | null
  verified: boolean
}

export interface PdpRouteRecord {
  slug: string
  id: string
  rawName: string
  petKind: string | null
  categoryLabel: string | null
  badge: string | null
  priceCents: number | null
  compareAtPriceCents: number | null
  description: string | null
  specifications: string | null
  ingredients: string | null
  directions: string | null
  media: { url: string; alt: string | null }[]
  breadcrumb: { name: string; path: string }[]
  ratingAvg: number | null
  ratingCount: number
  /** The product's published reviews (visible-only, newest first). */
  reviews: PdpRouteReview[]
  /** Seller video URL from a commerce_product_media 'video' row, or
   *  null — the slot renders only when a real video exists. */
  sellerVideoUrl: string | null
  /** Customer photos from 'customer_photo' media rows (none exist in
   *  the catalog today — the slot renders only when some do). */
  customerPhotos: { url: string; alt: string | null }[]
  inStock: boolean
  options: PdpRouteOption[]
  sellerName: string
  sellerHref: string | null
  related: PdpRouteRelated[]
  /** REAL Pawsly Picks: best sellers for the pet kind, backfilled
   *  from trending, deduped against related (built in the page). The
   *  rail renders only when at least 2 resolve. */
  picks: PdpRouteRelated[]
}

export function ProductRouteView({ record }: { record: PdpRouteRecord }) {
  const router = useRouter()
  const { toast, openPawzsly } = useMarketChrome()
  const addToBag = useCart((s) => s.add)
  const wishHas = useWishlist((s) => s.has)
  const wishToggle = useWishlist((s) => s.toggle)

  const [qty, setQty] = useState(1)
  const [option, setOption] = useState<string | null>(null)
  const [activeThumb, setActiveThumb] = useState(0)
  const [composerOpen, setComposerOpen] = useState(false)
  const [commentText, setCommentText] = useState("")
  const [commentStatus, setCommentStatus] = useState("")
  const communityRef = useRef<HTMLElement | null>(null)

  // Review submission — signed-in customers only (the same
  // portal-session fetch the site chrome uses). The form posts to the
  // REAL write path, /api/shop/reviews, which stores the review as
  // visible:false (pending moderation) — it appears in this panel
  // only after a moderator approves it.
  const [sessionUser, setSessionUser] = useState<PortalSessionUser | null>(null)
  const [reviewRating, setReviewRating] = useState(5)
  const [reviewTitle, setReviewTitle] = useState("")
  const [reviewBody, setReviewBody] = useState("")
  const [reviewStatus, setReviewStatus] = useState("")
  const [reviewBusy, setReviewBusy] = useState(false)

  // Slice 2: session comes from the page's shared bootstrap call
  // (one per pageview); portalSessionUserFrom parsing is unchanged
  // because bootstrap's user IS the portal-session user.
  useEffect(() => {
    loadSessionBootstrap()
      .then((d) => setSessionUser(portalSessionUserFrom(d)))
      .catch(() => {})
  }, [])

  const handleSubmitReview = async () => {
    const body = reviewBody.trim()
    if (body.length < 10) {
      setReviewStatus("Please write a few words (at least 10 characters).")
      return
    }
    if (!sessionUser) {
      setReviewStatus("Sign in to write a review.")
      return
    }
    setReviewBusy(true)
    setReviewStatus("Sending…")
    try {
      const res = await fetch("/api/shop/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: record.id,
          author: sessionUser.name,
          rating: reviewRating,
          title: reviewTitle.trim() || undefined,
          body,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Your review couldn't be saved.")
      setReviewTitle("")
      setReviewBody("")
      setReviewRating(5)
      setReviewStatus("Thanks — your review is awaiting moderation and will appear here once approved.")
    } catch (err: any) {
      setReviewStatus(err?.message || "Your review couldn't be saved — it's still in the box above.")
    } finally {
      setReviewBusy(false)
    }
  }

  const shippingAccordRef = useRef<HTMLDetailsElement | null>(null)

  const emptySubscribe = () => () => {}
  const hydrated = useSyncExternalStore(emptySubscribe, () => true, () => false)
  const saved = hydrated ? wishHas(record.id) : false

  const title = displayTitle(record.rawName)
  const images = record.media.length > 0 ? record.media : []
  const mainImage = images[activeThumb]?.url ?? images[0]?.url ?? null
  const crumbs = record.breadcrumb
  const eyebrow = [record.petKind, record.categoryLabel, record.badge].filter(Boolean).join(" · ")
  const sellerInitial = record.sellerName.trim().charAt(0).toUpperCase()
  const options = record.options.filter((o) => o.label && o.label.trim().length > 0)
  const chosenOption = option ?? options[0]?.label ?? null

  const scrollTo = (el: HTMLElement | null) => el?.scrollIntoView({ behavior: "smooth", block: "start" })

  const handleAdd = () => {
    const n = Math.max(1, Math.min(99, qty))
    const price = record.priceCents ?? 0
    if (price > 0) {
      for (let i = 0; i < n; i++) {
        addToBag({
          productId: record.id,
          name: title,
          price: money(price),
          image: images[0]?.url ?? null,
          alt: title,
          badge: record.badge,
          category: record.petKind ?? undefined,
        })
      }
      toast(`Added ${n > 1 ? `${n} × ` : ""}${title} to your bag ✓`)
    } else {
      toast("Pricing for this listing is confirmed at checkout")
    }
  }

  const handleGuestCheckout = () => {
    handleAdd()
    router.push("/shop/bag?checkout=1")
  }

  const handleShare = async () => {
    const url = `${window.location.origin}/products/${record.slug}`
    try {
      if (navigator.share) {
        await navigator.share({ title, text: `${title} · ${record.priceCents ? money(record.priceCents) : ""}`, url })
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(url)
        toast("Product link copied")
      } else {
        toast("Copy this product link from your browser address bar")
      }
    } catch (e) {
      if (e instanceof Error && e.name !== "AbortError") toast("Unable to share right now")
    }
  }

  const handleSave = () => {
    wishToggle(record.id)
    toast(saved ? "Removed from favourites" : "Saved to favourites")
  }

  const handleViewShop = () => {
    // The shop door ROUTES — never a scroll, never a preview (owner
    // directive 2026-10-20). sellerHref resolves from real attribution
    // (lib/sellers/sold-by): an attributed seller's /seller/[slug], or
    // the house shop — the catalog now carries the house seller's id,
    // so every real product resolves. Null only when no public shop
    // exists for the record at all.
    if (record.sellerHref) {
      router.push(record.sellerHref)
      return
    }
    toast("This seller's shop isn't public yet")
  }

  const toggleComposer = () => {
    setComposerOpen((open) => {
      if (!open) {
        setTimeout(() => document.getElementById("conversationText")?.focus(), 60)
      }
      return !open
    })
  }

  const handleSubmitComment = async () => {
    const value = commentText.trim()
    if (!value) {
      setCommentStatus("Write a question or comment first.")
      return
    }
    // The composer is the PDP's door to the seller (§6.8.1): the message
    // lands in the seller's own inbox store (seller_message_threads,
    // read by /api/seller/messages) and the conversation lives in the
    // customer's Messages inbox.
    const slug = record.sellerHref?.match(/\/seller\/([^/?#]+)/)?.[1]
    if (!slug) {
      setCommentStatus("This seller doesn't take messages here — their shop page is the way to reach them.")
      return
    }
    setCommentStatus("Sending…")
    try {
      const res = await fetch("/api/customer/seller-messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sellerSlug: slug,
          subject: `Question about ${title}`,
          body: value,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Your message couldn't be sent.")
      setCommentText("")
      setCommentStatus(`Sent to ${record.sellerName} — replies land in your Messages inbox.`)
    } catch (err: any) {
      setCommentStatus(err?.message || "Your message couldn't be sent — it's still in the box above.")
    }
  }

  const openShippingAccordion = () => {
    if (shippingAccordRef.current) {
      shippingAccordRef.current.open = true
      scrollTo(shippingAccordRef.current)
    }
  }

  return (
    <main className="wrap" aria-label={`${title} product details`}>
      {/* Breadcrumbs — Home / shop chain / product (owner: "Where are the
          fucking breadcrumbs?") */}
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/">Home</Link>
        {crumbs.map((c) => (
          <React.Fragment key={`${c.name}-${c.path}`}>
            <span>/</span>
            <Link href={c.path || "/shop"}>{c.name}</Link>
          </React.Fragment>
        ))}
        <span>/</span>
        {title}
      </nav>

      <section className="pdp" id="product">
        {/* LEFT — gallery, media slots, review panel */}
        <div className="gallery">
          <div className="mainimage">
            {mainImage ? <img src={mainImage} alt={title} referrerPolicy="no-referrer" /> : null}
          </div>
          {images.length > 1 && (
            <div className="thumbs">
              {images.slice(0, 6).map((m, i) => (
                <button
                  key={`${m.url}-${i}`}
                  type="button"
                  className={`thumb ${i === activeThumb ? "active" : ""}`}
                  aria-label={`View product image ${i + 1}`}
                  onClick={() => setActiveThumb(i)}
                >
                  <img src={m.url} alt="" loading="lazy" referrerPolicy="no-referrer" />
                </button>
              ))}
            </div>
          )}
          <div className="galleryhint">Product photography · Select a thumbnail to explore more</div>

          {/* Media slots — restored 2026-10-24, data-gated. The
              placeholder boxes removed 2026-10-22 (toast-only, on
              every product) stay gone; each slot renders ONLY when
              the record carries
              real media of its type: a commerce_product_media 'video'
              row for the seller video, 'customer_photo' rows for
              customer photos. Every live media row today is 'image',
              so the block is absent until real media is supplied. */}
          {(record.sellerVideoUrl || record.customerPhotos.length > 0) && (
            <div className="media-slots" aria-label="Product video and customer photos">
              {record.sellerVideoUrl && (
                <div className="media-slot">
                  <video controls preload="none" poster={mainImage ?? undefined} src={record.sellerVideoUrl} />
                  <span className="media-label">Seller video</span>
                </div>
              )}
              {record.customerPhotos.length > 0 && (
                <div className="media-slot">
                  <div className="thumbs">
                    {record.customerPhotos.slice(0, 6).map((p) => (
                      <img key={p.url} src={p.url} alt={p.alt ?? "Customer photo"} loading="lazy" referrerPolicy="no-referrer" />
                    ))}
                  </div>
                  <span className="media-label">Customer photos</span>
                </div>
              )}
            </div>
          )}

          {/* Review panel — the product's REAL published reviews
              (visible-only, newest first, from the loader), plus the
              signed-in submission form. "No reviews yet" is allowed
              HERE as the honest empty state. */}
          <div className="review-panel" id="reviews">
            <div className="review-head">
              <div>
                <p className="review-title">Customer reviews</p>
                <p>
                  {record.ratingAvg != null && record.ratingCount > 0
                    ? `${record.ratingAvg.toFixed(1)} (${record.ratingCount})`
                    : "No reviews yet"}
                </p>
              </div>
              <span className="tag">Customer feedback</span>
            </div>
            {record.reviews.length > 0 && (
              <div className="review-list">
                {record.reviews.map((r) => (
                  <article className="review" key={r.id}>
                    <p className="review-stars" aria-label={`Rated ${r.rating} out of 5`}>
                      {"★".repeat(Math.max(0, Math.min(5, Math.round(r.rating))))}
                      {"☆".repeat(5 - Math.max(0, Math.min(5, Math.round(r.rating))))}
                    </p>
                    {r.title && <p className="review-headline"><strong>{r.title}</strong></p>}
                    {r.body && <p>{r.body}</p>}
                    <p className="review-meta">
                      {r.author}
                      {r.verified ? " · Verified buyer" : ""}
                      {r.createdAt
                        ? ` · ${new Date(r.createdAt).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}`
                        : ""}
                    </p>
                  </article>
                ))}
              </div>
            )}
            {sessionUser ? (
              <div className="review-form">
                <p className="review-form-title">Write a review</p>
                <div className="review-stars-input" role="radiogroup" aria-label="Your rating">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={reviewRating === n}
                      className={reviewRating >= n ? "star active" : "star"}
                      onClick={() => setReviewRating(n)}
                    >
                      {reviewRating >= n ? "★" : "☆"}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={reviewTitle}
                  onChange={(e) => setReviewTitle(e.target.value)}
                  maxLength={120}
                  placeholder="Headline (optional)"
                  aria-label="Review headline"
                />
                <textarea
                  value={reviewBody}
                  onChange={(e) => setReviewBody(e.target.value)}
                  maxLength={2000}
                  placeholder="How did this work for your pet?"
                  aria-label="Your review"
                />
                <div className="composer-actions">
                  <p aria-live="polite">{reviewStatus}</p>
                  <button type="button" onClick={handleSubmitReview} disabled={reviewBusy}>
                    Submit review
                  </button>
                </div>
                <p className="review-note">Reviews are published after moderation.</p>
              </div>
            ) : (
              <p className="review-note">Sign in to write a review.</p>
            )}
          </div>
        </div>

        {/* RIGHT — the buy column */}
        <div className="pdpinfo">
          <div className="eyebrow">{eyebrow || "Marketplace product"}</div>
          <h1>{title}</h1>
          <div className="price">
            {record.priceCents != null ? money(record.priceCents) : "Price at checkout"}
            {record.compareAtPriceCents && record.priceCents && record.compareAtPriceCents > record.priceCents ? (
              <s>{money(record.compareAtPriceCents)}</s>
            ) : null}
          </div>

          {/* The REAL description only — nothing when the catalog doesn't
              carry one (owner: no placeholder copy). */}
          {record.description && <p className="desc">{record.description}</p>}

          <div className="social">
            <button type="button" onClick={handleShare}>↗ Share product</button>
            <button type="button" onClick={handleSave}>
              {saved ? "♥ Saved to favourites" : "♡ Save to favourites"}
            </button>
            <button type="button" onClick={() => scrollTo(communityRef.current)}>
              ＋ Join the conversation
            </button>
          </div>

          <div className="seller" id="seller">
            <div className="avatar" aria-hidden="true">{sellerInitial}</div>
            <div className="sellerinfo">
              <strong>{record.sellerName}</strong>
              <small>Marketplace shop · Seller profile and policies</small>
              <button type="button" className="viewshop" onClick={handleViewShop}>
                View seller shop ↗
              </button>
            </div>
          </div>

          {/* REAL variants only — the whole block is omitted when the
              listing carries none (never fake size options). */}
          {options.length > 0 && (
            <>
              <div className="optionlabel">
                <span>Choose size</span>
                <span aria-live="polite">{chosenOption}</span>
              </div>
              <div className="options">
                {options.map((o) => (
                  <button
                    key={o.label}
                    type="button"
                    className={`option ${chosenOption === o.label ? "active" : ""}`}
                    aria-pressed={chosenOption === o.label}
                    onClick={() => setOption(o.label)}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="optionlabel">
            <span>Quantity</span>
            <span>{record.inStock ? "In stock" : "Backorder"}</span>
          </div>
          <div className="buyrow">
            <div className="qty" aria-label="Quantity">
              <button type="button" aria-label="Decrease quantity" onClick={() => setQty((q) => Math.max(1, q - 1))}>
                −
              </button>
              <span id="qtyValue">{qty}</span>
              <button type="button" aria-label="Increase quantity" onClick={() => setQty((q) => Math.min(99, q + 1))}>
                +
              </button>
            </div>
            <button type="button" className="add" id="pdpAdd" onClick={handleAdd}>
              Add to bag · {record.priceCents != null ? money(record.priceCents * qty) : "—"}
            </button>
          </div>
          <button type="button" className="guest" id="pdpCheckout" onClick={handleGuestCheckout}>
            Checkout as guest →
          </button>
          <div className="trust">
            <span>✓</span> No account required<br />
            <span>✓</span> Delivery terms shown before payment<br />
            <span>✓</span> Secure checkout when connected
          </div>

          {/* The delivery estimate + zip capture (components/site/shop/
              delivery-estimate): built against /api/pdp-delivery and
              /api/shipping/quote but never mounted — product pages had
              no zip entry and no delivery window at all. It renders the
              real "get it by" window for the saved zip and carries the
              zip form when none is saved. */}
          <DeliveryEstimate slug={record.slug} />

          <div className="delivery">
            <strong>Delivery &amp; returns</strong>
            <p>Estimated delivery and seller-specific return terms should be confirmed before checkout.</p>
            <button type="button" onClick={openShippingAccordion}>
              View delivery details ↓
            </button>
          </div>

          <div className="accord" id="details">
            <details open>
              <summary>Product details</summary>
              {/* The description renders ONCE, in the buy column under
                  the price — it is deliberately NOT repeated here
                  (the duplicate render was removed 2026-10-24). */}
              {record.specifications?.trim() && <p>{record.specifications.trim()}</p>}
              {!record.specifications?.trim() && (
                <p>Confirm dimensions and product specifications with the seller before purchase.</p>
              )}
            </details>
            <details>
              <summary>Materials &amp; care</summary>
              {[
                record.ingredients ? `Ingredients: ${record.ingredients}` : null,
                record.directions ? `Directions: ${record.directions}` : null,
              ]
                .filter(Boolean)
                .map((line) => (
                  <p key={line}>{line}</p>
                ))}
              {!record.ingredients?.trim() && !record.directions?.trim() && (
                <p>Materials, cleaning instructions, and care information should be provided by the seller on the live listing.</p>
              )}
            </details>
            <details ref={shippingAccordRef}>
              <summary>Shipping &amp; returns</summary>
              <p>
                Shipping estimates, delivery options, and the seller&apos;s return policy should be visible before payment.
              </p>
            </details>
            <details>
              <summary>About the seller</summary>
              <p>
                {record.sellerName} is a marketplace shop. Seller verification, fulfilment details, and shop policies can
                be surfaced here.
              </p>
              <button type="button" className="visit-shop" onClick={handleViewShop}>
                Visit shop profile ↗
              </button>
            </details>
          </div>
          {/* pdp_sidebar (Ads v2 finish) — the PDP's right column is
              the sidebar in this two-column layout; the placement
              mounts as its last element, under the product details.
              Renders nothing when no campaign serves into it. */}
          <div style={{ marginTop: 24 }}>
            <AdSlot placement="pdp_sidebar" />
          </div>
        </div>
      </section>

      {/* PAWSLY PICKS — REAL products (best sellers for this pet
          kind, backfilled from trending; built in the page). The old
          hardcoded editorial cards with Unsplash stock photos were
          removed 2026-10-24. Renders only when at least 2 real picks
          resolve. */}
      {record.picks.length >= 2 && (
        <section className="section" id="pawsly">
          <div className="sectionhead">
            <div>
              <div className="eyebrow">A little help choosing</div>
              <h2>Pawsly Picks</h2>
            </div>
            <p>Thoughtful suggestions built around your pet’s routines, needs, and next adventure.</p>
          </div>
          <div className="picks">
            {record.picks.map((pick) => (
              <article className="pick" key={pick.id}>
                {pick.image && (
                  <div className="pickimg">
                    <img src={pick.image} alt={displayTitle(pick.name)} loading="lazy" referrerPolicy="no-referrer" />
                  </div>
                )}
                <div className="pickbody">
                  <div className="tag">{pick.brand ?? pick.kind}</div>
                  <h3>{displayTitle(pick.name)}</h3>
                  <p>{pick.priceCents != null ? money(pick.priceCents) : "Price at checkout"}</p>
                  <Link className="picklink" href={`/products/${pick.slug}`}>
                    View product ↗
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* PICKS FOR YOUR PET — personalization band */}
      <section className="section">
        <div className="pawsly">
          <div>
            <div className="eyebrow">Personalized for your pet</div>
            <h2>Picks for your pet.</h2>
            <p>
              Tell Pawsly a little about your companion and get a more relevant edit of products, care essentials, and
              community recommendations.
            </p>
          </div>
          <button type="button" onClick={() => openPawzsly()}>Personalize my picks ↗</button>
        </div>
      </section>

      {/* QUESTIONS & CONVERSATION — the question & comment box */}
      <section className="section" id="community" ref={communityRef}>
        <div className="sectionhead">
          <div>
            <div className="eyebrow">Product conversation</div>
            <h2>Questions &amp; conversation</h2>
          </div>
          <p>Ask the seller a question or share a useful tip about this product.</p>
        </div>
        <div className="conversation-line">
          <span>Have a question about this product?</span>
          <button
            className="conversation-plus"
            type="button"
            aria-label="Start a conversation"
            aria-expanded={composerOpen}
            onClick={toggleComposer}
          >
            {composerOpen ? "−" : "＋"}
          </button>
        </div>
        {composerOpen && (
          <div className="conversation-composer" id="conversationComposer">
            <textarea
              id="conversationText"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              maxLength={500}
              placeholder="Write your question or comment…"
              aria-label="Write your question or comment"
            />
            <div className="composer-actions">
              <p id="commentStatus" aria-live="polite">{commentStatus}</p>
              <button type="button" onClick={handleSubmitComment}>Submit</button>
            </div>
          </div>
        )}
      </section>

      {/* YOU MAY ALSO LIKE — real related products */}
      {record.related.length > 0 && (
        <section className="section" id="related">
          <div className="sectionhead">
            <div>
              <div className="eyebrow">More to discover</div>
              <h2>You may also like</h2>
            </div>
            <p>Related items from across the marketplace, without distracting from the product and its buy box.</p>
          </div>
          <div className="related">
            {record.related.map((p) => (
              <Link
                href={`/products/${p.slug}`}
                className="rel"
                key={p.id}
                aria-label={`View ${displayTitle(p.name)}`}
              >
                {p.image && <img src={p.image} alt={displayTitle(p.name)} loading="lazy" referrerPolicy="no-referrer" />}
                <div className="relbody">
                  <small>{p.kind}</small>
                  <h3>{displayTitle(p.name)}</h3>
                  <strong>{p.priceCents != null ? money(p.priceCents) : "—"}</strong>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

    </main>
  )
}
