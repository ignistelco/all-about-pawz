"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import {
  ArrowsCounterClockwise,
  Check,
  Minus,
  Plus,
  ShoppingBag,
  Sparkle,
} from "@phosphor-icons/react"
import { loadStripe } from "@stripe/stripe-js"
import { Elements, ExpressCheckoutElement, useElements, useStripe } from "@stripe/react-stripe-js"
import { useCart, parsePriceToCents, formatCents } from "@/lib/wizard/cart-store"
import { track, priceToDollars } from "@/lib/analytics"
import type { PdpOption } from "@/lib/shop/taxonomy-db"

// ---------------------------------------------------------------------------
// Product page islands — modern Apple-style PDP (rebuilt Oct 2026).
//
//   <ProductBuyBox /> — the full LEFT buy column: breadcrumb, title, stars,
//                       price, AI microcopy, variant pills, Reship / One-time
//                       toggle, qty stepper, ADD TO BAG (black) / BUY NOW
//                       (outline), delivery line, Pawz Club strip.
//   <ReviewForm />    — "WRITE A REVIEW" form → POST /api/shop/reviews.
//   <ProductGallery />— main image + thumbnails, zoom on hover, white canvas.
//
// Palette: black #0A0A0A CTAs · red #E53935 (sale / urgency / AI) · white.
// ---------------------------------------------------------------------------

const BLACK = "#0A0A0A"
const RED = "#E53935"

export type BuyBoxProduct = {
  id: string
  slug: string
  name: string
  brand: string | null
  /** Active display price ("$24.99"). */
  price: string
  /** Same price in cents (authoritative); null → fall back to parsing `price`. */
  priceCents: number | null
  compareAtPriceCents?: number | null
  isOnSale?: boolean
  isNew?: boolean
  isBestseller?: boolean
  inStock: boolean
  stockQuantity?: number | null
  ratingAvg?: number | null
  ratingCount?: number
  image?: string | null
  alt?: string | null
  breadcrumb: { name: string; path: string }[]
  /** In-listing variants (size/color picks). Empty → picker hidden. */
  ownVariants: PdpOption[]
  /** Site-wide Reship program; null hides the Reship option. */
  reship?: { firstOrderPct: number; firstOrderCapCents: number; ongoingPct: number } | null
}

// ---- Variant grouping ------------------------------------------------------

const COLOR_WORDS = new Set([
  "black", "white", "blue", "red", "green", "pink", "purple", "orange", "yellow",
  "brown", "gray", "grey", "beige", "tan", "navy", "teal", "charcoal", "silver",
  "gold", "cream", "turquoise", "lavender", "burgundy", "mint", "coral", "multi",
])

const SIZE_WORD_RE =
  /\b\d+(\.\d+)?\s?(oz|ounce|lb|lbs|pound|pounds|kg|g|ml|l)\b|\b(count|pack|packs|small|medium|large|x-small|extra-small|xs|sm|md|lg|xl|xxl|2xl|3xl|giant|jumbo|mini|petite|tall|short)\b/i

type VariantGroup = { heading: string; options: PdpOption[] }

function groupVariants(variants: PdpOption[]): VariantGroup[] {
  const sizes = variants.filter((v) => SIZE_WORD_RE.test(v.label))
  const colors = variants.filter(
    (v) => !SIZE_WORD_RE.test(v.label) && v.label.toLowerCase().split(/[^a-z0-9]+/).some((w) => COLOR_WORDS.has(w)),
  )
  const rest = variants.filter((v) => !sizes.includes(v) && !colors.includes(v))
  const groups: VariantGroup[] = []
  if (sizes.length > 0) groups.push({ heading: "Size", options: sizes })
  if (colors.length > 0) groups.push({ heading: "Color", options: colors })
  if (rest.length > 0) groups.push({ heading: groups.length > 0 ? "Options" : "Options", options: rest })
  return groups
}

// ---- Stars -----------------------------------------------------------------

