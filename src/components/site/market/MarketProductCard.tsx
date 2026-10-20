"use client"

import React, { useSyncExternalStore } from "react"
import { useWishlist } from "@/lib/wishlist-store"
import { displayTitle, money, RatingLine, hasPrice, type MarketGridItem } from "./market-ui"
import { useMarketChrome } from "./chrome"

// ---------------------------------------------------------------------------
// MarketProductCard — the ONE shared product card (owner directive
// 2026-10-20), rendered everywhere the grid appears: the home page's
// "Good choices for everyday care" grid, the /shop marketplace landing, and
// every category page. Exactly SEVEN elements, in this order:
//
//   1. Category          (.kind eyebrow — "DOG · NUTRITION")
//   2. Product name      (clean serif-free title — displayTitle strips the
//                         supplier's flattened "Base - Base Variant" echo)
//   3. Star rating       (stars ALWAYS render; unrated = five empty stars +
//                         honest "No reviews yet" — never blank)
//   4. Price             (16px strong; "—" when the price isn't honest yet)
//   5. Seller shop name  ("Shop ALL About Pawz" today — the REAL sold-by
//                         attribution, so each seller's own designation
//                         appears the moment they onboard)
//   6. Like              (the REAL persisted wishlist store)
//   7. Discuss           (opens the product conversation in the quick-look)
//
//   NO product description on the card — descriptions live on the product
//   page (owner: "Why are you putting a full description in a product card").
//   Photo: square, proportional, on the whitened-image pipeline's white
//   ground. Card click opens the shared PdpOverlay quick-look.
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
        onClick={() => onOpen(item)}
      >
        <div className="productphoto">
          {item.image && (
            <img src={item.image} alt={item.alt} loading="lazy" referrerPolicy="no-referrer" />
          )}
        </div>
        <div className="productinfo">
          {/* 1 — Category */}
          <div className="kind">{item.kind}</div>
          {/* 2 — Product name */}
          <h3>{title}</h3>
          {/* 3 — Star rating (always rendered) */}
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
