"use client"

import { useState } from "react"
import {
  ProductBuyBox,
  ProductGallery,
  type BuyBoxProduct,
  type GalleryBadge,
} from "@/components/site/islands/product-detail"
import { PdpPawzsly } from "@/components/site/islands/pdp-pawzsly"
import { DeliveryEstimate } from "@/components/site/shop/delivery-estimate"
import type { MiniRec, PdpOption } from "@/lib/shop/taxonomy-db"

// ---------------------------------------------------------------------------
// PdpExperience — client wrapper for the above-the-fold PDP.
//
// Owns the selected-variant state so the buy column and gallery stay in sync
// (variant price in the buy box, variant image in the gallery). Also mounts
// the Pawzsly tab, which needs the product as conversational context.
// ---------------------------------------------------------------------------

export type PdpExperienceProduct = BuyBoxProduct & {
  media: { url: string; alt: string | null }[]
}

export function PdpExperience({
  product,
  recommendations,
}: {
  product: PdpExperienceProduct
  recommendations: MiniRec[]
}) {
  const [selectedVariant, setSelectedVariant] = useState<PdpOption | null>(null)

  const badges: GalleryBadge[] = []
  if (product.isBestseller) badges.push({ label: "Bestseller", tone: "black" })
  if (product.isOnSale) badges.push({ label: "Sale", tone: "red" })
  if (
    product.stockQuantity != null &&
    product.inStock &&
    product.stockQuantity <= 5 &&
    product.stockQuantity > 0
  ) {
    badges.push({ label: "Low Stock", tone: "red" })
  }

  return (
    <>
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,0.42fr)_minmax(0,0.58fr)] lg:gap-14">
        {/* Buy box FIRST on mobile (Apple pattern: decision before imagery) */}
        <div className="min-w-0">
          <ProductBuyBox
            product={product}
            selectedVariant={selectedVariant}
            onSelectVariant={setSelectedVariant}
          />
          <div className="mt-5">
            <DeliveryEstimate slug={product.slug} />
          </div>
        </div>
        {/* Gallery second on mobile, right on desktop */}
        <div className="min-w-0">
          <div className="lg:sticky lg:top-24">
            <ProductGallery
              images={product.media}
              name={product.name}
              badges={badges}
              activeImage={selectedVariant?.image ?? null}
            />
          </div>
        </div>
      </div>

      <PdpPawzsly
        product={{
          id: product.id,
          name: selectedVariant ? `${product.name} — ${selectedVariant.label}` : product.name,
          brand: product.brand,
          priceCents: selectedVariant?.priceCents ?? product.priceCents,
        }}
        recommendations={recommendations}
      />
    </>
  )
}

// ---------------------------------------------------------------------------
// PdpInfoTabs — clean below-fold tabs: Description | Ingredients |
// Feeding Guide | Shipping & Returns. Minimal black-accent styling.
// ---------------------------------------------------------------------------

export type PdpInfoTab = { id: string; label: string; content: React.ReactNode }

export function PdpInfoTabs({ tabs }: { tabs: PdpInfoTab[] }) {
  const [active, setActive] = useState(tabs[0]?.id)
  if (tabs.length === 0) return null
  return (
    <section className="bg-white px-4 py-12 sm:px-6 lg:px-10 lg:py-16" aria-label="Product information">
      <div className="mx-auto max-w-7xl">
        <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-neutral-200">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={active === t.id}
              onClick={() => setActive(t.id)}
              className={`-mb-px whitespace-nowrap border-b-[3px] px-5 py-3.5 text-[13px] font-bold uppercase tracking-[0.08em] transition-colors ${
                active === t.id ? "border-black text-black" : "border-transparent text-neutral-400 hover:text-neutral-900"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {tabs.map((t) => (
          <div key={t.id} role="tabpanel" hidden={active !== t.id} className="pt-8">
            {t.content}
          </div>
        ))}
      </div>
    </section>
  )
}
