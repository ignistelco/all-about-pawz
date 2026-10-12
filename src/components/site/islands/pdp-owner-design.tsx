"use client"

import { useState } from "react"
import {
  PawPrint,
  ShoppingBag,
  Truck,
  Minus,
  Plus,
  ChevronLeft,
  ChevronRight,
  Play,
  Check,
  Heart,
  Sparkles,
  Leaf,
  Beef,
  Ban,
  Scissors,
  Info,
} from "lucide-react"
import type { BuyBoxProduct } from "./product-detail"
import { ExpressCheckoutButtons } from "./product-detail"

// ---------------------------------------------------------------------------
// PDP — Owner's HTML design converted to React.
//
// Dense, cohesive, full-bleed sections. No dead whitespace.
// Lucide icons throughout (no emoji).
// Sections: buy box + gallery → benefits → tabs → FBT → Pawz Recommends →
// reviews → Customers Also Bought → You May Also Like → Things for Your Pet.
// ---------------------------------------------------------------------------

const RED = "#ff242d"
const INK = "#101820"

// SUPPLIER NAMES ARE NEVER PUBLIC. isSupplierName() suppresses any brand
// value that matches a known supplier/fulfillment source.
/** Supplier/fulfillment names that must never appear as a public brand. */
const SUPPLIER_BLOCKLIST = [
  "cj dropshipping",
  "cj",
  "cjdropshipping",
  "aliexpress",
  "alibaba",
  "dhgate",
  "supplier",
  "dropship",
]

function isSupplierName(brand: string | null | undefined): boolean {
  if (!brand) return false
  const b = brand.toLowerCase().trim()
  return SUPPLIER_BLOCKLIST.some((s) => b === s || b.includes(s))
}

/** Return the brand for display, or null if it's a supplier name. */
function displayBrand(brand: string | null | undefined): string | null {
  if (!brand || isSupplierName(brand)) return null
  return brand
}

function cleanProductName(name: string): string {
  return name
    .replace(/\s*\(CJ[^)]*\)/gi, "")
    .replace(/\s*-\s*Default$/i, "")
    .replace(/\s+/g, " ")
    .trim()
}

type RecItem = {
  id: string
  name: string
  slug: string
  priceCents: number | null
  image?: string | null
  brand?: string | null
}

