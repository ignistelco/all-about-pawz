"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import {
  Check,
  Info,
  Minus,
  PawPrint,
  Play,
  Plus,
  ShoppingBag,
  Truck,
} from "@phosphor-icons/react"
import { loadStripe } from "@stripe/stripe-js"
import { Elements, ExpressCheckoutElement, useElements, useStripe } from "@stripe/react-stripe-js"
import { useCart, parsePriceToCents, formatCents } from "@/lib/wizard/cart-store"
import { PayPalButtons, usePaypalEnabled } from "@/components/site/paypal-buttons"
import { portalSessionUserFrom } from "@/components/site/account-nav"
import { track, priceToDollars } from "@/lib/analytics"
import type { PdpOption } from "@/lib/shop/taxonomy-db"
import { isSupplierName } from "@/lib/shop/supplier-blocklist"

// ---------------------------------------------------------------------------
// Product page islands — PDP rebuilt to the owner-approved mockup (Oct 2026).
//
//   <ProductBuyBox /> — LEFT buy column: brand eyebrow + Bestseller badge,
//                       title, stars, RED price + save %, subtitle,
//                       Pack Size cards, One-time/Reship cards, qty stepper,
//                       express wallets, ADD TO BAG (red), BUY NOW (outline),
//                       shipping line, Pawz Club strip.
//   <ReviewForm />    — "WRITE A REVIEW" form → POST /api/shop/reviews.
//   <ProductGallery />— main image + thumbnails w/ chevrons, red active ring,
//                       video play overlay.
//
// Palette: red #E53935 (price / CTAs / sale / AI) · black #0A0A0A (text /
// secondary CTAs) · white · warm neutrals. Dense, not airy.
// ---------------------------------------------------------------------------

const BLACK = "#0A0A0A"
const RED = "#E53935"

/** Supplier names must never render as a public brand (shared helper). */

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
  /** One-line subtitle under the price (from shortDescription). */
  shortDescription?: string | null
  /** Full tab copy (wired from PdpData). Null → the tab shows an honest empty state. */
  description?: string | null
  ingredients?: string | null
  directions?: string | null
  specifications?: string | null
  warranty?: string | null
  breadcrumb: { name: string; path: string }[]
  /** In-listing variants (size/color picks). Empty → picker hidden. */
  ownVariants: PdpOption[]
  /** Site-wide Reship program; null hides the Reship option. */
  reship?: { firstOrderPct: number; firstOrderCapCents: number; ongoingPct: number } | null
  /** Product reviews for the reviews section. */
  reviews?: { id: string; rating: number; title?: string | null; body?: string | null; authorName?: string | null; createdAt?: string | null }[]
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
          className={i <= rounded ? "fill-neutral-900 text-neutral-900" : "fill-neutral-200 text-neutral-200"}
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

