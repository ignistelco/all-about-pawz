"use client"

import Link from "next/link"
import { ShoppingBag, Star, PawPrint } from "lucide-react"
import { useQuickAdd } from "@/lib/shop/quick-add-store"
import { parsePriceToCents } from "@/lib/wizard/cart-store"
import { cleanText } from "@/lib/shop/clean-text"
import { isSupplierName } from "@/lib/shop/supplier-blocklist"
import type { SoldByAttribution } from "@/lib/shop/types"

// ---------------------------------------------------------------------------
// ProductCard — the ONE global card component per enterprise-page-spec.md §6.
// Used everywhere: PLP grid, sliders, compact rows.
// Anatomy (top → bottom):
//   1. Image (65-70% of card height, hover quick-add overlay; branded PawPrint
//      fallback when no image)
//   2. Badge (SALE red / NEW black / BEST SELLER black / LOW STOCK red, one max)
//   3. Category eyebrow (small caps, links to category; hidden if supplier name — R5)
//   4. Product name (18px, 2-line clamp, links to PDP)
//   5. Stars from real review data (item 26; "No reviews yet" when zero — never fake)
//   6. Price (21px bold + ~~$Y~~ muted + -N% badge IF compare_at)
//   7. Sold by — the seller's shop (linked to their storefront) or the
//      house shop, Pawz Shop, for platform stock. Resolved by the data
//      layer for EVERY card (lib/sellers/sold-by) — never omitted.
//   8. Hover quick-add (appears on hover, always visible on touch)
// ---------------------------------------------------------------------------

type ProductData = {
  id: string
  name: string
  slug: string
  price: string
  image: string | null
  alt?: string | null
  badge?: string | null
  category?: string | null
  /** Clean plain-text blurb, shown as a 2-line clamp so every card keeps the same height. */
  shortDescription?: string | null
  isOnSale?: boolean
  isNew?: boolean
  isBestseller?: boolean
  isLowStock?: boolean
  /** Availability truth when the source knows it. Explicit false →
   *  the card shows SOLD OUT instead of Quick Add. Undefined = the
   *  source doesn't track it (dropship default: purchasable). */
  inStock?: boolean
  compareAtPriceCents?: number | null
  priceCents?: number | null
  basePriceCents?: number | null
  /** Real review aggregates. Prefer these; `rating` is the legacy ShopProduct shape. */
  ratingAvg?: number | null
  ratingCount?: number
  rating?: { avg: number; count: number } | null
  /** Who sells this item — a seller's shop (href → their storefront) or
   *  Pawz Shop for platform stock. Required: a card never renders
   *  without naming its seller. */
  soldBy: SoldByAttribution
}

