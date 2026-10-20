"use client"

import React, { useEffect, useRef, useState, useSyncExternalStore } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useCart } from "@/lib/wizard/cart-store"
import { useWishlist } from "@/lib/wishlist-store"
import { displayTitle, money, hasPrice, cleanDescription, type MarketGridItem } from "./market-ui"
import { useMarketChrome } from "./chrome"

// ---------------------------------------------------------------------------
// PdpOverlay — the full-screen product quick-look shared by the /shop
// marketplace landing, the home page grid, and the category pages' market
// grids.
//
// REBUILT to the owner's standalone product-page spec
// (upload/all_about_pawz_standalone_product_page.html — Task 2-a, 2026-10-21):
// the overlay renders THAT page inside `.pdp.open{position:fixed;inset:0;
// overflow:auto;background:#fff}` under the `.pdpbar`, using the SAME markup
// structure and class names as the route so modal and route match:
//
//   crumbs → .pdp grid (.gallery | .pdpinfo)
//     LEFT  .gallery — .mainimage (1:1) + .thumbs (4-up, active teal border)
//            + .galleryhint + .media-slots (the video / community boxes)
//            + .review-panel ("No reviews yet" IS allowed here)
//     RIGHT .pdpinfo — eyebrow · h1 (bold Inter clamp(32px,3.5vw,45px)) ·
//            .price (26px/750) · .desc (real copy only) · .social (Share /
//            Save / Join the conversation) · .seller row · REAL variant
//            options (omitted when the listing has none) · .buyrow qty +
//            .add "Add to bag · $X.00" (the REAL cart) · .guest (real guest
//            checkout) · .trust · .delivery · 4 .accord accordions
//   then: #pawsly Pawsly Picks (3 .pick cards) · "Picks for your pet."
//   band · #community Questions & conversation (the ＋ circle → composer) ·
//   #related You may also like (4 .rel cards, REAL related products) ·
//   #seller-shop seller profile preview band.
//
// The overlay upgrades itself from the REAL PDP loader
// (GET /api/shop/pdp?slug=… — loadPdpData behind /products/[slug]) and ALWAYS
// falls back to the grid's own pool data, so it opens even when the feed
// catalog has no full record. Real cart, real guest-checkout hand-off, real
// share, real persisted wishlist — honest copy everywhere else.
// ---------------------------------------------------------------------------

export type PdpOptionDto = {
  label: string
  slug: string
  priceCents: number | null
  inStock: boolean
  isCurrent: boolean
}

export type PdpApiData = {
  slug: string
  name: string
  brand: string | null
  petKind: string | null
  priceCents: number | null
  compareAtPriceCents: number | null
  inStock: boolean
  ratingAvg: number | null
  ratingCount: number
  media: { url: string; alt: string | null }[]
  breadcrumb?: { name: string; path: string }[]
  description: string | null
  ingredients: string | null
  directions: string | null
  warranty: string | null
  specifications: string | null
  options: PdpOptionDto[]
  seller: { name: string; href: string | null }
}

export type PdpOpenState = {
  slug: string
  fallback: MarketGridItem | null
  scrollTarget: "top" | "comments"
}

/** Related picks may carry the pool's animal/group labels (MarketProduct is
 *  a structural superset of MarketGridItem) — same-animal items rank first. */
type RelatedItem = MarketGridItem & { animal?: string; group?: string | null }

/** Pawsly Picks — the spec's three editorial cards (design copy, not
 *  fabricated product data). */