export function ExpressCheckoutButtons({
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
          // Guest user — hide express wallets, don't bounce them to login.
          // Add to Bag (guest checkout) still works.
          setHidden(true)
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

  // Silent failure: hide the wallet row entirely. Add to Bag / Buy Now
  // still work. No error message — a missing wallet row is not an error
  // the shopper needs to see.
  if (error) return null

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
// PayPal checkout — the PDP's PayPal button (config-gated: hidden until
// /api/paypal/config reports enabled). The commerce order is written
// server-side at create-order (price re-verified in lib/shop/quick-order);
// capture finalizes it. Guests give the email the receipt goes to;
// signed-in shoppers' session email is used automatically.
// ===========================================================================

export function PdpPayPalButton({
  productId,
  quantity,
  canBuy,
}: {
  productId: string
  quantity: number
  canBuy: boolean
}) {
  const paypalEnabled = usePaypalEnabled()
  const [sessionEmail, setSessionEmail] = useState<string | null>(null)
  const [sessionChecked, setSessionChecked] = useState(false)
  const [guestEmail, setGuestEmail] = useState("")
  const [error, setError] = useState<string | null>(null)
  const commerceOrderRef = useRef<string | null>(null)

  useEffect(() => {
    let live = true
    fetch("/api/auth/portal-session", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!live) return
        setSessionEmail(portalSessionUserFrom(d)?.email || null)
        setSessionChecked(true)
      })
      .catch(() => {
        if (live) setSessionChecked(true)
      })
    return () => {
      live = false
    }
  }, [])

  if (!paypalEnabled || !canBuy) return null

  const email = (sessionEmail || guestEmail).trim()
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)

  return (
    <div className="mt-3">
      {!sessionEmail && sessionChecked ? (
        <input
          type="email"
          value={guestEmail}
          onChange={(e) => setGuestEmail(e.target.value)}
          placeholder="Email for your receipt"
          autoComplete="email"
          aria-label="Email for your receipt"
          className="mb-2 w-full rounded-lg border border-neutral-300 px-3.5 py-2.5 text-[13.5px] text-neutral-900 outline-none focus:border-neutral-500"
        />
      ) : null}
      <PayPalButtons
        disabled={!emailValid}
        createOrder={async () => {
          const res = await fetch("/api/paypal/create-order", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ productId, quantity, email }),
          })
          const data = await res.json().catch(() => ({}))
          if (!res.ok || !data.paypalOrderId) throw new Error(data.error || "Could not start PayPal checkout.")
          commerceOrderRef.current = data.commerceOrderId
          return data.paypalOrderId as string
        }}
        onApprove={async (paypalOrderId) => {
          const res = await fetch("/api/paypal/capture", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ paypalOrderId, commerceOrderId: commerceOrderRef.current }),
          })
          const data = await res.json().catch(() => ({}))
          if (!res.ok || !data.ok) throw new Error(data.error || "PayPal payment could not be completed.")
          // Same confirmation destination the express wallets use.
          window.location.href = `/shop?checkout=success&order_id=${data.orderId}`
        }}
        onError={setError}
      />
      {error ? <p className="mt-2 text-[12.5px] font-medium text-red-700">{error}</p> : null}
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

  // Active price/image — variant overrides when selected.
  const baseCents = product.priceCents ?? parsePriceToCents(product.price) ?? 0
  const unitCents = selectedVariant?.priceCents ?? baseCents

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
  const savePct =
    strikeCents != null && unitCents > 0
      ? Math.round((1 - unitCents / strikeCents) * 100)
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
      image: selectedVariant?.image || product.image,
      alt: product.alt,
      category: product.brand,
    })
    if (qty > 1) {
      s.setQty(cartId, Math.min(MAX_PER_ITEM, (existing?.quantity ?? 0) + qty))
    }
    setAdded(true)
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
  const sizeGroup = variantGroups.find((g) => g.heading === "Size") ?? null
  const otherGroups = variantGroups.filter((g) => g !== sizeGroup)
  // Active pack = selected size variant, else the current/base one, else first.
  const activePack =
    (selectedVariant && sizeGroup?.options.includes(selectedVariant) ? selectedVariant : null) ??
    sizeGroup?.options.find((v) => v.isCurrent) ??
    sizeGroup?.options[0] ??
    null

  const brand = product.brand && !isSupplierName(product.brand) ? product.brand : null

  const radioDot = (checked: boolean) => (
    <span
      aria-hidden
      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
        checked ? "border-[#E53935]" : "border-neutral-300"
      }`}
    >
      <span className={`h-2.5 w-2.5 rounded-full ${checked ? "bg-[#E53935]" : "bg-transparent"}`} />
    </span>
  )

  return (
    <div className="min-w-0">
      {/* 1 — Brand eyebrow + Bestseller */}
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-1.5 text-[13px] font-semibold text-neutral-700">
          <PawPrint size={15} weight="fill" className="text-[#E53935]" aria-hidden />
          {brand ?? "All About Pawz"}
        </p>
        {product.isBestseller && (
          <span className="rounded-full bg-[#E53935] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.06em] text-white">
            Bestseller
          </span>
        )}
      </div>

      {/* 2 — Title */}
      <h1 className="mt-2 text-[28px] font-bold leading-[1.18] tracking-[-0.01em] text-neutral-900 lg:text-[32px]">
        {product.name}
      </h1>

      {/* 3 — Rating */}
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px]">
        <PdpStars value={product.ratingAvg ?? 0} size={15} />
        {product.ratingCount != null && product.ratingCount > 0 && product.ratingAvg != null ? (
          <p className="text-neutral-600">
            <span className="font-bold text-neutral-900">{product.ratingAvg.toFixed(1)}</span>{" "}
            <a href="#reviews" className="hover:underline">
              ({product.ratingCount.toLocaleString()} reviews)
            </a>
          </p>
        ) : (
          <span className="text-neutral-400">No reviews yet</span>
        )}
      </div>

      {/* 4 — Price */}
      <div className="mt-3 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span className="text-[30px] font-bold leading-none tracking-[-0.01em] text-[#E53935]">
          {unitCents > 0 ? formatCents(unitCents) : product.price || "—"}
        </span>
        {strikeCents != null && (
          <span className="text-[16px] font-medium text-neutral-400 line-through">
            {formatCents(strikeCents)}
          </span>
        )}
        {savePct != null && savePct > 0 && (
          <span className="text-[14px] font-bold text-[#E53935]">Save {savePct}%</span>
        )}
      </div>

      {/* 5 — Subtitle */}
      {product.shortDescription && (
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-neutral-500">
          {product.shortDescription}
        </p>
      )}

      {/* 6 — Pack Size cards */}
      {sizeGroup && sizeGroup.options.length > 0 && (
        <div className="mt-4">
          <p className="text-[13px] font-bold text-neutral-900">Pack Size</p>
          <div className="mt-2 grid grid-cols-3 gap-2.5" role="radiogroup" aria-label="Pack size">
            {sizeGroup.options.map((v, i) => {
              const isActive = activePack?.label === v.label && activePack?.productId === v.productId
              const vPrice = v.priceCents ?? baseCents
              return (
                <button
                  key={`${v.productId}-${v.label}`}
                  type="button"
                  role="radio"
                  aria-checked={isActive}
                  onClick={() => onSelectVariant(isActive ? null : v)}
                  disabled={!v.inStock}
                  className={`relative cursor-pointer rounded-xl border-2 bg-white px-3 py-2.5 text-left transition-colors ${
                    isActive ? "border-[#E53935]" : "border-neutral-200 hover:border-neutral-400"
                  } ${!v.inStock ? "cursor-not-allowed opacity-50" : ""}`}
                >
                  {i === 0 && (
                    <span className="absolute -top-2.5 left-2 rounded-full bg-[#E53935] px-2 py-px text-[9px] font-bold uppercase tracking-[0.04em] text-white">
                      Most Popular
                    </span>
                  )}
                  <span className="block text-[13.5px] font-bold text-neutral-900">{v.label}</span>
                  <span className="mt-0.5 block text-[13px] font-medium text-neutral-600">
                    {vPrice > 0 ? formatCents(vPrice) : ""}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Other variant groups (color etc.) as pills */}
      {otherGroups.map((g) => (
        <div key={g.heading} className="mt-4">
          <p className="text-[13px] font-bold text-neutral-900">
            {g.heading}:{" "}
            <span className="font-medium text-neutral-500">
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
                  className={`min-h-[40px] rounded-full border px-4 py-1.5 text-[13px] font-semibold transition-colors ${
                    isActive
                      ? "border-[#E53935] bg-[#E53935] text-white"
                      : v.inStock
                        ? "border-neutral-300 bg-white text-neutral-900 hover:border-neutral-500"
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

      {/* 7 — Purchase type cards */}
      <div className="mt-4 grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Purchase options">
        <button
          type="button"
          role="radio"
          aria-checked={plan === "once"}
          onClick={() => setPlan("once")}
          className={`cursor-pointer rounded-xl border-2 bg-white p-3 text-left transition-colors ${
            plan === "once" ? "border-[#E53935]" : "border-neutral-200 hover:border-neutral-400"
          }`}
        >
          <span className="flex items-start gap-2">
            {radioDot(plan === "once")}
            <span>
              <span className="block text-[13.5px] font-bold leading-tight text-neutral-900">
                One-time purchase
              </span>
              <span className="mt-1 block text-[14px] font-bold text-neutral-900">
                {formatCents(unitCents)}
              </span>
            </span>
          </span>
        </button>
        {reshipAvailable ? (
          <button
            type="button"
            role="radio"
            aria-checked={plan === "reship"}
            onClick={() => setPlan("reship")}
            className={`cursor-pointer rounded-xl border-2 bg-white p-3 text-left transition-colors ${
              plan === "reship" ? "border-[#E53935]" : "border-neutral-200 hover:border-neutral-400"
            }`}
          >
            <span className="flex items-start gap-2">
              {radioDot(plan === "reship")}
              <span>
                <span className="block text-[13.5px] font-bold leading-tight text-neutral-900">
                  Reship &amp; Save {a!.ongoingPct}%
                  <span className="ml-1.5 rounded-full bg-[#E53935] px-1.5 py-px align-middle text-[9px] font-bold uppercase text-white">
                    Save {a!.ongoingPct}%
                  </span>
                </span>
                <span className="mt-1 block text-[14px] font-bold text-neutral-900">
                  {formatCents(firstOrderCents)}
                </span>
                <span className="block text-[11.5px] text-neutral-500">Never run out</span>
              </span>
            </span>
          </button>
        ) : (
          <div className="rounded-xl border-2 border-dashed border-neutral-200 p-3">
            <p className="text-[12.5px] font-medium text-neutral-400">
              Reship &amp; Save coming soon for this item
            </p>
          </div>
        )}
      </div>

      {/* 8 — Quantity */}
      <div className="mt-4">
        <p className="text-[13px] font-bold text-neutral-900">Quantity</p>
        <div className="mt-1.5 inline-flex items-center rounded-full border border-neutral-300 bg-white">
          <button
            type="button"
            onClick={() => {
              setQty((q) => Math.max(1, q - 1))
              setAdded(false)
            }}
            disabled={qty <= 1}
            aria-label="Decrease quantity"
            className="flex h-10 w-10 cursor-pointer items-center justify-center text-neutral-900 transition-colors hover:text-black disabled:cursor-not-allowed disabled:opacity-30"
          >
            <Minus size={15} weight="bold" />
          </button>
          <span className="w-8 text-center text-[14px] font-bold text-neutral-900" aria-live="polite">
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
            className="flex h-10 w-10 cursor-pointer items-center justify-center text-neutral-900 transition-colors hover:text-black disabled:cursor-not-allowed disabled:opacity-30"
          >
            <Plus size={15} weight="bold" />
          </button>
        </div>
      </div>

      {/* 9 — Express checkout (Apple Pay / Google Pay / Link / wallets) */}
      <ExpressCheckoutButtons
        productId={cartId}
        productSlug={product.slug}
        quantity={qty}
        plan={reshipSelected ? "reship" : "once"}
        canBuy={canBuy}
      />

      {/* 9b — PayPal (config-gated; renders only when PayPal is enabled) */}
      <PdpPayPalButton productId={cartId} quantity={qty} canBuy={canBuy} />

      {/* 10 — Add to Bag (RED) */}
      <button
        type="button"
        onClick={addToBag}
        disabled={!canBuy}
        className={`mt-3 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl px-6 text-[15px] font-bold tracking-[0.01em] transition-colors ${
          canBuy ? "cursor-pointer bg-[#E53935] text-white hover:bg-[#d32f2f]" : "cursor-not-allowed bg-neutral-200 text-neutral-500"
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
            Add to Bag
          </span>
        )}
      </button>

      {/* 11 — Buy Now (kept) */}
      <button
        type="button"
        onClick={buyNow}
        disabled={!canBuy || buyingNow}
        className={`mt-2.5 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl border-2 border-black bg-white px-6 text-[15px] font-bold tracking-[0.01em] transition-colors ${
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
          <Check size={15} weight="bold" className="text-[#E53935]" />
          Added to your bag.
          <Link href="/shop/bag" className="font-bold text-black underline underline-offset-4">
            View bag
          </Link>
        </p>
      )}

      {/* Low-stock urgency (only when scarce) */}
      {inStock && product.stockQuantity != null && product.stockQuantity <= 5 && product.stockQuantity > 0 && (
        <p role="status" className="mt-3 text-[13px] font-bold text-[#E53935]">
          Only {product.stockQuantity} left — order soon
        </p>
      )}

      {/* 12 — Shipping line */}
      <p className="mt-4 flex items-center gap-2 text-[13px] text-neutral-600">
        <Truck size={16} aria-hidden className="shrink-0" />
        Free shipping on orders over $49 <span aria-hidden className="text-neutral-300">·</span> Ships in 1–2 days
      </p>

      {/* 13 — Pawz Club strip */}
      <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-[#FDECEA] px-4 py-3">
        <p className="flex items-center gap-2 text-[13px] font-semibold text-neutral-800">
          <PawPrint size={16} weight="fill" className="shrink-0 text-[#E53935]" aria-hidden />
          <span>
            Members earn <span className="font-bold text-[#E53935]">2x Pawz Points</span> on this item
          </span>
          <Info size={14} className="shrink-0 text-neutral-400" aria-hidden />
        </p>
        <Link
          href="/subscriptions"
          className="shrink-0 rounded-full bg-[#E53935] px-4 py-2 text-[12.5px] font-bold text-white transition-colors hover:bg-[#d32f2f]"
        >
          Join Pawz Club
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
  const stripRef = useRef<HTMLDivElement>(null)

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

  const scrollStrip = (dir: 1 | -1) => {
    stripRef.current?.scrollBy({ left: dir * 220, behavior: "smooth" })
  }

  const isVideo = (url: string) => /\.(mp4|webm|mov)(\?|$)/i.test(url)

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
        <div className="relative mt-4">
          <button
            type="button"
            onClick={() => scrollStrip(-1)}
            aria-label="Previous images"
            className="absolute -left-3 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-neutral-200 bg-white shadow-md transition-colors hover:border-neutral-400"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>
          <div
            ref={stripRef}
            className="no-scrollbar flex gap-3 overflow-x-auto px-6 pb-1"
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
                className={`relative h-[76px] w-[76px] shrink-0 overflow-hidden rounded-xl bg-white transition-all ${
                  i === active ? "ring-2 ring-[#E53935] ring-offset-2" : "opacity-80 hover:opacity-100"
                }`}
              >
                <img
                  src={img.url}
                  alt=""
                  width={152}
                  height={152}
                  loading="lazy"
                  className="h-full w-full object-contain"
                />
                {isVideo(img.url) && (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/90">
                      <Play size={13} weight="fill" className="ml-0.5 text-neutral-900" aria-hidden />
                    </span>
                  </span>
                )}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => scrollStrip(1)}
            aria-label="Next images"
            className="absolute -right-3 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-neutral-200 bg-white shadow-md transition-colors hover:border-neutral-400"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
              <path d="M9 6l6 6-6 6" />
            </svg>
          </button>
        </div>
      )}
    </div>
  )
}