export function PdpStars({ value, size = 16 }: { value: number; size?: number }) {
  const rounded = Math.max(0, Math.min(5, Math.round(value)))
  return (
    <span
      className="inline-flex items-center gap-[3px]"
      role="img"
      aria-label={`Rated ${value.toFixed(1)} out of 5`}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <svg
          key={i}
          width={size}
          height={size}
          viewBox="0 0 24 24"
          aria-hidden
          className={i <= rounded ? "fill-[#E53935] text-[#E53935]" : "fill-neutral-200 text-neutral-200"}
        >
          <path d="M12 2l2.9 6.26 6.6.56-5 4.36 1.5 6.45L12 16.9 5.99 19.63l1.5-6.45-5-4.36 6.6-.56L12 2z" />
        </svg>
      ))}
    </span>
  )
}

// ===========================================================================
// Express checkout — Stripe wallet buttons (Apple Pay / Google Pay / Link)
// ===========================================================================

// Module-level Stripe singleton (never recreate per render).
const stripePromise = (() => {
  const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
  return key ? loadStripe(key) : null
})()

type ExpressIntent = {
  clientSecret: string
  orderId: string
  successUrl: string
}

function ExpressCheckoutInner({
  successUrl,
  onError,
}: {
  successUrl: string
  onError: (msg: string) => void
}) {
  const stripe = useStripe()
  const elements = useElements()

  const handleConfirm = async () => {
    if (!stripe || !elements) return
    const { error, paymentIntent } = await stripe.confirmPayment({
      elements,
      confirmParams: { return_url: successUrl },
      // Stay on-page when the wallet completes inline; redirect manually.
      redirect: "if_required",
    })
    if (error) {
      onError(error.message || "Payment failed. Please try Add to Bag instead.")
      return
    }
    // Inline success (no redirect) — take them to the confirmation page.
    // The webhook marks the order paid; the page polls/confirms via order_id.
    if (paymentIntent && paymentIntent.status === "succeeded") {
      window.location.href = successUrl
    }
  }

  return (
    <ExpressCheckoutElement
      options={{
        buttonHeight: 54,
        paymentMethods: {
          applePay: "always",
          googlePay: "always",
          link: "auto",
          klarna: "auto",
          paypal: "auto",
          amazonPay: "auto",
        },
      }}
      onConfirm={handleConfirm}
      onReady={({ availablePaymentMethods }) => {
        // Stripe self-hides when no wallets exist; this is a no-op guard.
        if (!availablePaymentMethods || Object.keys(availablePaymentMethods).length === 0) {
          onError("__no_wallets__")
        }
      }}
    />
  )
}