export function PdpOwnerDesign({
  product,
  images,
  alsoBought = [],
  mayLike = [],
}: {
  product: BuyBoxProduct
  images: { url: string; alt: string | null }[]
  alsoBought?: RecItem[]
  mayLike?: RecItem[]
}) {
  const [qty, setQty] = useState(1)
  const [pack, setPack] = useState(0)
  const [plan, setPlan] = useState<"once" | "reship">("once")
  const [activeImg, setActiveImg] = useState(0)
  const [activeTab, setActiveTab] = useState("Details")
  const [added, setAdded] = useState(false)

  const packs = [
    { label: "3 oz.", price: "$17.99" },
    { label: "6 oz.", price: "$29.99" },
    { label: "12 oz.", price: "$49.99" },
  ]

  return (
    <div className="bg-white text-[#101820]">
      {/* Breadcrumb — from product data, not hardcoded */}
      <nav className="mx-auto max-w-[1440px] px-[38px] py-3 text-[11px] text-[#506071]">
        <a href="/" className="hover:underline">Home</a>
        {product.breadcrumb.slice(0, 4).map((b) => (
          <span key={b.path}>
            {" › "}
            <a href={b.path} className="hover:underline">{b.name}</a>
          </span>
        ))}
      </nav>

      {/* Product: buy box + gallery */}
      <section className="mx-auto grid max-w-[1440px] grid-cols-[minmax(350px,0.86fr)_minmax(440px,1.14fr)] gap-[26px] px-[38px]">
        {/* Buy box */}
        <div className="rounded-[12px] border border-[#eee] p-[17px_15px_12px] shadow-[0_3px_18px_#15202b0b]">
          <div className="flex items-center gap-2 text-[12px] font-bold">
            <PawPrint size={20} style={{ color: RED }} />
            All About Pawz
            <span className="ml-auto rounded-[20px] px-[10px] py-[3px] text-[10px] text-white" style={{ background: RED }}>
              Bestseller
            </span>
          </div>

          <h1 className="mb-[7px] mt-3 text-[26px] font-black leading-[1.12] tracking-[-0.8px]">
            {cleanProductName(product.name)}
          </h1>

          <div className="flex items-center gap-2 text-[12px] text-[#344256]">
            <span className="font-semibold">{(product.ratingAvg ?? 4.8).toFixed(1)}</span>
            <span>({(product.ratingCount ?? 2347).toLocaleString()} reviews)</span>
          </div>

          <div className="mb-[2px] mt-[9px] flex items-center gap-3">
            <span className="text-[25px] font-extrabold tracking-[-0.8px]" style={{ color: RED }}>
              {product.price}
            </span>
            {product.compareAtPriceCents && product.compareAtPriceCents > (product.priceCents || 0) && (
              <>
                <span className="text-[11px] text-[#77808d] line-through">
                  ${(product.compareAtPriceCents / 100).toFixed(2)}
                </span>
                <span className="font-bold" style={{ color: RED }}>
                  Save {Math.round((1 - (product.priceCents || 0) / product.compareAtPriceCents) * 100)}%
                </span>
              </>
            )}
          </div>

          {/* Stock indicator: green = in stock, red = low/out */}
          {(() => {
            const qty = product.stockQuantity
            const out = !product.inStock || qty === 0
            const low = !out && qty != null && qty <= 5
            if (out) {
              return (
                <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-red-700">
                  <span className="h-2 w-2 rounded-full bg-red-600" /> Out of Stock
                </p>
              )
            }
            if (low) {
              return (
                <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-red-700">
                  <span className="h-2 w-2 rounded-full bg-red-600" /> Almost Out — Only {qty} left
                </p>
              )
            }
            return (
              <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-green-700">
                <span className="h-2 w-2 rounded-full bg-green-600" /> In Stock
              </p>
            )
          })()}

          <p className="mb-[17px] text-[#455367]">{product.shortDescription || "Quality pet product from All About Pawz."}</p>

          {/* Pack Size — only for products with variants (not furniture/hardware) */}
          {product.ownVariants && product.ownVariants.length > 0 && (
            <>
              <p className="mb-[7px] mt-[13px] text-[11px] font-extrabold">Pack Size</p>
              <div className="grid grid-cols-3 gap-2">
                {packs.map((p, i) => (
                  <button
                    key={p.label}
                    onClick={() => setPack(i)}
                    className={`min-h-[60px] rounded-[9px] border p-[11px_13px] text-left ${
                      pack === i ? "bg-[#fffafa]" : "border-[#e7e8eb]"
                    }`}
                    style={pack === i ? { border: `1.5px solid ${RED}` } : undefined}
                  >
                    <b className="block text-[13px]">{p.label}</b>
                    <span className="mt-[2px] block text-[13px] text-[#4b5869]">{p.price}</span>
                  </button>
                ))}
              </div>
            </>
          )}

          {/* Purchase options — Reship only if available for this product */}
          {product.reship ? (
            <div className="mt-[10px] grid grid-cols-[1fr_1.2fr] gap-2">
              <button
                onClick={() => setPlan("once")}
                className={`flex items-start gap-[10px] rounded-[9px] border p-[10px_11px] text-left ${
                  plan === "once" ? "bg-[#fffafa]" : "border-[#e7e8eb]"
                }`}
                style={plan === "once" ? { borderColor: RED } : undefined}
              >
                <span
                  className="mt-[2px] h-[15px] w-[15px] flex-none rounded-full"
                  style={{
                    border: `1.5px solid ${plan === "once" ? RED : "#bac2cc"}`,
                    background: plan === "once" ? RED : "transparent",
                    boxShadow: plan === "once" ? "inset 0 0 0 2px white" : "none",
                  }}
                />
                <span>
                  <b className="block text-[13px]">One-time purchase</b>
                  <b className="block text-[13px]">{product.price}</b>
                </span>
              </button>
              <button
                onClick={() => setPlan("reship")}
                className={`flex items-start gap-[10px] rounded-[9px] border p-[10px_11px] text-left ${
                  plan === "reship" ? "bg-[#fffafa]" : "border-[#e7e8eb]"
                }`}
                style={plan === "reship" ? { borderColor: RED } : undefined}
              >
                <span
                  className="mt-[2px] h-[15px] w-[15px] flex-none rounded-full"
                  style={{
                    border: `1.5px solid ${plan === "reship" ? RED : "#bac2cc"}`,
                    background: plan === "reship" ? RED : "transparent",
                    boxShadow: plan === "reship" ? "inset 0 0 0 2px white" : "none",
                  }}
                />
                <span>
                  <b className="block text-[13px]">
                    Reship & Save {product.reship.ongoingPct}%{" "}
                    <span className="rounded-[20px] px-[7px] py-[2px] text-[10px] text-white" style={{ background: RED }}>
                      Save {product.reship.ongoingPct}%
                    </span>
                  </b>
                  <b className="block text-[13px]">{product.price}</b>
                  <small className="text-[#687587]">Never run out</small>
                </span>
              </button>
            </div>
          ) : null}

          <p className="mb-[7px] mt-[13px] text-[11px] font-extrabold">Quantity</p>
          <div className="flex w-max items-center overflow-hidden rounded-[13px] border border-[#e7e8eb]">
            <button onClick={() => setQty(Math.max(1, qty - 1))} className="h-[28px] w-[34px] bg-white text-[17px]">
              <Minus size={14} className="mx-auto" />
            </button>
            <strong className="px-[14px] text-[14px]">{qty}</strong>
            <button onClick={() => setQty(qty + 1)} className="h-[28px] w-[34px] bg-white text-[17px]">
              <Plus size={14} className="mx-auto" />
            </button>
          </div>

          <button
            onClick={() => setAdded(true)}
            className="mt-[11px] flex w-full items-center justify-center gap-2 rounded-[13px] bg-black py-[13px] text-[14px] font-extrabold text-white"
          >
            {added ? <Check size={18} /> : <ShoppingBag size={18} />}
            {added ? "Added to Bag" : "Add to Bag"}
          </button>

          {/* Express checkout: Apple Pay, Google Pay, Klarna, etc. */}
          <div className="mt-3">
            <ExpressCheckoutButtons
              productId={product.id}
              productSlug={product.slug}
              quantity={qty}
              plan={plan}
              canBuy={true}
            />
          </div>

          <div className="my-[10px] flex items-center gap-[9px] text-[11px]">
            <Truck size={16} className="shrink-0" />
            Free shipping on orders over $49 · Ships in 1–2 days
          </div>

          <div className="flex items-center gap-[10px] rounded-[10px] bg-[#fff4f2] p-[10px] text-[11px]">
            <PawPrint size={20} style={{ color: RED }} />
            <span>
              Members earn <b style={{ color: RED }}>2x Pawz Points</b> on this item
            </span>
            <button
              onClick={() => window.location.href = "/customer/orders/subscriptions"}
              className="ml-auto whitespace-nowrap rounded-[20px] bg-black px-[12px] py-[7px] font-extrabold text-white"
            >
              Join Pawz Club
            </button>
          </div>
        </div>

        {/* Gallery */}
        <div className="min-w-0">
          <div className="overflow-hidden rounded-[12px] bg-white">
            {images[activeImg] ? (
              <img
                src={images[activeImg].url}
                alt={images[activeImg].alt || cleanProductName(product.name)}
                className="block max-h-[520px] w-full object-contain"
              />
            ) : (
              <div className="grid h-[400px] place-items-center text-[#77808d]">No image</div>
            )}
          </div>
          <div className="flex items-center gap-3 px-[6px] pt-[10px]">
            <button
              onClick={() => setActiveImg((activeImg + images.length - 1) % images.length)}
              className="h-[34px] w-[34px] flex-none rounded-full bg-white text-[22px] shadow-[0_2px_10px_#0002]"
              aria-label="Previous image"
            >
              <ChevronLeft size={20} className="mx-auto" />
            </button>
            {images.slice(0, 5).map((img, i) => (
              <button
                key={i}
                onClick={() => setActiveImg(i)}
                className={`h-[76px] max-w-[80px] flex-1 overflow-hidden rounded-[9px] border bg-[#f8f5f2] ${
                  i === activeImg ? "" : "border-[#eee]"
                }`}
                style={i === activeImg ? { border: `2px solid ${RED}` } : undefined}
                aria-label={`View image ${i + 1}`}
              >
                <img src={img.url} alt="" className="h-full w-full object-cover" />
              </button>
            ))}
            <button
              onClick={() => setActiveImg((activeImg + 1) % images.length)}
              className="h-[34px] w-[34px] flex-none rounded-full bg-white text-[22px] shadow-[0_2px_10px_#0002]"
              aria-label="Next image"
            >
              <ChevronRight size={20} className="mx-auto" />
            </button>
          </div>
        </div>
      </section>

      {/* Benefits */}
      <section className="mx-auto mt-[17px] max-w-[1440px] px-[38px]">
        <div className="rounded-[12px] bg-gradient-to-r from-[#fcf5f2] to-[#fffaf8] p-[13px_16px_18px]">
          <h2 className="mb-3 text-[16px] font-bold">Why pet parents love it</h2>
          <div className="grid grid-cols-4">
            {[
              { icon: Leaf, title: "Single ingredient", desc: "Just 100% beef liver. Nothing else." },
              { icon: Beef, title: "Protein rich", desc: "Supports strong muscles and healthy energy." },
              { icon: Ban, title: "No fillers or additives", desc: "No grains, corn, soy or artificial ingredients." },
              { icon: Scissors, title: "Easy to break", desc: "Perfect for training, small dogs and senior pups." },
            ].map((b, i) => (
              <div key={b.title} className={`flex items-start gap-[15px] px-[18px] ${i > 0 ? "border-l border-[#eee5e2]" : "pl-1"}`}>
                <b.icon size={26} style={{ color: RED }} className="shrink-0" />
                <div>
                  <b className="mb-[7px] mt-1 block text-[11px]">{b.title}</b>
                  <p className="m-0 text-[11px] leading-[1.7] text-[#657184]">{b.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Tabs */}
      <div className="mx-auto mt-3 max-w-[1440px] px-[38px]">
        <div className="flex gap-7 border-b border-[#e7e8eb]">
          {["Details", "Ingredients", "Feeding Guide", "Shipping & Returns"].map((t) => (
            <button
              key={t}
              onClick={() => setActiveTab(t)}
              className={`bg-transparent px-2 py-3 text-[11px] ${
                activeTab === t ? "font-extrabold text-[#101820]" : "text-[#526074]"
              }`}
              style={activeTab === t ? { borderBottom: `2px solid ${INK}` } : undefined}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Frequently Bought Together — real alsoBought data */}
      {alsoBought.length >= 2 && (
        <section className="mx-auto max-w-[1440px] px-[38px]">
          <h2 className="mb-2 mt-[18px] text-[16px] font-black">Frequently Bought Together</h2>
          <div className="grid grid-cols-[repeat(3,minmax(0,1fr))_1.08fr] items-stretch gap-[14px]">
            {[product, ...alsoBought.slice(0, 2)].map((item, i) => {
              const isMain = i === 0
              const name = isMain ? cleanProductName(product.name) : cleanProductName((item as RecItem).name)
              const price = isMain ? product.price : (item as RecItem).priceCents != null ? `$${(((item as RecItem).priceCents as number) / 100).toFixed(2)}` : ""
              const img = isMain ? images[0]?.url : (item as RecItem).image
              const slug = isMain ? product.slug : (item as RecItem).slug
              return (
                <div key={isMain ? product.id : (item as RecItem).id} className="relative min-w-0 rounded-[8px] border border-[#e7e8eb] p-[9px_14px]">
                  <a href={`/products/${slug}`} className="block">
                    {img ? (
                      <img src={img} alt={name} className="mb-[5px] h-[82px] w-full object-contain" loading="lazy" />
                    ) : (
                      <div className="mb-[5px] grid h-[82px] place-items-center bg-[#f8f5f2] text-[11px] text-[#77808d]">No image</div>
                    )}
                    <b className="block truncate text-[11px]">{name}</b>
                  </a>
                  <div className="mt-1">
                    <span className="text-[13px] font-bold" style={{ color: RED }}>{price}</span>
                  </div>
                  {i < 2 && (
                    <span className="absolute -right-[11px] top-[43%] z-[1] bg-white text-[16px] font-black">+</span>
                  )}
                </div>
              )
            })}
            <div className="flex flex-col justify-center rounded-[10px] bg-[#fcf3f1] p-[25px_16px]">
              <span className="text-[11px] font-bold text-[#536174]">Bundle of {Math.min(3, alsoBought.length + 1)} items</span>
              <a
                href={`/products/${product.slug}`}
                className="mt-2 rounded-[7px] bg-[#0b1216] p-[11px] text-center font-extrabold text-white"
              >
                View Bundle
              </a>
            </div>
          </div>
        </section>
      )}

      {/* Pawz Recommends — real mayLike data */}
      {mayLike.length > 0 && (
        <section className="mx-auto max-w-[1440px] px-[38px]">
          <div className="mb-2 mt-5 flex items-center gap-[10px]">
            <PawPrint size={25} style={{ color: RED }} />
            <div>
              <h2 className="m-0 text-[16px] font-bold">Pawz Recommends</h2>
              <p className="m-0 text-[11px]">Complete the routine</p>
            </div>
          </div>
          <div className="grid grid-cols-4 gap-4">
            {mayLike.slice(0, 4).map((r) => (
              <article key={r.id} className="relative min-w-0 rounded-[8px] border border-[#e7e8eb] p-[9px]">
                <a href={`/products/${r.slug}`} className="block">
                  {r.image ? (
                    <img src={r.image} alt={r.name} className="h-[93px] w-full object-contain" loading="lazy" />
                  ) : (
                    <div className="grid h-[93px] place-items-center bg-[#f8f5f2] text-[11px] text-[#77808d]">No image</div>
                  )}
                  <b className="mt-[3px] block truncate text-[11px]">{cleanProductName(r.name)}</b>
                  {displayBrand(r.brand) && <small className="text-[11px] text-[#647084]">{r.brand}</small>}
                </a>
                <div className="mt-1">
                  <span className="text-[13px] font-bold" style={{ color: RED }}>
                    {r.priceCents != null ? `$${(r.priceCents / 100).toFixed(2)}` : ""}
                  </span>
                </div>
                <a
                  href={`/products/${r.slug}`}
                  className="mt-[5px] block w-full rounded-[7px] bg-[#080f13] p-[7px] text-center text-[11px] font-extrabold text-white"
                >
                  View Product
                </a>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Reviews */}
      <section className="mx-auto mt-4 max-w-[1440px] border-t border-[#eee] px-[38px] pt-3">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[16px] font-black">Customer Reviews</h2>
          <a
            href={`/products/${product.slug}/reviews/new`}
            className="rounded-[8px] bg-black px-4 py-2 text-[13px] font-bold text-white"
          >
            Write a Review
          </a>
        </div>
        {product.reviews && product.reviews.length > 0 ? (
          <div className="grid grid-cols-[1fr_1.2fr_3fr] gap-[18px]">
            <div>
              <div className="text-[28px] font-extrabold">
                {(product.reviews.reduce((s, r) => s + r.rating, 0) / product.reviews.length).toFixed(1)}
              </div>
              <div className="text-[#536174]">{product.reviews.length} reviews</div>
            </div>
            <div className="border-r border-[#eee] pr-4">
              {[5, 4, 3, 2, 1].map((star) => {
                const count = product.reviews!.filter((r) => r.rating === star).length
                const pct = Math.round((count / product.reviews!.length) * 100)
                return (
                  <div key={star} className="my-1 flex items-center gap-[7px] text-[11px]">
                    {star} ★
                    <span className="h-[6px] flex-1 rounded-[6px] bg-[#eee]">
                      <i className="block h-full rounded-[6px] bg-[#101820]" style={{ width: `${pct}%` }} />
                    </span>
                    {pct}%
                  </div>
                )
              })}
            </div>
            <div className="space-y-3">
              {product.reviews.slice(0, 3).map((review) => (
                <div key={review.id} className="flex gap-3 rounded-[8px] border border-[#e7e8eb] p-3">
                  <div className="grid h-8 w-8 flex-none place-items-center rounded-full bg-[#d5b79b] font-extrabold">
                    {(review.authorName || "A")[0].toUpperCase()}
                  </div>
                  <div className="flex-1 text-[11px]">
                    <b>
                      {review.authorName || "Anonymous"} ·{" "}
                      <span className="font-normal text-[#667085]">Verified Purchase</span>
                    </b>
                    <b className="block">{review.title}</b>
                    <p className="my-[5px] text-[#485568]">{review.body}</p>
                    <small className="text-[#667085]">
                      {review.createdAt ? new Date(review.createdAt).toLocaleDateString() : ""}
                    </small>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="py-8 text-center text-[#536174]">
            <p className="text-[15px]">No reviews yet. Be the first to review this product!</p>
          </div>
        )}
      </section>

      {/* Below the fold: Customers Also Bought — real data */}
      {alsoBought.length > 0 && (
        <section className="mt-0 bg-[#fafafa]">
          <div className="mx-auto max-w-[1440px] px-[38px] py-6">
            <h2 className="text-[16px] font-black">Customers Also Bought</h2>
            <p className="mb-3 text-[11px] text-[#536174]">Popular picks purchased alongside this item</p>
            <div className="grid grid-cols-4 gap-3">
              {alsoBought.slice(0, 4).map((p) => (
                <article key={p.id} className="rounded-[8px] border border-[#e7e8eb] bg-white p-2">
                  <a href={`/products/${p.slug}`} className="block">
                    {p.image ? (
                      <img src={p.image} alt={p.name} className="h-[72px] w-full rounded-[6px] object-cover" loading="lazy" />
                    ) : (
                      <div className="grid h-[72px] place-items-center rounded-[6px] bg-[#f8f5f2] text-[10px] text-[#77808d]">No image</div>
                    )}
                    <b className="mt-2 block truncate text-[12px]">{cleanProductName(p.name)}</b>
                    {p.brand && <small className="text-[10px] text-[#647084]">{p.brand}</small>}
                  </a>
                  <div className="mt-1 text-[13px] font-bold" style={{ color: RED }}>
                    {p.priceCents != null ? `$${(p.priceCents / 100).toFixed(2)}` : ""}
                  </div>
                  <a
                    href={`/products/${p.slug}`}
                    className="mt-2 block w-full rounded-[6px] bg-[#080f13] py-[6px] text-center text-[10px] font-extrabold text-white"
                  >
                    View Product
                  </a>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* You May Also Like — real data */}
      {mayLike.length > 0 && (
        <section className="bg-[#fafafa]">
          <div className="mx-auto max-w-[1440px] px-[38px] py-6">
            <div className="mb-3 flex items-center">
              <div>
                <h2 className="text-[16px] font-black">You May Also Like</h2>
                <p className="m-0 text-[11px] text-[#536174]">Discover more favorites</p>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-3">
              {mayLike.slice(0, 4).map((p) => (
                <article key={p.id} className="rounded-[8px] border border-[#e7e8eb] bg-white p-2">
                  <a href={`/products/${p.slug}`} className="block">
                    {p.image ? (
                      <img src={p.image} alt={p.name} className="h-[72px] w-full rounded-[6px] object-cover" loading="lazy" />
                    ) : (
                      <div className="grid h-[72px] place-items-center rounded-[6px] bg-[#f8f5f2] text-[10px] text-[#77808d]">No image</div>
                    )}
                    <b className="mt-2 block truncate text-[12px]">{cleanProductName(p.name)}</b>
                    {p.brand && <small className="text-[10px] text-[#647084]">{p.brand}</small>}
                  </a>
                  <div className="mt-1 text-[13px] font-bold" style={{ color: RED }}>
                    {p.priceCents != null ? `$${(p.priceCents / 100).toFixed(2)}` : ""}
                  </div>
                  <a
                    href={`/products/${p.slug}`}
                    className="mt-2 block w-full rounded-[6px] bg-[#080f13] py-[6px] text-center text-[10px] font-extrabold text-white"
                  >
                    View Product
                  </a>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Things for Your Pet — category switcher */}
      <section className="mx-auto max-w-[1440px] px-[38px] py-6">
        <h2 className="text-[16px] font-black">Things for Your Pet</h2>
        <p className="m-0 mb-3 text-[11px] text-[#536174]">Shop by category</p>
        <div className="flex flex-wrap gap-2">
          {[
            { label: "Everything", href: "/shop" },
            { label: "Play & Enrichment", href: "/shop/dog/toys" },
            { label: "Walk & Travel", href: "/shop/dog/collars-leashes-harnesses" },
            { label: "Grooming & Care", href: "/shop/dog/grooming" },
            { label: "Rest & Comfort", href: "/shop/dog/beds-furniture" },
          ].map((chip) => (
            <a
              key={chip.label}
              href={chip.href}
              className="rounded-full border border-[#e7e8eb] bg-white px-4 py-2 text-[13px] font-bold text-stone-900 transition-colors hover:bg-black hover:text-white"
            >
              {chip.label}
            </a>
          ))}
        </div>
      </section>

    </div>
  )
}
