"use client"

import { useState } from "react"
import Link from "next/link"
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
import type { ProductSeller } from "@/lib/sellers/storefront"
import { ExpressCheckoutButtons, ReviewForm } from "./product-detail"
import { useCart } from "@/lib/wizard/cart-store"
import type { PdpOption } from "@/lib/shop/taxonomy-db"
import { cleanText } from "@/lib/shop/clean-text"
import { isSupplierName, displayBrand } from "@/lib/shop/supplier-blocklist"
import { HOUSE_SHOP_NAME, type SoldByAttribution } from "@/lib/shop/types"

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

// SUPPLIER NAMES ARE NEVER PUBLIC. isSupplierName()/displayBrand() (shared
// helper in lib/shop/supplier-blocklist.ts) suppress any brand value that
// matches a known supplier/fulfillment source.

function cleanProductName(name: string): string {
  return name
    .replace(/\s*\(CJ[^)]*\)/gi, "")
    .replace(/\s*-\s*Default$/i, "")
    .replace(/\s+/g, " ")
    .trim()
}

/** Size-like variant labels (oz/lb/count/pack/S/M/L…) → heading "Size", else "Options". */
const SIZE_HINT_RE =
  /\b\d+(\.\d+)?\s?(oz|ounce|lb|lbs|pound|pounds|kg|g|ml|l|ct|count|pack|packs)\b|\b(small|medium|large|x-small|xs|sm|md|lg|xl|xxl|2xl|3xl|mini|jumbo|petite)\b/i

/** Tab panel: real copy when it exists, clean empty state when it does not (item 63). */
function TabBody({ text }: { text: string | null | undefined }) {
  if (text && text.trim().length > 0) {
    return <p className="whitespace-pre-wrap">{cleanText(text)}</p>
  }
  return <p className="text-[#77808d]">No information available for this product yet.</p>
}

type RecItem = {
  id: string
  name: string
  slug: string
  priceCents: number | null
  image?: string | null
  brand?: string | null
  /** Who sells this item (stamped by the PDP loader for enterprise
   *  products); rails render "Sold by …" when present. */
  soldBy?: SoldByAttribution
}