function ExpressCheckoutButtons({
  productId,
  productSlug,
  quantity,
  plan,
  canBuy,
}: {
  productId: string
  productSlug: string
  quantity: number
  plan: "once" | "reship"
  canBuy: boolean
}) {
  const [intent, setIntent] = useState<ExpressIntent | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [hidden, setHidden] = useState(false)

  // Debounced PaymentIntent creation — recreates when variant/qty/plan
  // changes so the amount always matches the buy box state.
  useEffect(() => {
    if (!canBuy || !stripePromise) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    setHidden(false)
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/shop/express-checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ productId, quantity, plan }),
        })
        const data = await res.json().catch(() => ({}))
        if (res.status === 401) {
          window.location.href = `/access-customer?redirect=${encodeURIComponent(`/products/${productSlug}`)}`
          return
        }
        if (!res.ok || !data.clientSecret) {
          throw new Error(data.error || "Express checkout unavailable.")
        }
        setIntent({
          clientSecret: data.clientSecret,
          orderId: data.orderId,
          successUrl: data.successUrl,
        })
      } catch (e: any) {
        setError(e?.message || "Express checkout unavailable.")
      } finally {
        setLoading(false)
      }
    }, 700)
    return () => clearTimeout(t)
  }, [productId, quantity, plan, canBuy, productSlug])

  if (!canBuy || !stripePromise || hidden) return null

  if (loading) {
    return (
      <div aria-hidden className="mt-6">
        <div className="h-[54px] w-full animate-pulse rounded-full bg-neutral-100" />
      </div>
    )
  }

  // Honest failure: hide the wallet row entirely (Add to Bag / Buy Now
  // still work) except for real payment errors, which get a message.
  if (error) {
    return (
      <p role="alert" className="mt-4 text-[13px] font-medium text-neutral-500">
        Express checkout unavailable — Add to Bag still works.
      </p>
    )
  }

  if (!intent) return null

  return (
    <div className="mt-6">
      <Elements
        key={intent.clientSecret}
        stripe={stripePromise}
        options={{
          clientSecret: intent.clientSecret,
          appearance: { variables: { borderRadius: "999px" } },
        }}
      >
        <ExpressCheckoutInner
          successUrl={intent.successUrl}
          onError={(msg) => {
            if (msg === "__no_wallets__") setHidden(true)
            else setError(msg)
          }}
        />
      </Elements>
      <div className="mt-4 flex items-center gap-3" aria-hidden>
        <span className="h-px flex-1 bg-neutral-200" />
        <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-neutral-400">or</span>
        <span className="h-px flex-1 bg-neutral-200" />
      </div>
    </div>
  )
}

// ===========================================================================
// Buy column — the left purchase column (client island)
// ===========================================================================

type PurchasePlan = "reship" | "once"
const MAX_PER_ITEM = 10

