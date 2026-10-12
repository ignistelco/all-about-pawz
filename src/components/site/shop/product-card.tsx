"use client"

import Link from "next/link"
import { useState } from "react"
import { ShoppingBag } from "lucide-react"
import { useCart } from "@/lib/wizard/cart-store"
import { cleanText } from "@/lib/shop/clean-text"

const NAVY = "#002B5C"

// ---------------------------------------------------------------------------
// ProductCard — the ONE global card component per enterprise-page-spec.md §6.
// Used everywhere: PLP grid, sliders, compact rows.
// Anatomy (top → bottom):
//   1. Image (65-70% of card height, hover quick-add overlay)
//   2. Badge (SALE red / NEW black / BEST SELLER black / LOW STOCK red, one max)
//   3. Category eyebrow (small caps, links to category)
//   4. Product name (16px, 2-line clamp, links to PDP)
//   5. Price (18px bold + ~~$Y~~ muted + -N% badge IF compare_at)
//   6. Hover quick-add (appears on hover, not always visible)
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
  compareAtPriceCents?: number | null
  priceCents?: number | null
  basePriceCents?: number | null
}

export function ProductCard({ product, priority = false }: { product: ProductData; priority?: boolean }) {
  const href = `/products/${product.slug}`
  const add = useCart((s) => s.add)
  const [added, setAdded] = useState(false)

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

  // Strike price
  const strikePrice = product.isOnSale && product.compareAtPriceCents
    ? `$${(product.compareAtPriceCents / 100).toFixed(2)}`
    : null

  const handleAddToCart = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    add({
      productId: product.id,
      name: product.name,
      price: product.price,
      image: product.image,
      alt: product.alt,
      badge: product.badge,
      category: product.category,
    })
    setAdded(true)
    setTimeout(() => setAdded(false), 2000)
  }

  return (
    <article className="group flex flex-col overflow-hidden border border-stone-200 bg-white transition-[border-color,box-shadow,transform] duration-300 hover:-translate-y-1 hover:border-orange-600 hover:shadow-[0_14px_30px_rgba(28,25,23,0.10)]">
      {/* Preserve source image proportions instead of forcing a square crop. */}
      <div className="relative aspect-[4/5] overflow-hidden bg-white p-3 sm:p-5">
        {badge && (
          <span className="absolute left-0 top-0 z-10 bg-stone-950 px-3 py-1.5 text-[12px] font-bold tracking-[0.1em] text-white uppercase">
            {badge}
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
            <div className="flex h-full items-center justify-center">
              <span className="text-[14px] text-neutral-400">No image</span>
            </div>
          )}
        </Link>
      </div>

      {/* 2-7. Info block */}
      <div className="flex flex-1 flex-col p-5">
        {/* 3. Category eyebrow */}
        {product.category && (
          <Link
            href={`/shop?category=${encodeURIComponent(product.category)}`}
            className="text-[10px] font-bold tracking-[0.16em] text-stone-500 uppercase underline-offset-4 decoration-orange-600 decoration-2 hover:underline"
          >
            {product.category}
          </Link>
        )}

        {/* 4. Product name — 2-line clamp */}
        <Link
          href={href}
          className="mt-2 text-[17px] leading-[1.35] font-semibold text-stone-950 underline-offset-4 decoration-orange-600 decoration-2 hover:underline line-clamp-2"
        >
          {product.name}
        </Link>

        {/* 4b. Short description */}
        {blurb && (
          <p className="mt-1.5 line-clamp-2 text-[13px] leading-[1.5] text-neutral-600">
            {blurb}
          </p>
        )}

        {/* 5. Stars + count — empty state: unfilled stars */}
        <div className="mt-2 flex items-center gap-1.5">
          <span className="flex items-center gap-[2px]" aria-label={`Rated ${product.rating?.avg?.toFixed(1) || 0} out of 5`}>
            {Array.from({ length: 5 }).map((_, i) => (
              <Star
                key={i}
                className={`h-[15px] w-[15px] ${
                  product.rating && product.rating.count > 0 && i < Math.round(product.rating.avg)
                    ? "fill-orange-600 text-orange-600"
                    : "fill-none text-stone-300"
                }`}
                strokeWidth={1.5}
              />
            ))}
          </span>
          <span className="text-[13px] text-stone-600">
            ({product.rating?.count || 0})
          </span>
        </div>

        {/* 6. Price row */}
        <div className="mt-2 flex items-center gap-2">
          <span className="text-[20px] font-bold text-stone-950">{product.price}</span>
          {strikePrice && (
            <span className="text-[14px] text-neutral-500 line-through">{strikePrice}</span>
          )}
          {discountPct && discountPct > 0 && (
            <span className="text-[13px] font-bold text-orange-800">-{discountPct}%</span>
          )}
        </div>

        {/* 7. ADD TO CART — full-width, always visible */}
        <button
          onClick={handleAddToCart}
          disabled={added}
          className="mt-4 flex w-full items-center justify-center gap-2 border border-black py-3 text-[12px] font-bold tracking-[0.1em] uppercase transition-colors hover:bg-neutral-800"
          style={{
            backgroundColor: added ? "#16a34a" : "#000",
            color: "#fff",
          }}
        >
          {added ? (
            <>
              <ShoppingBag className="h-4 w-4" /> ADDED!
            </>
          ) : (
            <>
              <ShoppingBag className="h-4 w-4" /> ADD TO CART
            </>
          )}
        </button>
      </div>
    </article>
  )
}
