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

function cleanProductName(name: string): string {
  return name
    .replace(/\s*\(CJ[^)]*\)/gi, "")
    .replace(/\s*-\s*Default$/i, "")
    .replace(/\s+/g, " ")
    .trim()
}

export function PdpOwnerDesign({
  product,
  images,
}: {
  product: BuyBoxProduct
  images: { url: string; alt: string | null }[]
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

          <h1 className="mb-[7px] mt-3 text-[26px] font-extrabold leading-[1.12] tracking-[-0.8px]">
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
            <span className="text-[11px] text-[#77808d] line-through">$22.99</span>
            <span className="font-bold" style={{ color: RED }}>Save 22%</span>
          </div>

          {/* Stock indicator: green = in stock, red = low/out */}
          {(() => {
            const qty = product.stockQuantity
            const low = product.inStock && qty != null && qty <= 5
            const out = !product.inStock
            if (!low && !out) {
              return (
                <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-green-700">
                  <span className="h-2 w-2 rounded-full bg-green-600" /> In Stock
                </p>
              )
            }
            return (
              <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-red-700">
                <span className="h-2 w-2 rounded-full bg-red-600" />
                {out ? "Out of Stock" : `Almost Out — Only ${qty} left`}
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
            className="mt-[11px] flex w-full items-center justify-center gap-2 rounded-[13px] py-[13px] text-[14px] font-extrabold text-white"
            style={{ background: RED }}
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
            <button className="ml-auto whitespace-nowrap rounded-[20px] px-[12px] py-[7px] font-extrabold text-white" style={{ background: RED }}>
              Join Pawz Club
            </button>
          </div>
        </div>

        {/* Gallery */}
        <div className="min-w-0">
          <div className="overflow-hidden rounded-[12px] bg-[#f5eee8]">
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

      {/* Frequently Bought Together */}
      <section className="mx-auto max-w-[1440px] px-[38px]">
        <h2 className="mb-2 mt-[18px] text-[16px] font-extrabold">Frequently Bought Together</h2>
        <div className="grid grid-cols-[repeat(3,minmax(0,1fr))_1.08fr] items-stretch gap-[14px]">
          {[
            { name: "Freeze-Dried Beef Liver Bites", size: "3 oz.", price: "$17.99", old: "$22.99" },
            { name: "Pawzly Chicken Jerky Treats", size: "4 oz.", price: "$14.99", old: "$18.99" },
            { name: "All About Pawz Calming Chews", size: "60 ct.", price: "$19.99", old: "$24.99" },
          ].map((item, i) => (
            <div key={item.name} className="relative min-w-0 rounded-[8px] border border-[#e7e8eb] p-[9px_14px]">
              <div className="mb-[5px] grid h-[82px] place-items-center bg-[#f8f5f2] text-[11px] text-[#77808d]">
                Product image
              </div>
              <b className="block text-[11px]">{item.name}</b>
              <small className="text-[11px] text-[#697589]">{item.size}</small>
              <div className="mt-1">
                <span className="text-[13px] font-bold" style={{ color: RED }}>{item.price}</span>{" "}
                <span className="text-[11px] text-[#77808d] line-through">{item.old}</span>
              </div>
              {i < 2 && (
                <span className="absolute -right-[11px] top-[43%] z-[1] bg-white text-[16px] font-extrabold">+</span>
              )}
            </div>
          ))}
          <div className="flex flex-col justify-center rounded-[10px] bg-[#fcf3f1] p-[25px_16px]">
            <button className="rounded-[7px] bg-[#0b1216] p-[11px] font-extrabold text-white">Add all to Bag</button>
            <p className="mt-2 text-[11px] font-bold">
              Total: $52.97 <span className="ml-[6px] text-[#77808d] line-through">$66.97</span>{" "}
              <span style={{ color: RED }}>Save 21%</span>
            </p>
          </div>
        </div>
      </section>

      {/* Pawz Recommends */}
      <section className="mx-auto max-w-[1440px] px-[38px]">
        <div className="mb-2 mt-5 flex items-center gap-[10px]">
          <PawPrint size={25} style={{ color: RED }} />
          <div>
            <h2 className="m-0 text-[16px] font-bold">Pawz Recommends</h2>
            <p className="m-0 text-[11px]">Complete the routine</p>
          </div>
          <a href="#" className="ml-auto text-[11px] text-[#344256] no-underline">
            See all recommendations →
          </a>
        </div>
        <div className="grid grid-cols-4 gap-4">
          {[
            { name: "Dental Chews", size: "Medium (30 ct.)", price: "$16.99", old: "$21.99", rating: "1,482", badge: "Bestseller", badgeDark: true },
            { name: "Salmon Oil", size: "16 oz.", price: "$14.99", old: "$19.99", rating: "987", badge: "AI Pick", badgeDark: false },
            { name: "Plush Dog Toy", size: "Medium", price: "$11.99", old: "$16.99", rating: "642", badge: "Low Stock", badgeDark: false },
            { name: "Travel Treat Pouch", size: "Black", price: "$19.99", old: "$24.99", rating: "1,204", badge: null, badgeDark: false },
          ].map((r) => (
            <article key={r.name} className="relative min-w-0 rounded-[8px] border border-[#e7e8eb] p-[9px]">
              {r.badge && (
                <span
                  className="absolute left-2 top-[7px] rounded-[15px] px-2 py-1 text-[9px] font-extrabold text-white"
                  style={{ background: r.badgeDark ? "#101820" : RED }}
                >
                  {r.badge === "AI Pick" ? <Sparkles size={10} className="mr-1 inline" /> : null}
                  {r.badge}
                </span>
              )}
              <div className="grid h-[93px] place-items-center bg-[#f8f5f2] text-[11px] text-[#77808d]">Image</div>
              <b className="mt-[3px] block text-[11px]">{r.name}</b>
              <small className="text-[11px] text-[#647084]">{r.size}</small>
              <div className="mt-1 flex items-center gap-1 text-[11px]">
                <small className="text-[#647084]">({r.rating})</small>
              </div>
              <div className="mt-1">
                <span className="text-[13px] font-bold" style={{ color: RED }}>{r.price}</span>{" "}
                <span className="text-[11px] text-[#77808d] line-through">{r.old}</span>
              </div>
              <button className="mt-[5px] w-full rounded-[7px] bg-[#080f13] p-[7px] text-[11px] font-extrabold text-white">
                Add to Bag
              </button>
            </article>
          ))}
        </div>
      </section>

      {/* Reviews */}
      <section className="mx-auto mt-4 grid max-w-[1440px] grid-cols-[1fr_1.2fr_3fr] gap-[18px] border-t border-[#eee] px-[38px] pt-3">
        <div>
          <h2 className="mb-[6px] text-[16px] font-bold">Customer Reviews</h2>
          <div className="text-[28px] font-extrabold">
            4.8
          </div>
          <div className="text-[#536174]">2,347 reviews</div>
        </div>
        <div className="border-r border-[#eee] pr-4">
          {[
            { star: 5, pct: 88 },
            { star: 4, pct: 8 },
            { star: 3, pct: 2 },
            { star: 2, pct: 1 },
            { star: 1, pct: 1 },
          ].map((b) => (
            <div key={b.star} className="my-1 flex items-center gap-[7px] text-[11px]">
              {b.star} ★
              <span className="h-[6px] flex-1 rounded-[6px] bg-[#eee]">
                <i className="block h-full rounded-[6px] bg-[#101820]" style={{ width: `${b.pct}%` }} />
              </span>
              {b.pct}%
            </div>
          ))}
        </div>
        <div className="flex gap-3 rounded-[8px] border border-[#e7e8eb] p-3">
          <div className="grid h-8 w-8 flex-none place-items-center rounded-full bg-[#d5b79b] font-extrabold">S</div>
          <div className="flex-1 text-[11px]">
            <b>
              Sarah M. · <span className="font-normal text-[#667085]">Verified Purchase</span>
            </b>
            <b className="block">My dog goes crazy for these!</b>
            <p className="my-[5px] text-[#485568]">
              My golden retriever absolutely loves these beef liver bites. They're the perfect size for
              training, and I love that they're just one ingredient. Will definitely buy again!
            </p>
            <small className="text-[#667085]">Apr 18, 2025</small>
          </div>
          <div className="grid h-[80px] w-[118px] flex-none place-items-center rounded-[7px] bg-[#f8f5f2] text-[11px] text-[#77808d]">
            Photo
          </div>
        </div>
      </section>

      {/* Below the fold: Customers Also Bought */}
      <section className="mt-0 bg-[#fafafa]">
        <div className="mx-auto max-w-[1440px] px-[38px] py-6">
          <h2 className="text-[16px] font-extrabold">Customers Also Bought</h2>
          <p className="mb-3 text-[11px] text-[#536174]">Popular picks purchased alongside this treat</p>
          <div className="grid grid-cols-4 gap-3">
            {[
              { name: "Chicken Jerky Treats", detail: "4 oz. · Limited ingredients", price: "$14.99", rating: "824", tag: "Popular pair" },
              { name: "Calming Chews", detail: "60 ct. · Daily wellness", price: "$19.99", rating: "612", tag: null },
              { name: "Dental Chews", detail: "Medium · 30 count", price: "$16.99", rating: "1,482", tag: null },
              { name: "Wild Salmon Oil", detail: "16 oz. · Skin & coat", price: "$14.99", rating: "987", tag: "Staff pick" },
            ].map((p) => (
              <article key={p.name} className="rounded-[8px] border border-[#e7e8eb] bg-white p-2">
                {p.tag && (
                  <span
                    className="mb-1 inline-block rounded-[12px] px-2 py-[2px] text-[9px] font-bold text-white"
                    style={{ background: p.tag === "Staff pick" ? RED : "#101820" }}
                  >
                    {p.tag}
                  </span>
                )}
                <div className="grid h-[72px] place-items-center rounded-[6px] bg-[#f8f5f2] text-[10px] text-[#77808d]">Image</div>
                <b className="mt-2 block text-[12px]">{p.name}</b>
                <small className="text-[10px] text-[#647084]">{p.detail}</small>
                <div className="mt-1 flex items-center gap-1">
                  <small className="text-[10px] text-[#647084]">({p.rating})</small>
                </div>
                <div className="mt-1 text-[13px] font-bold" style={{ color: RED }}>{p.price}</div>
                <button className="mt-2 w-full rounded-[6px] bg-[#080f13] py-[6px] text-[10px] font-extrabold text-white">
                  Add to Bag
                </button>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* You May Also Like */}
      <section className="bg-[#fafafa]">
        <div className="mx-auto max-w-[1440px] px-[38px] py-6">
          <div className="mb-3 flex items-center">
            <div>
              <h2 className="text-[16px] font-extrabold">You May Also Like</h2>
              <p className="m-0 text-[11px] text-[#536174]">Discover more of your pup's favorites</p>
            </div>
            <a href="#" className="ml-auto rounded-full border border-[#e7e8eb] bg-white px-3 py-1 text-[11px] text-[#344256] no-underline">
              View all →
            </a>
          </div>
          <div className="grid grid-cols-4 gap-3">
            {[
              { name: "Crunchy Training Rewards", detail: "5 oz. · Bite-size treats", price: "$12.99", rating: "391" },
              { name: "Single-Protein Lamb Bites", detail: "3 oz. · Freeze-dried", price: "$18.99", rating: "276" },
              { name: "Slow Feeder Lick Mat", detail: "Food-safe silicone", price: "$13.99", rating: "508" },
              { name: "Gentle Coat Conditioner", detail: "8 oz. · Sensitive skin", price: "$15.99", rating: "184" },
            ].map((p) => (
              <article key={p.name} className="rounded-[8px] border border-[#e7e8eb] bg-white p-2">
                <div className="grid h-[72px] place-items-center rounded-[6px] bg-[#f8f5f2] text-[10px] text-[#77808d]">Image</div>
                <b className="mt-2 block text-[12px]">{p.name}</b>
                <small className="text-[10px] text-[#647084]">{p.detail}</small>
                <div className="mt-1 flex items-center gap-1">
                  <small className="text-[10px] text-[#647084]">({p.rating})</small>
                </div>
                <div className="mt-1 text-[13px] font-bold" style={{ color: RED }}>{p.price}</div>
                <button className="mt-2 w-full rounded-[6px] bg-[#080f13] py-[6px] text-[10px] font-extrabold text-white">
                  Add to Bag
                </button>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Things for Your Pet */}
      <section className="bg-[#fafafa]">
        <div className="mx-auto max-w-[1440px] px-[38px] pb-8 pt-2">
          <h2 className="text-[16px] font-extrabold">Things for Your Pet</h2>
          <p className="mb-3 text-[11px] text-[#536174]">A little something for every part of their day</p>
          <div className="mb-4 flex gap-2">
            {["Everything", "Play & Enrichment", "Walk & Travel", "Grooming & Care", "Rest & Comfort"].map((c, i) => (
              <button
                key={c}
                className={`rounded-full border px-3 py-[6px] text-[11px] font-semibold ${
                  i === 4 ? "border-[#101820] bg-[#101820] text-white" : "border-[#e7e8eb] bg-white text-[#344256]"
                }`}
              >
                {c}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="rounded-[8px] border border-[#e7e8eb] bg-white p-2">
                <div className="grid h-[72px] place-items-center rounded-[6px] bg-[#f8f5f2] text-[10px] text-[#77808d]">
                  Product
                </div>
                <div className="mt-2 h-3 w-3/4 rounded bg-[#eee]" />
                <div className="mt-1 h-3 w-1/2 rounded bg-[#eee]" />
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
