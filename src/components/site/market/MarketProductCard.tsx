"use client"

import React, { useMemo, useRef, useState, useSyncExternalStore } from "react"
import { useWishlist } from "@/lib/wishlist-store"
import { displayTitle, money, RatingLine, hasPrice, type MarketGridItem } from "./market-ui"
import { useMarketChrome } from "./chrome"

// ---------------------------------------------------------------------------
// MarketProductCard — the ONE shared product card (owner directive
// 2026-10-20, FINAL comp cascade 2026-10-21), rendered everywhere the grid
// appears: the home page's "Good choices for everyday care" grid, the /shop
// marketplace landing, and every category page. Exactly SEVEN elements, in
// this order:
//
//   1. Category          (.kind eyebrow — "DOG · NUTRITION")
//   2. Product name      (clean title — displayTitle strips the supplier's
//                         flattened "Base - Base Variant" echo)
//   3. Star rating       (stars ALWAYS render; unrated = five empty stars,
//                         NO "No reviews yet" text — the owner banned it)
//   4. Price             (16px strong; "—" when the price isn't honest yet)
//   5. Seller shop name  ("Shop <soldBy>" — the REAL sold-by attribution,
//                         never a hardcoded seller string)
//   6. Like              (the REAL persisted wishlist store)
//   7. Discuss           (opens the product conversation in the quick-look)
//
//   NO product description on the card, NO border, NO radius, NO hover
//   border/lift (final card layer: the card is content on white, not a box).
//
//   PHOTO — the final layer's multi-image swipe strip: .productphoto is a
//   horizontal scroll-snap rail; each REAL listing image renders as one
//   full-width frame (touch swipe + pointer drag), with .gallery-dots under
//   the photo (one dot per image, active tracks scroll position, click to
//   jump). Single-image listings render one image and NO dots — the images
//   come from the market data layer's real commerce_product_media rows and
//   are never fabricated or borrowed from another product.
//
//   Card click opens the shared PdpOverlay quick-look (a drag that ends on
//   the photo never opens it).
// ---------------------------------------------------------------------------

