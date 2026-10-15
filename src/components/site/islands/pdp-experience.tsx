"use client"

import { useState } from "react"
import {
  ProductBuyBox,
  ProductGallery,
  type BuyBoxProduct,
  type GalleryBadge,
} from "@/components/site/islands/product-detail"
import { PawzslyPanel } from "@/components/site/islands/pawzsly-chat"
import type { MiniRec, PdpOption } from "@/lib/shop/taxonomy-db"

// ---------------------------------------------------------------------------
// PdpExperience — client wrapper for the above-the-fold PDP.
//
// Owns the selected-variant state so the buy column and gallery stay in sync
// (variant price in the buy box, variant image in the gallery). Also mounts
// the Pawzsly tab, which needs the product as conversational context.
//
// Layout is DENSE per the owner-approved mockup — buy box LEFT (~40%),
// gallery RIGHT, tight gaps.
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
  if (product.isBestseller) badges.push({ label: "Bestseller", tone: "red" })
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
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,0.4fr)_minmax(0,0.6fr)] lg:gap-10">
        {/* Buy box FIRST on mobile (decision before imagery) */}
        <div className="min-w-0">
          <ProductBuyBox
            product={product}
            selectedVariant={selectedVariant}
            onSelectVariant={setSelectedVariant}
          />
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

      <PawzslyPanel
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
// PdpInfoTabs — Details | Ingredients | Feeding Guide | Shipping & Returns.
// Simple underline tabs per the mockup.
// ---------------------------------------------------------------------------

export type PdpInfoTab = { id: string; label: string; content: React.ReactNode }

export function PdpInfoTabs({ tabs }: { tabs: PdpInfoTab[] }) {
  const [active, setActive] = useState(tabs[0]?.id)
  if (tabs.length === 0) return null
  return (
    <section className="bg-white px-4 py-8 sm:px-6 lg:px-10 lg:py-10" aria-label="Product information">
      <div className="mx-auto max-w-7xl">
        <div role="tablist" className="flex gap-7 overflow-x-auto border-b border-neutral-200">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={active === t.id}
              onClick={() => setActive(t.id)}
              className={`-mb-px whitespace-nowrap border-b-2 px-1 py-3 text-[14px] transition-colors ${
                active === t.id
                  ? "border-neutral-900 font-bold text-neutral-900"
                  : "border-transparent font-medium text-neutral-500 hover:text-neutral-900"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {tabs.map((t) => (
          <div key={t.id} role="tabpanel" hidden={active !== t.id} className="pt-6">
            {t.content}
          </div>
        ))}
      </div>
    </section>
  )
}
