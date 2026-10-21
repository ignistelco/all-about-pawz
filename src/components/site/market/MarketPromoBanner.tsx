import React from "react"
import Link from "next/link"
import { ChevronRight } from "lucide-react"
import type { MarketGridItem } from "@/lib/shop/market-data"

// ---------------------------------------------------------------------------
// MarketPromoBanner — the full-width AA ad banner injected between grid rows
// (owner spec 2026-10-20: "banner between grid rows"; cadence per owner
// directive 2026-10-22: one banner after every 12 cards). Ported from the
// original repo's plp PromoBanner — same structure (image LEFT, ink panel
// RIGHT, AA Pick badge, GET THIS NOW CTA), now routing to the product's REAL
// /products/<slug> page (path-based, crawlable) instead of a quick-look.
//
// The featured product is picked from the page's own listings (best-seller
// first, then sale item, then anything with an image) — the CTA always
// routes to a product the visitor is already shopping.
// ---------------------------------------------------------------------------

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`

/** Pick the banner's featured product from the page's own listings. */
export function pickMarketBannerItem(items: MarketGridItem[]): MarketGridItem | null {
  if (items.length === 0) return null
  const byBadge = (badge: string) => items.find((p) => (p.badge ?? "").toLowerCase() === badge)
  return (
    byBadge("bestseller") ||
    items.find((p) => p.priceCents != null && p.compareAtPriceCents != null && p.compareAtPriceCents > p.priceCents) ||
    items.find((p) => p.image != null) ||
    items[0]
  )
}

/** A banner renders after this many cards — between rows, never trailing. */
export const BANNER_EVERY = 12

export function MarketPromoBanner({ item }: { item: MarketGridItem }) {
  const href = `/products/${item.slug}`
  const onSale =
    item.priceCents != null &&
    item.compareAtPriceCents != null &&
    item.compareAtPriceCents > item.priceCents
  const compareAt = onSale && item.compareAtPriceCents != null && item.priceCents != null
    ? money(item.compareAtPriceCents)
    : null

  return (
    <section aria-label="Featured deal" className="market-banner">
      <div className="market-banner-photo">
        {item.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.image} alt={item.name} loading="lazy" referrerPolicy="no-referrer" />
        ) : null}
        <span className="market-banner-badge">AA Pick</span>
      </div>
      <div className="market-banner-body">
        <p className="market-banner-eyebrow">{item.kind || "All About Pawz"}</p>
        <h2 className="market-banner-title">{item.name}</h2>
        <p className="market-banner-price">
          {item.priceCents != null && <span>{money(item.priceCents)}</span>}
          {compareAt && <s>{compareAt}</s>}
        </p>
        <Link href={href} className="market-banner-cta">
          Get This Now
          <ChevronRight className="market-banner-arrow" strokeWidth={3} aria-hidden="true" />
        </Link>
      </div>
    </section>
  )
}