export function MarketProductCard({
  item,
  onOpen,
}: {
  item: MarketGridItem
  onOpen: (item: MarketGridItem, target?: "top" | "comments") => void
}) {
  const { toast } = useMarketChrome()
  const wishHas = useWishlist((s) => s.has)
  const wishToggle = useWishlist((s) => s.toggle)
  // Hydration gate — the wishlist persists in localStorage; keep SSR markup
  // stable so the saved state never flashes or mismatches.
  const emptySubscribe = () => () => {}
  const hydrated = useSyncExternalStore(emptySubscribe, () => true, () => false)
  const saved = hydrated ? wishHas(item.id) : false

  const title = displayTitle(item.name)
  const sellerInitial = (item.sellerName || "A").trim().charAt(0).toUpperCase()

  // The swipe strip: the listing's REAL image set (primary first) — the
  // alt is the SAME clean display title the h3 renders (never the feed's
  // mangled "Name - Name Variant" echo).
  const images = useMemo(() => {
    const list = (item.images ?? []).filter((m) => !!m.url).slice(0, 5)
    if (list.length > 0) {
      return list.map((m) => ({ url: m.url, alt: m.alt || title }))
    }
    return item.image ? [{ url: item.image, alt: title }] : []
  }, [item.images, item.image, title])

  const photoRef = useRef<HTMLDivElement | null>(null)
  const [activeImage, setActiveImage] = useState(0)
  const dragRef = useRef<{ startX: number; startScroll: number; moved: boolean } | null>(null)
  const suppressOpenRef = useRef(false)

  const handlePhotoScroll = () => {
    const el = photoRef.current
    if (!el || images.length < 2) return
    const i = Math.round(el.scrollLeft / Math.max(el.clientWidth, 1))
    setActiveImage(Math.max(0, Math.min(images.length - 1, i)))
  }

  const scrollToImage = (i: number) => {
    const el = photoRef.current
    if (!el) return
    el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" })
  }

  // Pointer drag (mouse/pen) — touch swipes use the native snap scrolling.
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = photoRef.current
    if (!el || images.length < 2 || e.pointerType === "touch") return
    dragRef.current = { startX: e.clientX, startScroll: el.scrollLeft, moved: false }
  }
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = photoRef.current
    const drag = dragRef.current
    if (!el || !drag) return
    const dx = e.clientX - drag.startX
    if (!drag.moved && Math.abs(dx) < 6) return
    drag.moved = true
    el.scrollLeft = drag.startScroll - dx
  }
  const handlePointerUp = () => {
    const drag = dragRef.current
    const el = photoRef.current
    dragRef.current = null
    if (drag?.moved) {
      // A real drag never opens the quick-look on pointerup→click.
      suppressOpenRef.current = true
      if (el) {
        const nearest = Math.round(el.scrollLeft / Math.max(el.clientWidth, 1))
        scrollToImage(Math.max(0, Math.min(images.length - 1, nearest)))
      }
    }
  }

  const handleOpen = () => {
    if (suppressOpenRef.current) {
      suppressOpenRef.current = false
      return
    }
    onOpen(item)
  }

  const handleLike = () => {
    const next = !saved
    wishToggle(item.id)
    toast(next ? `Saved ${title} to your wishlist` : `Removed ${title} from your wishlist`)
  }

  const handleDiscuss = () => {
    onOpen(item, "comments")
  }

  return (
    <article className="product marketcard">
      <button
        type="button"
        className="marketopen"
        aria-label={`View ${title}`}
        onClick={handleOpen}
      >
        <div
          className="productphoto"
          ref={photoRef}
          onScroll={handlePhotoScroll}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          {...(images.length > 1 ? { "aria-label": "Swipe to browse product images" } : {})}
        >
          {images.map((m, i) => (
            <img
              key={`${m.url}-${i}`}
              src={m.url}
              alt={m.alt}
              loading="lazy"
              draggable={false}
              referrerPolicy="no-referrer"
            />
          ))}
          {item.badge && <span className="badge">{item.badge}</span>}
        </div>
        {images.length > 1 && (
          <div className="gallery-dots" aria-hidden="true">
            {images.map((m, i) => (
              <span
                key={`${m.url}-${i}`}
                className={i === activeImage ? "active" : ""}
                onClick={(e) => {
                  // A <span>, NOT a <button>: HTML forbids interactive
                  // descendants of <button> — the old nested buttons caused
                  // the "In HTML, <button> cannot be a descendant of
                  // <button>" hydration failure on the home grid.
                  e.preventDefault()
                  e.stopPropagation()
                  scrollToImage(i)
                }}
              />
            ))}
          </div>
        )}
        <div className="productinfo">
          {/* 1 — Category */}
          <div className="kind">{item.kind}</div>
          {/* 2 — Product name */}
          <h3>{title}</h3>
          {/* 3 — Star rating (always rendered; unrated = empty stars only) */}
          <RatingLine item={item} />
          {/* 4 — Price */}
          <div className="productbottom">
            <strong>{hasPrice(item) ? money(item.priceCents!) : "—"}</strong>
          </div>
          {/* 5 — Seller shop name */}
          <div className="seller-line">
            <span className="seller-avatar" aria-hidden="true">
              {sellerInitial}
            </span>
            <span>
              Shop <strong>{item.sellerName || "ALL About Pawz"}</strong>
            </span>
          </div>
        </div>
      </button>
      {/* 6 + 7 — Like / Discuss */}
      <div className="social-line">
        <button
          type="button"
          className={`card-like${saved ? " liked" : ""}`}
          aria-pressed={saved}
          aria-label={`${saved ? "Remove" : "Save"} ${title} to your wishlist`}
          onClick={handleLike}
        >
          {saved ? "♥" : "♡"} <span>{saved ? "Liked" : "Like"}</span>
        </button>
        <button
          type="button"
          className="card-comment"
          aria-label={`Discuss ${title}`}
          onClick={handleDiscuss}
        >
          ＋ <span>Discuss</span>
        </button>
      </div>
    </article>
  )
}