export function ProductBuyBox({
  product,
  selectedVariant,
  onSelectVariant,
}: {
  product: BuyBoxProduct
  selectedVariant: PdpOption | null
  onSelectVariant: (v: PdpOption | null) => void
}) {
  const s = useCart()
  const [qty, setQty] = useState(1)
  const [added, setAdded] = useState(false)
  const [buyingNow, setBuyingNow] = useState(false)
  const [buyNowError, setBuyNowError] = useState<string | null>(null)
  const [petName, setPetName] = useState<string | null>(null)

  // AI microcopy — first pet on file, honestly omitted when none exists.
  useEffect(() => {
    let cancelled = false
    fetch("/api/customer/pets", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d?.pets?.[0]?.name) setPetName(String(d.pets[0].name))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  // Active price/image — variant overrides when selected.
  const baseCents = product.priceCents ?? parsePriceToCents(product.price) ?? 0
  const unitCents = selectedVariant?.priceCents ?? baseCents
  const activeImage = selectedVariant?.image || product.image || null

  const a = product.reship ?? null
  const reshipAvailable = a != null && unitCents > 0
  const [plan, setPlan] = useState<PurchasePlan>("once")

  const firstDiscount =
    a != null ? Math.min(Math.round((unitCents * a.firstOrderPct) / 100), a.firstOrderCapCents) : 0
  const firstOrderCents = a != null ? Math.max(0, unitCents - firstDiscount) : unitCents
  const ongoingCents =
    a != null ? Math.max(0, Math.round((unitCents * (100 - a.ongoingPct)) / 100)) : unitCents

  const reshipSelected = plan === "reship" && reshipAvailable
  const finalCents = reshipSelected ? firstOrderCents : unitCents
  const finalPriceStr = finalCents > 0 ? formatCents(finalCents) : product.price

  // GA4 view_item — once per product id.
  const viewed = useRef<string | null>(null)
  useEffect(() => {
    if (viewed.current === product.id) return
    viewed.current = product.id
    track.viewItem({
      item_id: product.id,
      item_name: product.name,
      item_category: product.brand ?? undefined,
      price: priceToDollars(finalPriceStr || product.price),
    })
  }, [product.id, product.name, product.brand, finalPriceStr, product.price])

  const inStock = selectedVariant ? selectedVariant.inStock : product.inStock
  const canBuy = inStock && finalCents > 0

  const strikeCents =
    product.isOnSale && product.compareAtPriceCents != null && product.compareAtPriceCents > unitCents
      ? product.compareAtPriceCents
      : null

  const cartName = selectedVariant ? `${product.name} — ${selectedVariant.label}` : product.name
  const cartId = selectedVariant ? selectedVariant.productId : product.id

  const addToBag = () => {
    if (!canBuy) return
    const existing = s.items.find((i) => i.productId === cartId)
    s.add({
      productId: cartId,
      name: cartName,
      price: finalPriceStr,
      image: activeImage,
      alt: product.alt,
      category: product.brand,
    })
    if (qty > 1) {
      s.setQty(cartId, Math.min(MAX_PER_ITEM, (existing?.quantity ?? 0) + qty))
    }
    setAdded(true)
    // Algolia Insights conversion for Recommend model training.
    try {
      window.dispatchEvent(new CustomEvent("pdp:converted", { detail: { objectID: product.id } }))
    } catch {}
  }

  const buyNow = async () => {
    if (!canBuy || buyingNow) return
    setBuyingNow(true)
    setBuyNowError(null)
    try {
      const res = await fetch("/api/shop/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          items: [{ productId: cartId, quantity: qty }],
          deliveryMethod: "ship",
          email: s.email || undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.status === 401) {
        window.location.href = `/access-customer?redirect=${encodeURIComponent(`/products/${product.slug}`)}`
        return
      }
      if (!res.ok) {
        setBuyNowError(data.error || "Checkout failed. Please try again.")
        return
      }
      if (data.url) {
        window.location.href = data.url
        return
      }
      setBuyNowError("Checkout failed. Please try again.")
    } catch {
      setBuyNowError("Network error — please try again.")
    } finally {
      setBuyingNow(false)
    }
  }

  const variantGroups = groupVariants(product.ownVariants)

  const radioCircle = (checked: boolean) => (
    <span
      aria-hidden
      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
        checked ? "border-black" : "border-neutral-300"
      }`}
    >
      <span className={`h-2.5 w-2.5 rounded-full ${checked ? "bg-black" : "bg-transparent"}`} />
    </span>
  )

  return (
    <div className="min-w-0">
      {/* 1 — Breadcrumb */}
      <nav aria-label="Breadcrumb">
        <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] text-neutral-400">
          <li>
            <Link href="/" className="hover:text-neutral-900 hover:underline">
              Home
            </Link>
          </li>
          {product.breadcrumb.slice(0, 3).map((b) => (
            <li key={b.path} className="flex items-center gap-1.5">
              <span aria-hidden>/</span>
              <Link href={b.path} className="hover:text-neutral-900 hover:underline">
                {b.name}
              </Link>
            </li>
          ))}
        </ol>
      </nav>

      {/* 2 — Title */}
      <h1 className="mt-3 text-[30px] font-bold leading-[1.15] tracking-[-0.01em] text-neutral-900 lg:text-[34px]">
        {product.name}
      </h1>

      {/* 3 — Rating */}
      <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[14px]">
        <PdpStars value={product.ratingAvg ?? 0} />
        {product.ratingCount != null && product.ratingCount > 0 && product.ratingAvg != null ? (
          <>
            <span className="font-bold text-neutral-900">{product.ratingAvg.toFixed(1)}</span>
            <a href="#reviews" className="text-neutral-500 underline-offset-2 hover:text-neutral-900 hover:underline">
              {product.ratingCount} {product.ratingCount === 1 ? "review" : "reviews"}
            </a>
          </>
        ) : (
          <span className="text-neutral-400">No reviews yet</span>
        )}
      </div>

      {/* 4 — Price */}
      <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span
          className={`text-[28px] font-bold leading-none tracking-[-0.01em] ${
            product.isOnSale ? "text-[#E53935]" : "text-neutral-900"
          }`}
        >
          {unitCents > 0 ? formatCents(unitCents) : product.price || "—"}
        </span>
        {strikeCents != null && (
          <span className="text-[17px] font-medium text-neutral-400 line-through">
            {formatCents(strikeCents)}
          </span>
        )}
      </div>

      {/* 5 — AI microcopy (only when a pet profile exists) */}
      {petName && (
        <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-1.5 text-[13px] font-semibold text-[#E53935]">
          <Sparkle size={14} weight="fill" aria-hidden />
          Good fit for {petName}
        </p>
      )}

      {/* 6 — Variant pickers */}
      {variantGroups.length > 0 && (
        <div className="mt-6 space-y-4">
          {variantGroups.map((g) => (
            <div key={g.heading}>
              <p className="text-[13px] text-neutral-900">
                <span className="font-bold">{g.heading}:</span>{" "}
                <span className="text-neutral-500">
                  {selectedVariant && g.options.includes(selectedVariant)
                    ? selectedVariant.label
                    : `Select ${g.heading.toLowerCase()}`}
                </span>
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {g.options.map((v) => {
                  const isActive = selectedVariant?.productId === v.productId && selectedVariant?.label === v.label
                  return (
                    <button
                      key={`${v.productId}-${v.label}`}
                      type="button"
                      onClick={() => onSelectVariant(isActive ? null : v)}
                      disabled={!v.inStock}
                      aria-pressed={isActive}
                      className={`min-h-[44px] rounded-full border px-4 py-2 text-[13.5px] font-semibold transition-colors ${
                        isActive
                          ? "border-black bg-black text-white"
                          : v.inStock
                            ? "border-neutral-300 bg-white text-neutral-900 hover:border-black"
                            : "cursor-not-allowed border-neutral-200 bg-neutral-50 text-neutral-400 line-through"
                      }`}
                    >
                      {v.label}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 7 — Purchase type toggle */}
      {reshipAvailable ? (
        <div role="radiogroup" aria-label="Purchase options" className="mt-6 space-y-2.5">
          <button
            type="button"
            role="radio"
            aria-checked={plan === "once"}
            onClick={() => setPlan("once")}
            className={`block w-full cursor-pointer rounded-xl border bg-white p-4 text-left transition-colors ${
              plan === "once" ? "border-black ring-1 ring-black" : "border-neutral-200 hover:border-neutral-400"
            }`}
          >
            <span className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2.5">
                {radioCircle(plan === "once")}
                <span className="text-[14.5px] font-bold text-neutral-900">One-time</span>
              </span>
              <span className="text-[17px] font-bold text-neutral-900">{formatCents(unitCents)}</span>
            </span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={plan === "reship"}
            onClick={() => setPlan("reship")}
            className={`block w-full cursor-pointer rounded-xl border bg-white p-4 text-left transition-colors ${
              plan === "reship" ? "border-black ring-1 ring-black" : "border-neutral-200 hover:border-neutral-400"
            }`}
          >
            <span className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2.5">
                {radioCircle(plan === "reship")}
                <span>
                  <span className="block text-[14.5px] font-bold text-neutral-900">
                    Reship &amp; Save <span className="font-semibold text-[#E53935]">({a!.ongoingPct}% off)</span>
                  </span>
                  <span className="mt-0.5 block text-[12.5px] text-neutral-500">Never run out</span>
                </span>
              </span>
              <span className="text-[17px] font-bold text-neutral-900">{formatCents(firstOrderCents)}</span>
            </span>
          </button>
        </div>
      ) : null}

      {/* 8 — Quantity */}
      <div className="mt-6">
        <div className="inline-flex items-center rounded-full border border-neutral-300 bg-white">
          <button
            type="button"
            onClick={() => {
              setQty((q) => Math.max(1, q - 1))
              setAdded(false)
            }}
            disabled={qty <= 1}
            aria-label="Decrease quantity"
            className="flex h-12 w-12 cursor-pointer items-center justify-center text-neutral-900 transition-colors hover:text-black disabled:cursor-not-allowed disabled:opacity-30"
          >
            <Minus size={16} weight="bold" />
          </button>
          <span className="w-10 text-center text-[15px] font-bold text-neutral-900" aria-live="polite">
            {qty}
          </span>
          <button
            type="button"
            onClick={() => {
              setQty((q) => Math.min(MAX_PER_ITEM, q + 1))
              setAdded(false)
            }}
            disabled={qty >= MAX_PER_ITEM}
            aria-label="Increase quantity"
            className="flex h-12 w-12 cursor-pointer items-center justify-center text-neutral-900 transition-colors hover:text-black disabled:cursor-not-allowed disabled:opacity-30"
          >
            <Plus size={16} weight="bold" />
          </button>
        </div>
      </div>

      {/* 9 — Express checkout (Apple Pay / Google Pay / Link) */}
      <ExpressCheckoutButtons
        productId={cartId}
        productSlug={product.slug}
        quantity={qty}
        plan={reshipSelected ? "reship" : "once"}
        canBuy={canBuy}
      />

      {/* 10 — Add to Bag */}
      <button
        type="button"
        onClick={addToBag}
        disabled={!canBuy}
        className={`mt-4 flex min-h-[54px] w-full items-center justify-center gap-2 rounded-full px-6 text-[15px] font-bold tracking-[0.01em] transition-colors ${
          canBuy ? "cursor-pointer bg-[#0A0A0A] text-white hover:bg-neutral-800" : "cursor-not-allowed bg-neutral-200 text-neutral-500"
        }`}
      >
        {!inStock ? (
          "Out of stock"
        ) : added ? (
          <span className="inline-flex items-center gap-2">
            <Check size={17} weight="bold" /> Added to bag
          </span>
        ) : (
          <span className="inline-flex items-center gap-2">
            <ShoppingBag size={17} weight="fill" />
            Add to Bag{finalCents > 0 ? ` — ${formatCents(finalCents * qty)}` : ""}
          </span>
        )}
      </button>

      {/* 11 — Buy Now */}
      <button
        type="button"
        onClick={buyNow}
        disabled={!canBuy || buyingNow}
        className={`mt-2.5 flex min-h-[54px] w-full items-center justify-center gap-2 rounded-full border-2 border-black bg-white px-6 text-[15px] font-bold tracking-[0.01em] transition-colors ${
          canBuy && !buyingNow ? "cursor-pointer text-black hover:bg-neutral-100" : "cursor-not-allowed border-neutral-200 text-neutral-400"
        }`}
      >
        {buyingNow ? "Starting checkout…" : "Buy Now"}
      </button>
      {buyNowError && (
        <p role="alert" className="mt-2 text-[13px] font-medium text-[#E53935]">
          {buyNowError}
        </p>
      )}
      {added && (
        <p className="mt-3 flex items-center gap-2 text-[13.5px] text-neutral-700">
          <Check size={15} weight="bold" className="text-black" />
          Added to your bag.
          <Link href="/shop/bag" className="font-bold text-black underline underline-offset-4">
            View bag
          </Link>
        </p>
      )}

      {/* 12 — Stock + delivery */}
      <div className="mt-5 space-y-2 text-[13.5px]">
        <p className="flex flex-wrap items-center gap-2">
          <span
            aria-hidden
            className={`inline-block h-2 w-2 rounded-full ${inStock ? "bg-[#E53935]" : "bg-neutral-300"}`}
          />
          <span className={`font-bold ${inStock ? "text-neutral-900" : "text-neutral-500"}`}>
            {inStock ? "In Stock" : "Out of Stock"}
          </span>
          <span className="text-neutral-500">· Free 1–3 day delivery</span>
        </p>
        {product.stockQuantity != null && inStock && product.stockQuantity <= 5 && product.stockQuantity > 0 && (
          <p role="status" className="font-bold text-[#E53935]">
            Only {product.stockQuantity} left — order soon
          </p>
        )}
        <p className="flex items-center gap-2 text-neutral-500">
          <ArrowsCounterClockwise size={15} className="shrink-0" />
          Free 365-day returns
        </p>
      </div>

      {/* 13 — Pawz Club strip */}
      <div className="mt-5 rounded-xl border border-neutral-200 bg-white p-4">
        <p className="text-[13.5px] font-bold text-neutral-900">
          Pawz Club members earn <span className="text-[#E53935]">2x points</span> on this item
        </p>
        <Link
          href="/pawz-club"
          className="mt-1 inline-block text-[13px] font-semibold text-neutral-900 underline underline-offset-4 hover:text-[#E53935]"
        >
          Join free
        </Link>
      </div>
    </div>
  )
}

// ===========================================================================
// Review form — posts with visible:false (pending salon moderation)
// ===========================================================================

export function ReviewForm({ productId }: { productId: string }) {
  const [author, setAuthor] = useState("")
  const [rating, setRating] = useState(5)
  const [title, setTitle] = useState("")
  const [body, setBody] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const submit = async () => {
    setError(null)
    if (author.trim().length < 2) return setError("Please add your name (at least 2 characters).")
    if (body.trim().length < 10) return setError("Please write a few words (at least 10 characters).")
    setSubmitting(true)
    try {
      const res = await fetch("/api/shop/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, author, rating, title, body }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || "Could not submit your review. Please try again.")
        return
      }
      setDone(true)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Network error — please try again.")
    } finally {
      setSubmitting(false)
    }
  }

  if (done) {
    return (
      <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-8 text-center">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-black">
          <Check size={20} weight="bold" className="text-white" />
        </div>
        <p className="mt-3 text-[14px] font-bold text-neutral-900">
          Thank you — your review is pending approval.
        </p>
        <p className="mx-auto mt-1.5 max-w-sm text-[13px] leading-relaxed text-neutral-500">
          Our salon team reads every review before it appears on the site.
        </p>
      </div>
    )
  }

  const inputCls =
    "w-full rounded-lg border border-neutral-300 bg-white px-4 py-3 text-[14px] text-neutral-900 placeholder:text-neutral-400 focus:border-black focus:outline-none focus:ring-2 focus:ring-black/10"
  const labelCls = "mb-1.5 block text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-500"

  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-6 lg:p-8">
      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-neutral-400">Write a review</p>
      <h3 className="mt-2 text-[20px] font-bold text-neutral-900">Share your experience</h3>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div>
          <label className={labelCls} htmlFor={`rr-name-${productId}`}>
            Your name *
          </label>
          <input
            id={`rr-name-${productId}`}
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            placeholder="e.g. Maya & Biscuit"
            maxLength={80}
            className={inputCls}
          />
        </div>
        <div>
          <span className={labelCls}>Your rating *</span>
          <div className="flex min-h-[46px] items-center gap-1.5" role="radiogroup" aria-label="Rating">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setRating(n)}
                role="radio"
                aria-checked={rating === n}
                aria-label={`Rate ${n} out of 5`}
                className={`h-11 w-11 cursor-pointer rounded-lg border text-[13px] font-bold transition-colors ${
                  n === rating
                    ? "border-black bg-black text-white"
                    : "border-neutral-300 bg-white text-neutral-500 hover:border-black"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-4">
        <label className={labelCls} htmlFor={`rr-title-${productId}`}>
          Title
        </label>
        <input
          id={`rr-title-${productId}`}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Sum it up in a few words"
          maxLength={100}
          className={inputCls}
        />
      </div>

      <div className="mt-4">
        <label className={labelCls} htmlFor={`rr-body-${productId}`}>
          Your review *
        </label>
        <textarea
          id={`rr-body-${productId}`}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={4}
          placeholder="How did it work for your dog or cat?"
          maxLength={1500}
          className={inputCls}
        />
      </div>

      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-4 py-2.5 text-[13px] font-medium text-[#E53935]">
          {error}
        </p>
      )}

      <button
        type="button"
        onClick={submit}
        disabled={submitting}
        className={`mt-5 inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-full px-8 text-[13px] font-bold uppercase tracking-[0.08em] transition-colors ${
          submitting ? "cursor-wait bg-neutral-200 text-neutral-500" : "bg-black text-white hover:bg-neutral-800"
        }`}
      >
        {submitting ? "Submitting…" : "Submit review"}
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// <ProductGallery /> — main image + thumbnails, zoom on hover, pure white
// canvas so product shots feel transparent. Badges top-left.
// ---------------------------------------------------------------------------

export type GalleryImage = { url: string; alt: string | null }

export type GalleryBadge = { label: string; tone: "black" | "red" }

export function ProductGallery({
  images,
  name,
  badges,
  activeImage,
}: {
  images: GalleryImage[]
  name: string
  badges?: GalleryBadge[]
  /** Variant-selected image overrides the thumbnail state. */
  activeImage?: string | null
}) {
  const [active, setActive] = useState(0)
  const [zooming, setZooming] = useState(false)
  const [origin, setOrigin] = useState("50% 50%")
  const frameRef = useRef<HTMLDivElement>(null)

  // When a variant picks its own image, jump the gallery to it.
  useEffect(() => {
    if (!activeImage) return
    const idx = images.findIndex((im) => im.url === activeImage)
    if (idx >= 0) setActive(idx)
  }, [activeImage, images])

  const main = images[active] ?? images[0]

  const onMove = (e: React.MouseEvent) => {
    const rect = frameRef.current?.getBoundingClientRect()
    if (!rect) return
    const x = ((e.clientX - rect.left) / rect.width) * 100
    const y = ((e.clientY - rect.top) / rect.height) * 100
    setOrigin(`${x.toFixed(1)}% ${y.toFixed(1)}%`)
  }

  if (!main) {
    return (
      <div className="flex h-[320px] w-full items-center justify-center rounded-2xl bg-white sm:h-[440px] lg:h-[540px]">
        <span className="text-[13px] text-neutral-400">No image available</span>
      </div>
    )
  }

  return (
    <div>
      <div
        ref={frameRef}
        className="relative cursor-zoom-in overflow-hidden rounded-2xl bg-white"
        onMouseEnter={() => setZooming(true)}
        onMouseLeave={() => setZooming(false)}
        onMouseMove={onMove}
      >
        {badges && badges.length > 0 && (
          <div className="absolute left-5 top-5 z-10 flex flex-col items-start gap-2">
            {badges.map((b) => (
              <span
                key={b.label}
                className={`rounded-full px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-[0.1em] text-white ${
                  b.tone === "red" ? "bg-[#E53935]" : "bg-black"
                }`}
              >
                {b.label}
              </span>
            ))}
          </div>
        )}
        <img
          src={main.url}
          alt={main.alt || name}
          width={1000}
          height={1000}
          className="h-[320px] w-full bg-white object-contain transition-transform duration-200 sm:h-[440px] lg:h-[540px]"
          style={{
            transform: zooming ? "scale(1.8)" : "scale(1)",
            transformOrigin: origin,
          }}
        />
      </div>
      {images.length > 1 && (
        <div
          className="no-scrollbar mt-4 flex gap-3 overflow-x-auto pb-1"
          role="tablist"
          aria-label={`${name} images`}
        >
          {images.slice(0, 8).map((img, i) => (
            <button
              key={`${img.url}-${i}`}
              type="button"
              role="tab"
              aria-selected={i === active}
              aria-label={`Show image ${i + 1} of ${name}`}
              onClick={() => setActive(i)}
              className={`h-[72px] w-[72px] shrink-0 overflow-hidden rounded-xl bg-white transition-all ${
                i === active ? "ring-2 ring-black ring-offset-2" : "opacity-70 hover:opacity-100"
              }`}
            >
              <img
                src={img.url}
                alt=""
                width={144}
                height={144}
                loading="lazy"
                className="h-full w-full object-contain"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
