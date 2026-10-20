"use client"

import React, { useState } from "react"
import { useCart } from "@/lib/wizard/cart-store"
import { displayTitle, money, RatingLine, hasPrice, type MarketGridItem } from "./market-ui"
import { useMarketChrome } from "./chrome"

// ---------------------------------------------------------------------------
// MarketProductCard — the design's marketplace card (owner rescan
// 2026-10-20): borderless, photo with lime badge + heart, "DOG · NUTRITION"
// eyebrow, clean serif title, rating line, price row with the round "+".
//
//   • photo aspect 4/4.7 + badge (Sale / Bestseller / New)
//   • ♡ wish circle on the photo (top-right, thin hairline border)
//   • kind eyebrow (animal · intent)
//   • clean one-line serif title — displayTitle strips the flattened
//     "Base - Base Variant" supplier suffix; line-clamped to 2 lines
//   • REAL rating line or "No reviews yet"
//   • price left + round "+" right — the REAL shared cart (useCart.add)
//   • card click (photo + text) opens the PdpOverlay quick-look (onOpen)
// ---------------------------------------------------------------------------

export function MarketProductCard({
  item,
  onOpen,
}: {
  item: MarketGridItem
  onOpen: (item: MarketGridItem, target?: "top" | "comments") => void
}) {
  const { toast } = useMarketChrome()
  const addToBag = useCart((s) => s.add)
  const [saved, setSaved] = useState(false)

  const title = displayTitle(item.name)

  const handleWish = () => {
    setSaved((prev) => {
      toast(prev ? "Removed from your wishlist" : "Saved to your wishlist")
      return !prev
    })
  }

  const handleQuickAdd = () => {
    if (!hasPrice(item)) {
      // No honest price yet — open the quick-look (its Add guards the same way).
      onOpen(item)
      return
    }
    addToBag({
      productId: item.id,
      name: title,
      price: money(item.priceCents!),
      image: item.image,
      alt: item.alt,
      badge: item.badge,
      category: item.kind,
    })
    toast(`Added ${title} to your bag ✓`)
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
          {item.badge && <span className="badge">{item.badge}</span>}
        </div>
        <div className="productinfo">
          <div className="kind">{item.kind}</div>
          <h3>{title}</h3>
          <RatingLine item={item} />
        </div>
      </button>

      {/* Price row — price left, round "+" right (the design card's quick add) */}
      <div className="productbottom">
        <strong>{item.priceCents != null ? money(item.priceCents) : "—"}</strong>
        <button
          type="button"
          className="plusbtn"
          aria-label={`Quick add ${title} to bag`}
          onClick={handleQuickAdd}
        >
          +
        </button>
      </div>

      {/* ♡ wish — the design's heart circle on the photo (top-right) */}
      <button
        type="button"
        className={`wish${saved ? " saved" : ""}`}
        aria-pressed={saved}
        aria-label={`${saved ? "Remove" : "Save"} ${title}`}
        onClick={handleWish}
      >
        {saved ? "♥" : "♡"}
      </button>
    </article>
  )
}