export function ProductCard({ product, priority = false }: { product: ProductData; priority?: boolean }) {
  const href = `/products/${product.slug}`
  const openQuickAdd = useQuickAdd((s) => s.openQuickAdd)

  // Badge priority per spec: SALE → LOW STOCK → NEW → BEST SELLER (one max)
  // Colors: SALE red, LOW STOCK red, NEW black, BEST SELLER black
  const badge = product.isOnSale ? { text: "SALE", bg: "#dc2626" }
    : product.isLowStock ? { text: "LOW STOCK", bg: "#dc2626" }
    : product.isNew ? { text: "NEW", bg: "#000" }
    : product.isBestseller ? { text: "BEST SELLER", bg: "#000" }
    : null

  // A blurb that only repeats the title adds nothing — hide it.
  const rawBlurb = cleanText(product.shortDescription)
  const blurb = rawBlurb && rawBlurb.toLowerCase().replace(/[^a-z0-9]/g, "") !== product.name.toLowerCase().replace(/[^a-z0-9]/g, "") ? rawBlurb : ""

  // Discount percentage
  const discountPct = product.compareAtPriceCents && product.priceCents
    ? Math.round((1 - product.priceCents / product.compareAtPriceCents) * 100)
    : null

  // R5: supplier names must never appear in public UI. Some listing pages pass
  // the product brand through as `category`; hide the eyebrow entirely if the
  // value matches a known supplier (e.g. "CJ DROPSHIPPING").
  const showCategory = product.category && !isSupplierName(product.category) ? product.category : null

  // Item 26: stars driven by REAL review data. Normalize both data shapes
  // (enterprise EntGridItem ratingAvg/ratingCount, legacy ShopProduct rating).
  // Zero reviews → honest "No reviews yet", never a fake rating.
  const ratingCount = product.ratingCount ?? product.rating?.count ?? 0
  const ratingAvgRaw = product.ratingAvg ?? product.rating?.avg ?? null
  const ratingAvg = ratingAvgRaw != null && ratingCount > 0 ? ratingAvgRaw : null
  const filledStars = ratingAvg != null ? Math.round(ratingAvg) : 0

  // Strike price
  const strikePrice = product.isOnSale && product.compareAtPriceCents
    ? `$${(product.compareAtPriceCents / 100).toFixed(2)}`
    : null

  // QUICK ADD = QUICK CHECKOUT (owner directive 2026-10-21): the button
  // opens the quick checkout modal with this product — it does NOT add
  // to the bag and never routes to the PDP.
  const handleQuickAdd = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    openQuickAdd({
      id: product.id,
      name: product.name,
      slug: product.slug,
      priceCents: product.priceCents ?? parsePriceToCents(product.price),
      image: product.image,
      category: showCategory ?? product.category,
      description: product.shortDescription,
      ratingAvg,
      ratingCount,
    })
  }

  return (
    <article className="group flex flex-col overflow-hidden border border-stone-200 bg-white transition-[border-color,box-shadow,transform] duration-300 hover:-translate-y-1 hover:border-orange-600 hover:shadow-[0_14px_30px_rgba(28,25,23,0.10)]">
      {/* Image — 65-70% of card, hover quick-add overlay */}
      <div className="relative aspect-[4/5] overflow-hidden bg-white p-3 sm:p-5">
        {badge && (
          <span
            className="absolute left-0 top-0 z-10 px-3.5 py-2 text-[13px] font-bold tracking-[0.1em] text-white uppercase"
            style={{ backgroundColor: badge.bg }}
          >
            {badge.text}
          </span>
        )}
        <Link href={href} aria-label={`View ${product.name}`} className="block h-full w-full cursor-pointer">
          {product.image ? (
            <img
              src={product.image}
              alt={product.alt || product.name}
              width={512}
              height={512}
              loading={priority ? "eager" : "lazy"}
              className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 bg-neutral-50">
              <PawPrint className="h-12 w-12 text-neutral-300" aria-hidden="true" />
              <span className="text-[12px] font-medium text-neutral-400">Image coming soon</span>
            </div>
          )}
        </Link>
        {/* Hover quick-add — appears on hover ONLY (owner directive
            2026-10-21, restated: hover-reveal, black, centered; touch
            devices never see it, so it cannot shift the mobile layout).
            A product KNOWN to be sold out says so instead of offering
            a Quick Add that cannot be fulfilled. */}
        {product.inStock === false ? (
          <div
            aria-label={`${product.name} is sold out`}
            className="absolute bottom-3 left-3 right-3 flex cursor-not-allowed items-center justify-center gap-2 bg-neutral-500 py-3 text-[12px] font-bold tracking-[0.1em] text-white uppercase opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
          >
            Sold Out
          </div>
        ) : (
        <button
          onClick={handleQuickAdd}
          aria-label={`Quick checkout ${product.name}`}
          className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center gap-2 whitespace-nowrap border border-border bg-white px-6 py-3 text-[12px] font-bold tracking-[0.1em] text-brand-teal uppercase opacity-0 shadow-[0_10px_30px_rgba(0,0,0,0.25)] transition-opacity duration-200 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:hidden"
          style={{ backgroundColor: "#000" }}
        >
          <ShoppingBag className="h-4 w-4" /> QUICK ADD
        </button>
        )}
      </div>

      {/* 2-7. Info block */}
      <div className="flex flex-1 flex-col p-6">
        {/* 3. Category eyebrow — hidden when value is a supplier name (R5) */}
        {showCategory && (
          <Link
            href={`/shop?category=${encodeURIComponent(showCategory)}`}
            className="text-[11px] font-bold tracking-[0.16em] text-stone-500 uppercase underline-offset-4 decoration-orange-600 decoration-2 hover:underline"
          >
            {showCategory}
          </Link>
        )}

        {/* 4. Product name — 2-line clamp */}
        <Link
          href={href}
          className="mt-2 text-[18px] leading-[1.4] font-semibold text-stone-950 underline-offset-4 decoration-orange-600 decoration-2 hover:underline line-clamp-2"
        >
          {product.name}
        </Link>

        {/* 4b. Short description */}
        {blurb && (
          <p className="mt-1.5 line-clamp-2 text-[14px] leading-[1.5] text-neutral-600">
            {blurb}
          </p>
        )}

        {/* 4c. Stars — ALWAYS rendered (owner directive 2026-10-20): real
            review data fills them; zero reviews renders five empty stars
            beside the honest "No reviews yet" — never blank space. */}
        <div
          className="mt-2 flex items-center gap-1.5"
          aria-label={
            ratingAvg != null
              ? `Rated ${ratingAvg} out of 5 from ${ratingCount} review${ratingCount === 1 ? "" : "s"}`
              : "No reviews yet"
          }
        >
          <span className="flex items-center gap-0.5" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <Star
                key={i}
                className={`h-4 w-4 ${i < filledStars ? "fill-amber-400 text-amber-400" : "fill-neutral-200 text-neutral-200"}`}
              />
            ))}
          </span>
          {ratingAvg != null ? (
            <span className="text-[13px] font-semibold text-neutral-600">({ratingCount})</span>
          ) : (
            <span className="text-[12.5px] text-neutral-400">No reviews yet</span>
          )}
        </div>

        {/* 5. Price row */}
        <div className="mt-2 flex items-center gap-2">
          <span className="text-[21px] font-bold text-stone-950">{product.price}</span>
          {strikePrice && (
            <span className="text-[15px] text-neutral-500 line-through">{strikePrice}</span>
          )}
          {discountPct && discountPct > 0 && (
            <span className="text-[14px] font-bold text-orange-800">-{discountPct}%</span>
          )}
        </div>

        {/* 6. Sold by — the shop the customer is buying from */}
        <p className="mt-1.5 text-[12.5px] text-neutral-500">
          Sold by{" "}
          {product.soldBy.href ? (
            <Link
              href={product.soldBy.href}
              className="font-semibold text-stone-700 underline-offset-4 decoration-orange-600 decoration-2 hover:underline"
            >
              {product.soldBy.name}
            </Link>
          ) : (
            <span className="font-semibold text-stone-700">{product.soldBy.name}</span>
          )}
        </p>
      </div>
    </article>
  )
}