const PAWSLY_PICKS: {
  tag: string
  h: string
  p: string
  a: string
  img: string
  alt: string
}[] = [
  {
    tag: "Pawsly’s pick · On the go",
    h: "Build a better walk kit",
    p: "Pair everyday essentials for walks, travel, and spontaneous stops along the way.",
    a: "Explore walk essentials ↗",
    img: "https://images.unsplash.com/photo-1551717743-49959800b1f6?auto=format&fit=crop&w=900&q=85",
    alt: "Dog enjoying an outdoor walk",
  },
  {
    tag: "Routine match",
    h: "For active companions",
    p: "Useful picks for pet parents who spend more time outside.",
    a: "See the edit ↗",
    img: "https://images.unsplash.com/photo-1548199973-03cce0bbc87b?auto=format&fit=crop&w=900&q=85",
    alt: "Dogs outdoors together",
  },
  {
    tag: "Care essentials",
    h: "Small things that help",
    p: "Discover simple additions that make everyday care easier.",
    a: "Browse care essentials ↗",
    img: "https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?auto=format&fit=crop&w=900&q=85",
    alt: "Dog receiving gentle grooming",
  },
]

export function PdpOverlay({
  state,
  related,
  onClose,
  onOpenItem,
}: {
  /** Non-null renders the overlay; null unmounts it. */
  state: PdpOpenState | null
  /** "You may also like" picks (real items from the current grid/pool). */
  related: RelatedItem[]
  onClose: () => void
  /** Open another item's overlay (related picks). */
  onOpenItem: (item: MarketGridItem, target?: "top" | "comments") => void
}) {
  const router = useRouter()
  const { toast, openPawzsly } = useMarketChrome()
  const addToBag = useCart((s) => s.add)
  const wishHas = useWishlist((s) => s.has)
  const wishToggle = useWishlist((s) => s.toggle)

  const [data, setData] = useState<PdpApiData | null>(null)
  const [loading, setLoading] = useState(true)
  const [pdpQty, setPdpQty] = useState(1)
  const [pdpOption, setPdpOption] = useState<string | null>(null)
  const [activeThumb, setActiveThumb] = useState(0)
  const [following, setFollowing] = useState(false)
  const [composerOpen, setComposerOpen] = useState(false)
  const [commentText, setCommentText] = useState("")
  const [commentStatus, setCommentStatus] = useState("")
  const pdpCloseRef = useRef<HTMLButtonElement>(null)
  const pdpLastFocusRef = useRef<HTMLElement | null>(null)
  const communityRef = useRef<HTMLElement | null>(null)
  const sellerShopRef = useRef<HTMLElement | null>(null)
  const shippingAccordRef = useRef<HTMLDetailsElement>(null)

  // Hydration gate — the wishlist persists in localStorage; keep SSR markup
  // stable so the saved state never flashes or mismatches.
  const emptySubscribe = () => () => {}
  const hydrated = useSyncExternalStore(emptySubscribe, () => true, () => false)

  // ---- fetch the REAL record whenever the overlay opens on a new slug ----
  useEffect(() => {
    if (!state) return
    let alive = true
    setLoading(true)
    setData(null)
    fetch(`/api/shop/pdp?slug=${encodeURIComponent(state.slug)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: PdpApiData | null) => {
        if (alive) {
          setData(d)
          setLoading(false)
        }
      })
      .catch(() => {
        if (alive) {
          setData(null)
          setLoading(false)
        }
      })
    return () => {
      alive = false
    }
  }, [state?.slug]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- open bookkeeping: focus, body lock, hash, comment-scroll ----
  useEffect(() => {
    if (!state) return
    pdpLastFocusRef.current = document.activeElement as HTMLElement | null
    setPdpQty(1)
    setPdpOption(null)
    setActiveThumb(0)
    setFollowing(false)
    setComposerOpen(false)
    setCommentText("")
    setCommentStatus("")
    document.body.classList.add("lock")
    history.replaceState(null, "", `#product-${state.slug}`)
    const t = setTimeout(() => pdpCloseRef.current?.focus(), 60)
    if (state.scrollTarget === "comments") {
      setTimeout(
        () => communityRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
        420,
      )
    }
    return () => clearTimeout(t)
  }, [state?.slug]) // eslint-disable-line react-hooks/exhaustive-deps

  // Release the body lock whenever the overlay unmounts (navigation mid-open).
  useEffect(
    () => () => {
      document.body.classList.remove("lock")
    },
    [],
  )

  const closePdp = () => {
    document.body.classList.remove("lock")
    history.replaceState(null, "", window.location.pathname + window.location.search)
    pdpLastFocusRef.current?.focus?.()
    onClose()
  }

  // ---- keyboard: Escape closes the overlay ----
  useEffect(() => {
    if (!state) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closePdp()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])

  if (!state) return null

  const fallback = state.fallback

  // The effective PDP record: real API data wherever it exists, fallback
  // everywhere else — the overlay ALWAYS works. displayTitle strips the
  // supplier's flattened "Base - Base Variant" suffix for the clean title.
  const pdpName = displayTitle(data?.name || fallback?.name || "Product details")
  const pdpPriceCents = data?.priceCents ?? fallback?.priceCents ?? null
  const pdpImages = resolveImages(data, fallback, pdpName)
  const mainImage = pdpImages[activeThumb]?.url ?? pdpImages[0]?.url ?? null
  const crumbs = resolveCrumbs(data, fallback)
  const pdpRating = {
    ratingAvg: data?.ratingAvg ?? fallback?.ratingAvg ?? null,
    ratingCount: data?.ratingCount ?? fallback?.ratingCount ?? 0,
  }
  const pdpBadge = fallback?.badge ?? null
  const categoryLabel = crumbs.length > 1 ? crumbs[crumbs.length - 1].name : null
  const pdpEyebrow = [
    data?.petKind || fallbackAnimal(fallback),
    categoryLabel,
    pdpBadge,
  ]
    .filter(Boolean)
    .join(" · ")
  // The REAL description only — cleanDescription nulls supplier feed rows
  // whose "description" is just the product name echoed back (owner:
  // no placeholder text, no name-echo under the title).
  const pdpDescription = cleanDescription(
    data?.description ?? fallback?.description ?? null,
    data?.name || fallback?.name || null,
  )
  const pdpSeller = data?.seller ?? (fallback
    ? { name: fallback.sellerName, href: fallback.sellerHref }
    : null)
  const sellerName = pdpSeller?.name || "Pawz Shop"
  const sellerInitial = sellerName.trim().charAt(0).toUpperCase()
  const pdpOptions: { label: string; priceCents: number | null; inStock: boolean }[] =
    data?.options?.filter((o) => o.label && o.label.trim().length > 0) ?? []
  const pdpInStock = data?.inStock ?? fallback?.inStock ?? true
  const chosenOption = pdpOption ?? pdpOptions[0]?.label ?? null

  // REAL related products — same animal first when the pool carries the
  // label, then the rest. Clean titles, real prices.
  const relatedItems = (() => {
    const self = state.slug
    const animal = fallbackAnimal(fallback)?.toLowerCase()
    const others = related.filter((p) => p.slug !== self && p.slug)
    const sameAnimal = animal
      ? others.filter((p) => (p.animal ?? "").toLowerCase() === animal)
      : []
    const sameSet = new Set(sameAnimal)
    const rest = others.filter((p) => !sameSet.has(p))
    return [...sameAnimal, ...rest].slice(0, 4)
  })()

  const wishlistKey = fallback?.id ?? state.slug
  const saved = hydrated ? wishHas(wishlistKey) : false

  const scrollTo = (el: HTMLElement | null) =>
    el?.scrollIntoView({ behavior: "smooth", block: "start" })

  const handlePdpAdd = () => {
    const qty = Math.max(1, Math.min(99, pdpQty))
    if (fallback && hasPrice(fallback)) {
      const cleanName = displayTitle(fallback.name)
      for (let i = 0; i < qty; i++) {
        addToBag({
          productId: fallback.id,
          name: cleanName,
          price: money(fallback.priceCents!),
          image: fallback.image,
          alt: fallback.alt,
          badge: fallback.badge,
          category: fallback.kind,
        })
      }
      toast(`Added ${qty > 1 ? `${qty} × ` : ""}${cleanName} to your bag ✓`)
    } else if (data) {
      // No fallback entry (hash-opened product) — still a REAL cart add when
      // the record carries a price.
      const price = pdpPriceCents ?? 0
      if (price > 0) {
        const cleanName = displayTitle(data.name)
        for (let i = 0; i < qty; i++) {
          addToBag({
            productId: data.slug,
            name: cleanName,
            price: money(price),
            image: pdpImages[0]?.url ?? null,
            alt: data.name,
            badge: null,
            category: data.petKind ?? undefined,
          })
        }
        toast(`Added ${qty > 1 ? `${qty} × ` : ""}${cleanName} to your bag ✓`)
      }
    }
  }

  const handlePdpGuestCheckout = () => {
    handlePdpAdd()
    router.push("/shop/bag?checkout=1")
  }

  const handleShare = async () => {
    const url = `${window.location.origin}/products/${state.slug}`
    try {
      if (navigator.share) {
        await navigator.share({ title: pdpName, text: `${pdpName} · ${pdpPriceCents ? money(pdpPriceCents) : ""}`, url })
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
    wishToggle(wishlistKey)
    toast(saved ? "Removed from favourites" : "Saved to favourites")
  }

  const handleFollow = () => {
    setFollowing((f) => !f)
    toast(following ? `Unfollowed ${sellerName}` : `Following ${sellerName}`)
  }

  const handlePersonalize = () => {
    // The real Pawzsly AI owns personalization — close the overlay and open
    // the drawer (the honest wired behavior, not a fake preview).
    closePdp()
    setTimeout(() => openPawzsly(), 120)
  }

  const handleViewShop = () => {
    if (pdpSeller?.href) {
      closePdp()
      router.push(pdpSeller.href)
      return
    }
    scrollTo(sellerShopRef.current)
    toast("Seller shop profile preview")
  }

  const toggleComposer = () => {
    setComposerOpen((open) => {
      if (!open) {
        setTimeout(() => document.getElementById("conversationText")?.focus(), 60)
      }
      return !open
    })
  }

  const handleSubmitComment = () => {
    const value = commentText.trim()
    // No product-comment/Q&A service is connected yet — the honest status
    // line the spec's own JS renders (never a fake "posted" state).
    setCommentStatus(
      value
        ? "Your message is ready for the connected seller/community service. It has not been published in this preview."
        : "Write a question or comment first.",
    )
  }

  const openShippingAccordion = () => {
    if (shippingAccordRef.current) {
      shippingAccordRef.current.open = true
      scrollTo(shippingAccordRef.current)
    }
  }

  return (
    <div
      className="pdp open"
      id="productPage"
      role="dialog"
      aria-modal="true"
      aria-label={`${pdpName} product details`}
    >
      <div className="pdpbar">
        <button className="backmarket" id="backMarket" onClick={closePdp}>
          ← Back to marketplace
        </button>
        <span className="micro">ALL ABOUT PAWZ / PRODUCT DETAILS</span>
        <button className="icon" id="closePdp" aria-label="Close product page" onClick={closePdp} ref={pdpCloseRef}>
          ✕
        </button>
      </div>

      <div className="pdpbody" id="pdpBody">
        {loading && !data && !fallback ? (
          <div className="pdploading" role="status">
            Loading product details…
          </div>
        ) : (
          <>
            {/* Breadcrumbs — Home / animal / category / product */}
            <nav className="crumbs" aria-label="Breadcrumb">
              <Link href="/">Home</Link>
              {crumbs.map((c) => (
                <React.Fragment key={`${c.name}-${c.path}`}>
                  <span>/</span>
                  <Link href={c.path}>{c.name}</Link>
                </React.Fragment>
              ))}
              <span>/</span>
              {pdpName}
            </nav>

            <section className="pdp" id="product">
              {/* LEFT — gallery, media slots, review panel */}
              <div className="gallery">
                <div className="mainimage">
                  {mainImage ? (
                    <img src={mainImage} alt={pdpName} referrerPolicy="no-referrer" />
                  ) : null}
                </div>
                {pdpImages.length > 1 && (
                  <div className="thumbs">
                    {pdpImages.map((m, i) => (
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

                {/* The media slots — seller video + community media boxes */}
                <div className="media-slots" aria-label="Product video and customer community media">
                  <button
                    className="media-slot"
                    type="button"
                    id="productVideoSlot"
                    onClick={() => toast("Seller video appears here when supplied.")}
                  >
                    <span className="media-symbol" aria-hidden="true">▶</span>
                    <span className="media-title">Product video slot</span>
                    <span>
                      Seller video appears here when<br />supplied
                    </span>
                    <span className="media-label">VIDEO</span>
                  </button>
                  <button
                    className="media-slot"
                    type="button"
                    id="customerMediaSlot"
                    onClick={() => toast("Customer photos and clips appear here when uploaded.")}
                  >
                    <span className="media-symbol" aria-hidden="true">▧</span>
                    <span className="media-title">Customer photos and clips</span>
                    <span>
                      Community media appears here<br />when customers upload
                    </span>
                    <span className="media-label">COMMUNITY</span>
                  </button>
                </div>

                {/* Review panel — "No reviews yet" is allowed HERE (the ban
                    was only for card rating lines). */}
                <div className="review-panel" id="reviews">
                  <div className="review-head">
                    <div>
                      <h2>Customer reviews</h2>
                      <p>
                        {pdpRating.ratingAvg != null && pdpRating.ratingCount > 0
                          ? `${pdpRating.ratingAvg.toFixed(1)} (${pdpRating.ratingCount})`
                          : "No reviews yet"}
                      </p>
                    </div>
                    <span className="tag">Customer feedback</span>
                  </div>
                  <p>Verified-purchase status and customer-submitted ratings will appear here when available.</p>
                  <div className="review-media-note">
                    Customer photos, verified purchases, seller replies, and review filters
                  </div>
                </div>
              </div>

              {/* RIGHT — the buy column */}
              <div className="pdpinfo">
                <div className="eyebrow">{pdpEyebrow || "Marketplace product"}</div>
                <h1>{pdpName}</h1>
                <div className="price">
                  {pdpPriceCents != null ? money(pdpPriceCents) : "Price at checkout"}
                  {data?.compareAtPriceCents && pdpPriceCents && data.compareAtPriceCents > pdpPriceCents ? (
                    <s>{money(data.compareAtPriceCents)}</s>
                  ) : null}
                </div>

                {/* The real description only — nothing when the catalog
                    doesn't carry one (owner: no placeholder copy). */}
                {pdpDescription && <p className="desc">{pdpDescription}</p>}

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
                    <strong>{sellerName}</strong>
                    <small>Marketplace shop · Seller profile and policies</small>
                    <button type="button" className="viewshop" onClick={handleViewShop}>
                      View seller shop ↗
                    </button>
                  </div>
                  <button type="button" onClick={handleFollow}>
                    {following ? "✓ Following" : "＋ Follow shop"}
                  </button>
                </div>

                {/* REAL variants only — the whole block is omitted when the
                    listing carries none (never fake size options). */}
                {pdpOptions.length > 0 && (
                  <>
                    <div className="optionlabel">
                      <span>Choose size</span>
                      <span aria-live="polite">{chosenOption}</span>
                    </div>
                    <div className="options">
                      {pdpOptions.map((o) => (
                        <button
                          key={o.label}
                          type="button"
                          className={`option ${chosenOption === o.label ? "active" : ""}`}
                          aria-pressed={chosenOption === o.label}
                          onClick={() => setPdpOption(o.label)}
                        >
                          {o.label}
                        </button>
                      ))}
                    </div>
                  </>
                )}

                <div className="optionlabel">
                  <span>Quantity</span>
                  <span>{pdpInStock ? "In stock" : "Backorder"}</span>
                </div>
                <div className="buyrow">
                  <div className="qty" aria-label="Quantity">
                    <button
                      type="button"
                      aria-label="Decrease quantity"
                      onClick={() => setPdpQty((q) => Math.max(1, q - 1))}
                    >
                      −
                    </button>
                    <span id="qtyValue">{pdpQty}</span>
                    <button
                      type="button"
                      aria-label="Increase quantity"
                      onClick={() => setPdpQty((q) => Math.min(99, q + 1))}
                    >
                      +
                    </button>
                  </div>
                  <button type="button" className="add" id="pdpAdd" onClick={handlePdpAdd}>
                    Add to bag · {pdpPriceCents != null ? money(pdpPriceCents * pdpQty) : "—"}
                  </button>
                </div>
                <button type="button" className="guest" id="pdpCheckout" onClick={handlePdpGuestCheckout}>
                  Checkout as guest →
                </button>
                <div className="trust">
                  <span>✓</span> No account required<br />
                  <span>✓</span> Delivery terms shown before payment<br />
                  <span>✓</span> Secure checkout when connected
                </div>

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
                    {pdpDescription && <p>{pdpDescription}</p>}
                    {data?.specifications?.trim() && <p>{data.specifications.trim()}</p>}
                    {!pdpDescription && !data?.specifications?.trim() && (
                      <p>Confirm dimensions and product specifications with the seller before purchase.</p>
                    )}
                  </details>
                  <details>
                    <summary>Materials &amp; care</summary>
                    {[
                      data?.ingredients ? `Ingredients: ${data.ingredients}` : null,
                      data?.directions ? `Directions: ${data.directions}` : null,
                    ]
                      .filter(Boolean)
                      .map((line) => (
                        <p key={line}>{line}</p>
                      ))}
                    {!data?.ingredients?.trim() && !data?.directions?.trim() && (
                      <p>Materials, cleaning instructions, and care information should be provided by the seller on the live listing.</p>
                    )}
                  </details>
                  <details ref={shippingAccordRef}>
                    <summary>Shipping &amp; returns</summary>
                    <p>
                      Shipping estimates, delivery options, and the seller&apos;s return policy should be visible
                      before payment.
                    </p>
                  </details>
                  <details>
                    <summary>About the seller</summary>
                    <p>
                      {sellerName} is a marketplace shop. Seller verification, fulfilment details, and shop
                      policies can be surfaced here.
                    </p>
                    <button type="button" className="visit-shop" onClick={handleViewShop}>
                      Visit shop profile ↗
                    </button>
                  </details>
                </div>
              </div>
            </section>

            {/* PAWSLY PICKS — the spec's three editorial cards */}
            <section className="section" id="pawsly">
              <div className="sectionhead">
                <div>
                  <div className="eyebrow">A little help choosing</div>
                  <h2>Pawsly Picks</h2>
                </div>
                <p>Thoughtful suggestions built around your pet’s routines, needs, and next adventure.</p>
              </div>
              <div className="picks">
                {PAWSLY_PICKS.map((pick) => (
                  <article className="pick" key={pick.h}>
                    <div className="pickimg">
                      <img src={pick.img} alt={pick.alt} loading="lazy" referrerPolicy="no-referrer" />
                    </div>
                    <div className="pickbody">
                      <div className="tag">{pick.tag}</div>
                      <h3>{pick.h}</h3>
                      <p>{pick.p}</p>
                      <button
                        type="button"
                        className="picklink"
                        onClick={() => scrollTo(document.getElementById("related"))}
                      >
                        {pick.a}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            {/* PICKS FOR YOUR PET — personalization band */}
            <section className="section">
              <div className="pawsly">
                <div>
                  <div className="eyebrow">Personalized for your pet</div>
                  <h2>Picks for your pet.</h2>
                  <p>
                    Tell Pawsly a little about your companion and get a more relevant edit of products, care
                    essentials, and community recommendations.
                  </p>
                </div>
                <button type="button" onClick={handlePersonalize}>Personalize my picks ↗</button>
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
                  id="openComment"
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
            {relatedItems.length > 0 && (
              <section className="section" id="related">
                <div className="sectionhead">
                  <div>
                    <div className="eyebrow">More to discover</div>
                    <h2>You may also like</h2>
                  </div>
                  <p>Related items from across the marketplace, without distracting from the product and its buy box.</p>
                </div>
                <div className="related">
                  {relatedItems.map((p) => (
                    <button
                      type="button"
                      className="rel"
                      key={p.id}
                      aria-label={`View ${displayTitle(p.name)}`}
                      onClick={() => onOpenItem(p)}
                    >
                      {p.image && (
                        <img src={p.image} alt={displayTitle(p.name)} loading="lazy" referrerPolicy="no-referrer" />
                      )}
                      <div className="relbody">
                        <small>{p.kind}</small>
                        <h3>{displayTitle(p.name)}</h3>
                        <strong>{p.priceCents != null ? money(p.priceCents) : "—"}</strong>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* SELLER PROFILE PREVIEW band */}
            <section className="section" id="seller-shop" ref={sellerShopRef}>
              <div className="pawsly">
                <div>
                  <div className="eyebrow">Seller profile preview</div>
                  <h2>Shop {sellerName}</h2>
                  <p>
                    A dedicated seller page can show the full catalogue, shop story, fulfilment and return
                    policies, seller ratings, and community questions in one place.
                  </p>
                </div>
                <button type="button" onClick={handleViewShop}>View shop profile ↗</button>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  )
}

// ------------------------------- helpers -----------------------------------

/** The gallery's image set: the REAL record's media when present, else the
 *  grid item's own images/primary image. Never fabricated. */
function resolveImages(
  data: PdpApiData | null,
  fallback: MarketGridItem | null,
  alt: string,
): { url: string; alt: string | null }[] {
  if (data?.media && data.media.length > 0) {
    return data.media.map((m) => ({ url: m.url, alt: m.alt || alt }))
  }
  if (fallback?.images && fallback.images.length > 0) {
    return fallback.images.map((m) => ({ url: m.url, alt: m.alt || alt }))
  }
  if (fallback?.image) {
    return [{ url: fallback.image, alt }]
  }
  return []
}

/** Breadcrumbs — Home / animal / category / product from the REAL record's
 *  taxonomy chain; the fallback renders Home / animal / [group] / product
 *  from the grid item's own animal label + live group (when it carries one). */
function resolveCrumbs(
  data: PdpApiData | null,
  fallback: MarketGridItem | null,
): { name: string; path: string }[] {
  const chain = data?.breadcrumb ?? []
  // The loader's chains start with "Shop" — the overlay already renders
  // Home, so the leading Shop entry is skipped and the product name closes.
  const trimmed = chain[0]?.name === "Shop" ? chain.slice(1) : chain
  if (trimmed.length > 0) {
    return trimmed.slice(0, 3).map((b) => ({ name: b.name, path: b.path || "/shop" }))
  }
  const animal = fallback?.animal ?? fallbackAnimal(fallback)
  if (animal) {
    const crumbs = [{ name: animal, path: animalPathFor(animal) }]
    if (fallback?.group) {
      crumbs.push({ name: fallback.group, path: fallback.groupHref || "/shop" })
    }
    return crumbs
  }
  return []
}

/** The fallback item's animal label — the explicit field first, then the
 *  "DOG · NUTRITION" eyebrow's head. */
function fallbackAnimal(fallback: MarketGridItem | null): string | null {
  if (fallback?.animal) return fallback.animal
  const kind = fallback?.kind ?? ""
  const head = kind.split("·")[0]?.trim()
  return head && head.length > 1 ? head.charAt(0).toUpperCase() + head.slice(1).toLowerCase() : null
}

/** Animal label → the REAL live department route (/shop/dog, …). */
function animalPathFor(animal: string): string {
  const slugs: Record<string, string> = {
    dog: "dog",
    cat: "cat",
    bird: "bird",
    reptiles: "reptile",
    "small animal": "small-pet",
    fish: "fish",
  }
  const slug = slugs[animal.toLowerCase()]
  return slug ? `/shop/${slug}` : "/shop"
}