export function PdpOwnerDesign({
  product,
  images,
  alsoBought = [],
  mayLike = [],
  petCategories = [],
  sellers = [],
}: {
  product: BuyBoxProduct
  images: { url: string; alt: string | null }[]
  alsoBought?: RecItem[]
  mayLike?: RecItem[]
  petCategories?: { name: string; path: string }[]
  /** Approved sellers this product is attributable to (PDP door).
   * Empty → the house sells it: "Sold by Pawz Shop". Null → the
   * attribution read failed: no line renders rather than a wrong one. */
  sellers?: ProductSeller[] | null
}) {
  const [qty, setQty] = useState(1)
  /** Selected variant from the product's own variant rows. Opens on the
   *  record this PDP resolved to (isCurrent) so price, stock, image and
   *  the bag target all describe the listing the customer landed on;
   *  null only when the family has no current option to preselect. */
  const [selectedVariant, setSelectedVariant] = useState<PdpOption | null>(
    () => product.ownVariants?.find((v) => v.isCurrent) ?? null,
  )
  const [plan, setPlan] = useState<"once" | "reship">("once")
  const [activeImg, setActiveImg] = useState(0)
  const [activeTab, setActiveTab] = useState("Details")
  const [added, setAdded] = useState(false)
  /** "Write a Review" reveals the real review form (POST /api/shop/reviews,
   *  pending moderation) inline — there is no /reviews/new route. */
  const [showReviewForm, setShowReviewForm] = useState(false)
  const cart = useCart()

  // Active price follows the selected variant (item 3b).
  const baseCents = product.priceCents ?? null
  const unitCents = selectedVariant?.priceCents ?? baseCents
  const priceStr =
    unitCents != null && unitCents > 0 ? `$${(unitCents / 100).toFixed(2)}` : product.price
  /** Review count for the star row: an absent count is zero reviews —
   *  the same verdict the comparisons below already reach. */
  const ratingCount = product.ratingCount ?? 0

  // Stock truth follows the EFFECTIVE selection: a selected variant is
  // governed by its OWN record (explicit inStock=false gates; an explicit
  // stockQuantity of 0 gates; null quantity = unknown = purchasable —
  // unknown availability is never zero stock). The base record's quantity
  // governs only the un-selected state; it must not disable buying a
  // stocked variant, nor bless an out-of-stock one. 0 or fewer = out of
  // stock, never "Almost Out — Only 0 left" (item 3c).
  const variantInStock = selectedVariant ? selectedVariant.inStock : true
  const stockQty = selectedVariant ? selectedVariant.stockQuantity ?? null : product.stockQuantity
  const outOfStock = !product.inStock || !variantInStock || (stockQty != null && stockQty <= 0)
  const lowStock = !outOfStock && stockQty != null && stockQty <= 5
  // A selected variant must carry its OWN price to be purchasable: the
  // bag charges the variant record's price server-side, so falling back
  // to the base price here would promise a price checkout cannot honor.
  const variantPriced = !selectedVariant || selectedVariant.priceCents != null
  const canBuy = !outOfStock && variantPriced && unitCents != null && unitCents > 0

  // Variant group heading from the data itself: size-like labels → "Size",
  // otherwise a neutral "Options" (no hardcoded treat sizes — item 3a/27a).
  const variants = product.ownVariants ?? []
  const variantHeading = variants.some((v) => SIZE_HINT_RE.test(v.label)) ? "Size" : "Options"

  const addToBag = () => {
    if (!canBuy) return
    const cartId = selectedVariant ? selectedVariant.productId : product.id
    cart.add({
      productId: cartId,
      name: selectedVariant
        ? `${cleanProductName(product.name)} — ${selectedVariant.label}`
        : cleanProductName(product.name),
      price: priceStr,
      image: selectedVariant?.image ?? product.image,
      alt: product.alt,
      category: product.brand,
    })
    if (qty > 1) {
      const existing = cart.items.find((i) => i.productId === cartId)
      cart.setQty(cartId, Math.min(10, (existing?.quantity ?? 0) + qty))
    }
    setAdded(true)
  }

  return (
    <div className="bg-white text-[#101820]">
      {/* Breadcrumb — full category path from product data, every level
          clickable (spec items 9/9a/79). Client-side Links, no truncation,
          invalid paths filtered out. */}
      <nav aria-label="Breadcrumb" className="mx-auto max-w-[1600px] px-[24px] py-3 text-[11px] text-[#506071]">
        <Link href="/" className="hover:underline">Home</Link>
        {product.breadcrumb
          .filter((b) => b && b.name && typeof b.path === "string" && b.path.startsWith("/"))
          .map((b) => (
            <span key={b.path}>
              {" › "}
              <Link href={b.path} className="hover:underline">{b.name}</Link>
            </span>
          ))}
      </nav>

      {/* Product: buy box + gallery */}
      <section className="mx-auto grid max-w-[1600px] grid-cols-[minmax(400px,1.08fr)_minmax(400px,0.92fr)] gap-[26px] px-[24px]">
        {/* Buy box */}
        <div className="rounded-[12px] border border-[#eee] p-[17px_15px_12px] shadow-[0_3px_18px_#15202b0b]">
          <div className="flex items-center gap-2 text-[12px] font-bold">
            <PawPrint size={20} style={{ color: RED }} />
            All About Pawz
            <span className="ml-auto rounded-[20px] px-[10px] py-[3px] text-[10px] text-white" style={{ background: RED }}>
              Bestseller
            </span>
          </div>

          {/* Sold by — every product names its seller: an attributable
              approved seller links to their storefront; the house
              catalog is sold by Pawz Shop (the platform dropships it).
              Null (the attribution read failed) renders nothing rather
              than a claim the page could not verify. */}
          {sellers !== null && (
            <p className="mt-2 text-[12px] text-[#455367]">
              Sold by{" "}
              {sellers.length > 0 ? (
                sellers.map((s, i) => (
                  <span key={s.id}>
                    {i > 0 && ", "}
                    <Link href={`/seller/${s.slug}`} className="font-semibold text-[#101820] hover:underline">
                      {s.displayName}
                    </Link>
                  </span>
                ))
              ) : (
                <span className="font-semibold text-[#101820]">{HOUSE_SHOP_NAME}</span>
              )}
            </p>
          )}

          <h1 className="mb-[7px] mt-3 text-[26px] leading-[1.12] tracking-[-0.8px]" style={{ fontWeight: 850 }}>
            {cleanProductName(product.name)}
          </h1>

          {/* Stars ALWAYS render (owner directive 2026-10-20): rated rows
              carry the score; unrated rows show five empty stars with the
              honest "No reviews yet" — never blank space. */}
          <div className="flex items-center gap-2 text-[12px] text-[#344256]">
            <span aria-hidden="true" className="tracking-[0.08em] text-[#c2410c]">
              {product.ratingAvg != null && ratingCount > 0
                ? "★".repeat(Math.max(0, Math.min(5, Math.round(product.ratingAvg)))) +
                  "☆".repeat(5 - Math.max(0, Math.min(5, Math.round(product.ratingAvg))))
                : "☆☆☆☆☆"}
            </span>
            {product.ratingAvg != null && ratingCount > 0 ? (
              <span className="font-semibold">{product.ratingAvg.toFixed(1)}</span>
            ) : null}
            <span className="text-[#77808d]">
              {ratingCount > 0
                ? `(${ratingCount.toLocaleString()} reviews)`
                : "No reviews yet"}
            </span>
          </div>

          <div className="mb-[2px] mt-[9px] flex items-center gap-3">
            <span className="text-[25px] font-extrabold tracking-[-0.8px]" style={{ color: RED }}>
              {priceStr}
            </span>
            {product.compareAtPriceCents && unitCents != null && product.compareAtPriceCents > unitCents && (
              <>
                <span className="text-[11px] text-[#77808d] line-through">
                  ${(product.compareAtPriceCents / 100).toFixed(2)}
                </span>
                <span className="font-bold" style={{ color: RED }}>
                  Save {Math.round((1 - unitCents / product.compareAtPriceCents) * 100)}%
                </span>
              </>
            )}
          </div>

          {/* Stock indicator: green = in stock, red = low/out (item 58).
              stockQuantity <= 0 is always Out of Stock — never "Only 0 left" (item 3c). */}
          {outOfStock ? (
            <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-red-700">
              <span className="h-2 w-2 rounded-full bg-red-600" /> Out of Stock
            </p>
          ) : lowStock ? (
            <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-red-700">
              <span className="h-2 w-2 rounded-full bg-red-600" /> Almost Out — Only {stockQty} left
            </p>
          ) : (
            <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-green-700">
              <span className="h-2 w-2 rounded-full bg-green-600" /> In Stock
            </p>
          )}

          <p className="mb-[17px] text-[#455367]">{product.shortDescription || "Quality pet product from All About Pawz."}</p>

          {/* Variant selector — real ownVariants from the product's variant rows
              (items 3a/3b/3c, 27a). Never hardcoded: no product shows another
              product's sizes. Selecting a variant updates the buy-box price. */}
          {variants.length > 0 && (
            <>
              <p className="mb-[7px] mt-[13px] text-[11px] font-extrabold">
                {variantHeading}
                {selectedVariant && (
                  <span className="font-medium text-[#4b5869]">: {selectedVariant.label}</span>
                )}
              </p>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={variantHeading}>
                {variants.map((v) => {
                  const isActive =
                    selectedVariant?.productId === v.productId && selectedVariant?.label === v.label
                  // Gated = explicitly unavailable: inStock=false, or an
                  // explicit stockQuantity of 0. Unknown quantity (null)
                  // never gates — unknown availability is not zero stock.
                  const gated = !v.inStock || v.stockQuantity === 0
                  return (
                    <button
                      key={`${v.productId}-${v.label}`}
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      onClick={() => setSelectedVariant(isActive ? null : v)}
                      disabled={gated}
                      className={`min-h-[60px] rounded-[9px] border p-[11px_13px] text-left ${
                        isActive ? "bg-[#fffafa]" : "border-[#e7e8eb]"
                      } ${gated ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
                      style={isActive ? { border: `1.5px solid ${RED}` } : undefined}
                    >
                      <b className="block text-[13px]">{v.label}</b>
                      <span className="mt-[2px] block text-[13px] text-[#4b5869]">
                        {v.priceCents != null && v.priceCents > 0
                          ? `$${(v.priceCents / 100).toFixed(2)}`
                          : ""}
                      </span>
                    </button>
                  )
                })}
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
            onClick={addToBag}
            disabled={!canBuy}
            className={`mt-[11px] flex w-full items-center justify-center gap-2 rounded-[13px] py-[13px] text-[14px] font-extrabold ${
              canBuy ? "cursor-pointer border border-brand-teal/50 bg-white text-brand-teal hover:bg-brand-teal/5" : "cursor-not-allowed border border-transparent bg-neutral-300 text-neutral-500"
            }`}
          >
            {outOfStock ? (
              "Out of Stock"
            ) : (
              <>
                {added ? <Check size={18} /> : <ShoppingBag size={18} />}
                {added ? "Added to Bag" : "Add to Bag"}
              </>
            )}
          </button>

          {/* Express checkout: Apple Pay, Google Pay, Klarna, etc. */}
          <div className="mt-3">
            <ExpressCheckoutButtons
              productId={selectedVariant ? selectedVariant.productId : product.id}
              productSlug={product.slug}
              quantity={qty}
              plan={plan}
              canBuy={canBuy}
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
              className="ml-auto whitespace-nowrap rounded-[20px] border border-brand-teal/50 bg-white px-[12px] py-[7px] font-extrabold text-brand-teal hover:bg-brand-teal/5"
            >
              Join Pawz Club
            </button>
          </div>
        </div>

        {/* Gallery — a selected variant with its own image takes the hero
            slot; deselecting returns to the gallery's active image. */}
        <div className="min-w-0">
          <div className="overflow-hidden rounded-[12px] bg-white">
            {selectedVariant?.image ? (
              <img
                src={selectedVariant.image}
                alt={cleanProductName(product.name)}
                className="block max-h-[520px] w-full object-contain"
              />
            ) : images[activeImg] ? (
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
      <section className="mx-auto mt-3 max-w-[1600px] px-[24px]">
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

      {/* Tabs — wired to real product copy; honest empty state when missing (item 63) */}
      <div className="mx-auto mt-3 max-w-[1600px] px-[24px]">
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
        <div className="border-b border-[#e7e8eb] py-5 text-[13.5px] leading-relaxed text-[#344256]">
          {activeTab === "Details" && <TabBody text={product.description ?? product.specifications} />}
          {activeTab === "Ingredients" && <TabBody text={product.ingredients} />}
          {activeTab === "Feeding Guide" && <TabBody text={product.directions} />}
          {activeTab === "Shipping & Returns" && <TabBody text={product.warranty} />}
        </div>
      </div>

      {/* Frequently Bought Together — real alsoBought data */}
      {alsoBought.length >= 2 && (
        <section className="mx-auto max-w-[1600px] px-[24px]">
          <h2 className="mb-2 mt-3 text-[16px] font-black">Frequently Bought Together</h2>
          <div className="grid grid-cols-[repeat(3,minmax(0,1fr))_1.08fr] items-stretch gap-[14px]">
            {[product, ...alsoBought.slice(0, 2)].map((item, i) => {
              const isMain = i === 0
              const name = isMain ? cleanProductName(product.name) : cleanProductName((item as RecItem).name)
              const price = isMain ? product.price : (item as RecItem).priceCents != null ? `$${(((item as RecItem).priceCents as number) / 100).toFixed(2)}` : ""
              const img = isMain ? images[0]?.url : (item as RecItem).image
              const slug = isMain ? product.slug : (item as RecItem).slug
              return (
                <div key={isMain ? product.id : (item as RecItem).id} className="relative min-w-0 rounded-[12px] border border-[#e7e8eb] p-[9px_14px]">
                  <a href={`/products/${slug}`} className="block">
                    {img ? (
                      <img src={img} alt={name} className="mb-[5px] h-[110px] w-full object-contain" loading="lazy" />
                    ) : (
                      <div className="mb-[5px] grid h-[110px] place-items-center bg-[#f8f5f2] text-[11px] text-[#77808d]">No image</div>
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
        <section className="mx-auto max-w-[1600px] px-[24px]">
          <div className="mb-2 mt-4 flex items-center gap-[10px]">
            <PawPrint size={25} style={{ color: RED }} />
            <div>
              <h2 className="m-0 text-[16px] font-bold">Pawz Recommends</h2>
              <p className="m-0 text-[11px]">Complete the routine</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {mayLike.slice(0, 4).map((r) => (
              <article key={r.id} className="group relative flex min-w-0 flex-col rounded-2xl border border-[#e7e8eb] bg-white p-3 transition-shadow hover:shadow-lg">
                <a href={`/products/${r.slug}`} className="block" aria-label={r.name}>
                  {r.image ? (
                    <div className="flex h-40 items-center justify-center sm:h-44">
                      <img src={r.image} alt={r.name} className="max-h-full max-w-full object-contain transition-transform duration-200 group-hover:scale-[1.04]" loading="lazy" />
                    </div>
                  ) : (
                    <div className="flex h-40 items-center justify-center rounded-xl bg-[#f8f5f2] text-[11px] text-[#77808d] sm:h-44">No image</div>
                  )}
                  <b className="mt-2 line-clamp-2 min-h-[2.5em] text-[13.5px] font-semibold leading-snug">{cleanProductName(r.name)}</b>
                  {displayBrand(r.brand) && <small className="mt-0.5 block text-[11px] text-[#647084]">{r.brand}</small>}
                  {r.soldBy && <small className="mt-0.5 block text-[11px] text-[#647084]">Sold by {r.soldBy.name}</small>}
                </a>
                <div className="mt-1.5 flex flex-1 items-end">
                  <span className="text-[15px] font-bold" style={{ color: RED }}>
                    {r.priceCents != null ? `$${(r.priceCents / 100).toFixed(2)}` : ""}
                  </span>
                </div>
                <a
                  href={`/products/${r.slug}`}
                  className="mt-2 block w-full rounded-full border border-brand-teal/50 bg-white py-2.5 text-center text-[11px] font-extrabold text-brand-teal transition-colors hover:bg-brand-teal/5"
                >
                  View Product
                </a>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Reviews */}
      <section className="mx-auto mt-4 max-w-[1600px] border-t border-[#eee] px-[24px] pt-3">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[16px] font-black">Customer Reviews</h2>
          <button
            type="button"
            onClick={() => setShowReviewForm((v) => !v)}
            aria-expanded={showReviewForm}
            className="rounded-[8px] border border-brand-teal/50 bg-white px-4 py-2 text-[13px] font-bold text-brand-teal hover:bg-brand-teal/5"
          >
            Write a Review
          </button>
        </div>
        {showReviewForm && (
          <div className="mb-4">
            <ReviewForm productId={product.id} />
          </div>
        )}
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
                  <div className="grid h-8 w-8 flex-none place-items-center rounded-full bg-[#a3ad97] font-extrabold">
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
          <div className="mx-auto max-w-[1600px] px-[24px] py-4">
            <h2 className="text-[16px] font-black">Customers Also Bought</h2>
            <p className="mb-3 text-[11px] text-[#536174]">Popular picks purchased alongside this item</p>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              {alsoBought.slice(0, 4).map((p) => (
                <article key={p.id} className="group flex flex-col rounded-2xl border border-[#e7e8eb] bg-white p-3 transition-shadow hover:shadow-lg">
                  <a href={`/products/${p.slug}`} className="block" aria-label={p.name}>
                    {p.image ? (
                      <div className="flex h-40 items-center justify-center sm:h-48">
                        <img src={p.image} alt={p.name} className="max-h-full max-w-full object-contain transition-transform duration-200 group-hover:scale-[1.04]" loading="lazy" />
                      </div>
                    ) : (
                      <div className="flex h-40 items-center justify-center rounded-xl bg-[#f8f5f2] text-[11px] text-[#77808d] sm:h-48">No image</div>
                    )}
                    <b className="mt-2 line-clamp-2 min-h-[2.5em] text-[13.5px] font-semibold leading-snug">{cleanProductName(p.name)}</b>
                    {displayBrand(p.brand) && <small className="mt-0.5 block text-[11px] text-[#647084]">{displayBrand(p.brand)}</small>}
                    {p.soldBy && <small className="mt-0.5 block text-[11px] text-[#647084]">Sold by {p.soldBy.name}</small>}
                  </a>
                  <div className="mt-1.5 flex flex-1 items-end">
                    <span className="text-[15px] font-bold" style={{ color: RED }}>
                      {p.priceCents != null ? `$${(p.priceCents / 100).toFixed(2)}` : ""}
                    </span>
                  </div>
                  <a
                    href={`/products/${p.slug}`}
                    className="mt-2 block w-full rounded-full border border-brand-teal/50 bg-white py-2.5 text-center text-[11px] font-extrabold text-brand-teal transition-colors hover:bg-brand-teal/5"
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
          <div className="mx-auto max-w-[1600px] px-[24px] py-4">
            <div className="mb-3 flex items-center">
              <div>
                <h2 className="text-[16px] font-black">You May Also Like</h2>
                <p className="m-0 text-[11px] text-[#536174]">Discover more favorites</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              {mayLike.slice(0, 4).map((p) => (
                <article key={p.id} className="group flex flex-col rounded-2xl border border-[#e7e8eb] bg-white p-3 transition-shadow hover:shadow-lg">
                  <a href={`/products/${p.slug}`} className="block" aria-label={p.name}>
                    {p.image ? (
                      <div className="flex h-40 items-center justify-center sm:h-48">
                        <img src={p.image} alt={p.name} className="max-h-full max-w-full object-contain transition-transform duration-200 group-hover:scale-[1.04]" loading="lazy" />
                      </div>
                    ) : (
                      <div className="flex h-40 items-center justify-center rounded-xl bg-[#f8f5f2] text-[11px] text-[#77808d] sm:h-48">No image</div>
                    )}
                    <b className="mt-2 line-clamp-2 min-h-[2.5em] text-[13.5px] font-semibold leading-snug">{cleanProductName(p.name)}</b>
                    {displayBrand(p.brand) && <small className="mt-0.5 block text-[11px] text-[#647084]">{displayBrand(p.brand)}</small>}
                    {p.soldBy && <small className="mt-0.5 block text-[11px] text-[#647084]">Sold by {p.soldBy.name}</small>}
                  </a>
                  <div className="mt-1.5 flex flex-1 items-end">
                    <span className="text-[15px] font-bold" style={{ color: RED }}>
                      {p.priceCents != null ? `$${(p.priceCents / 100).toFixed(2)}` : ""}
                    </span>
                  </div>
                  <a
                    href={`/products/${p.slug}`}
                    className="mt-2 block w-full rounded-full border border-brand-teal/50 bg-white py-2.5 text-center text-[11px] font-extrabold text-brand-teal transition-colors hover:bg-brand-teal/5"
                  >
                    View Product
                  </a>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Things for Your Pet — real category chips from the taxonomy */}
      <section className="mx-auto max-w-[1600px] px-[24px] py-4 pb-10">
        <h2 className="text-[16px] font-black">Things for Your Pet</h2>
        <p className="m-0 mb-3 text-[11px] text-[#536174]">Shop by category</p>
        <div className="flex flex-wrap gap-2">
          {petCategories.length > 0 ? (
            petCategories.map((chip) => (
              <a
                key={chip.path}
                href={chip.path}
                className="rounded-full border border-[#e7e8eb] bg-white px-4 py-2 text-[13px] font-bold text-stone-900 transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5 hover:text-brand-teal"
              >
                {chip.name}
              </a>
            ))
          ) : (
            <a
              href="/shop"
              className="rounded-full border border-[#e7e8eb] bg-white px-4 py-2 text-[13px] font-bold text-stone-900 transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5 hover:text-brand-teal"
            >
              Shop All
            </a>
          )}
        </div>
      </section>

    </div>
  )
}
