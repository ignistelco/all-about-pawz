"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Elements, ExpressCheckoutElement, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js"
import { Check, LockKey, PawPrint, Storefront, Truck, WarningCircle } from "@phosphor-icons/react"
import { useCart, parsePriceToCents, formatCents } from "@/lib/wizard/cart-store"
import { PromoField } from "@/components/site/shop/promo-field"
import { GiftCardField } from "@/components/site/shop/checkout-island"
import { getStripePromise } from "@/lib/shop/stripe-client"
import { fetchPaypalConfig, type PaypalPublicConfig } from "@/lib/shop/paypal-client"
import { fetchAddressSuggestions, type AddressSuggestion } from "@/lib/checkout/address-autocomplete"
import { stateFromPaymentIntentStatus, type CheckoutState } from "@/lib/shop/checkout-state"
import type { CheckoutQuote, QuoteGroup } from "@/lib/shop/checkout-quote-core"
import { track, priceToDollars } from "@/lib/analytics"

// ---------------------------------------------------------------------------
// CustomCheckout — the custom checkout PAGE (Marketplace Closed-Loop
// Contract steps 3–6; layout converted from the owner's mock-up
// custom-checkout-mockup.html, section for section):
//
//   Express checkout strip → Contact & delivery (address autocomplete)
//   → Shipping speed (rated radio group per seller+origin group)
//   → Promo & gift card (quote inputs, above payment) → Payment
//   (Stripe Payment Element in-page + the PayPal custom-method seam)
//   → summary rail with an explicit Estimated tax line.
//
// ONE bag, ONE checkout: the bag is reviewed on /shop/bag; this page
// does not repeat it — the rail summarizes, it does not re-review.
// ONE state store: every field reads/writes the persisted cart store
// (the same store the bag and the retired wizard use), so what the
// customer types is exactly what the rail and the server quote show —
// nothing is re-derived from other records at review time.
// GUEST CHECKOUT WORKS: sign-in only pre-fills (empty fields only).
// PRICES: every number on this page comes from the server quote
// (/api/shop/checkout/quote); the payment attempt locks to that
// quote's revision and the PAY button shows the quote's due amount.
// ---------------------------------------------------------------------------

const TEAL = "#126e68"
const SAGE = "#eef2ed"
const LINE = "#e3e6e3"

const sectionCls = "mb-[18px] rounded-[10px] border bg-white px-[22px] py-5"
const sectionStyle = { borderColor: LINE } as const
const h2Cls = "text-[16px] font-bold text-[#17191c]"
const hintCls = "mb-[14px] mt-1 text-[13px] text-[#6b7280]"
const labelCls = "mb-1.5 mt-3.5 block text-[11px] font-bold uppercase tracking-[0.08em] text-[#17191c]"
const inputCls =
  "w-full rounded-lg border border-[#cfd4cf] bg-white px-3.5 py-3 text-[15px] text-[#17191c] placeholder:text-[#6b7280] focus:border-[#126e68] focus:outline focus:outline-2 focus:outline-[#126e68]"

const TIER_LABEL: Record<string, string> = {
  ground: "Standard Ground",
  expedited: "Expedited",
  overnight: "Next-Day Air",
  other: "Standard",
}

type Attempt = { checkoutId: string; clientSecret: string | null; giftCardOnly: boolean; revision: string }

type SessionUser = { name: string; email: string } | null

function useCheckoutPayload() {
  const s = useCart()
  return useCallback(
    (selections: Record<string, string>) => ({
      items: s.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      deliveryMethod: s.deliveryMethod,
      email: s.email,
      phone: s.phone,
      ...(s.deliveryMethod === "ship"
        ? {
            address: s.address,
            addressLine2: s.addressLine2,
            city: s.city,
            state: s.state,
            postalCode: s.postalCode,
          }
        : {}),
      notes: s.notes,
      ...(s.appliedOffer ? { couponCode: s.appliedOffer.code } : {}),
      ...(s.appliedGiftCard ? { giftCardCode: s.appliedGiftCard.code } : {}),
      selections,
    }),
    [s.items, s.deliveryMethod, s.email, s.phone, s.address, s.addressLine2, s.city, s.state, s.postalCode, s.notes, s.appliedOffer, s.appliedGiftCard],
  )
}

// ===========================================================================
// Address field with the provider-hook autocomplete. Suggestions only
// ever FILL the store's fields; the plain input always works (the
// hook answers [] when no provider is configured).
// ===========================================================================

function AddressField() {
  const s = useCart()
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([])
  const [open, setOpen] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const onChange = (value: string) => {
    s.patch({ address: value })
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(async () => {
      const list = await fetchAddressSuggestions(value)
      setSuggestions(list)
      setOpen(list.length > 0)
    }, 300)
  }

  const pick = (sg: AddressSuggestion) => {
    s.patch({ address: sg.street, city: sg.city, state: sg.state, postalCode: sg.postalCode })
    setOpen(false)
  }

  return (
    <div className="relative">
      <input
        value={s.address}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => suggestions.length > 0 && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="Street address"
        className={inputCls}
        autoComplete="street-address"
        aria-label="Street address"
      />
      {open && suggestions.length > 0 && (
        <div className="absolute inset-x-0 top-full z-20 rounded-b-lg border border-t-0 bg-white shadow-[0_8px_20px_rgba(0,0,0,0.06)]" style={{ borderColor: LINE }}>
          {suggestions.map((sg, i) => (
            <button
              key={`${sg.label}-${i}`}
              type="button"
              onClick={() => pick(sg)}
              className="block w-full border-t px-3.5 py-2.5 text-left text-[14px] text-[#17191c] first:border-t-0 hover:bg-[#f4faf7]"
              style={{ borderColor: LINE }}
            >
              <span className="mr-1.5 font-bold" style={{ color: TEAL }}>●</span>
              {sg.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ===========================================================================
// Express checkout strip — Stripe Express Checkout Element in DEFERRED
// mode (the research's gesture-safe pattern: details are collected
// first; the attempt + intent are created inside the confirm handler
// and confirmed against the server quote for the WALLET's address).
// Wallets ride the card rails — the method set is the owner's ruling:
// Apple Pay + Google Pay + Link on; PayPal, Klarna and Amazon Pay are
// NEVER offered (the attempt PaymentIntent is pinned to card + link
// server-side, and the PayPal custom method below the Payment Element
// stays gated off while the merchant account is restricted).
// Unavailability is SURFACED with its reason, never silently hidden.
// ===========================================================================

function ExpressStripInner({
  onConfirm,
  onCancel,
  onWallets,
}: {
  onConfirm: (event: any, stripe: any, elements: any) => Promise<void>
  onCancel: () => void
  onWallets: (available: Record<string, boolean> | null) => void
}) {
  const stripe = useStripe()
  const elements = useElements()
  return (
    <ExpressCheckoutElement
      options={{
        buttonHeight: 48,
        paymentMethods: {
          applePay: "always",
          googlePay: "always",
          link: "auto",
          amazonPay: "never",
          klarna: "never",
        },
      }}
      onReady={({ availablePaymentMethods }) => {
        onWallets((availablePaymentMethods as Record<string, boolean> | undefined) ?? null)
      }}
      onConfirm={(event: any) => {
        void onConfirm(event, stripe, elements)
      }}
      onCancel={onCancel}
    />
  )
}

// ===========================================================================
// PayPal custom method. PayPal is NOT rendered through Stripe on
// this US account (Stripe's PayPal serves EU/UK businesses) — this
// is the business's OWN PayPal integration (lib/paypal.ts is the
// credential gate; /api/paypal/config reports whether it is live).
// Selecting PayPal POSTs the same checkout inputs + quote revision
// as the card attempt to /api/shop/checkout/paypal/create, which
// recomputes the quote server-side (a stale revision answers 409 +
// the fresh quote — adopted here, nothing starts against a
// superseded total), creates the order + the PayPal order, and
// returns the approval URL. PayPal is ALWAYS a full redirect: the
// shopper finishes on PayPal's site and lands back on our return
// route, which captures + verifies server-side before anything
// finalizes — the browser return is never proof of payment.
// The button is live only when the config says PayPal is enabled
// AND this checkout is ready (valid form, complete rated quote);
// otherwise it renders disabled WITH its reason — never a
// live-looking button that cannot complete.
// ===========================================================================

function PayPalCustomMethodSlot({
  quote,
  selections,
  previousCheckoutId,
  onStaleQuote,
  ready,
  blockedReason,
}: {
  quote: CheckoutQuote | null
  selections: Record<string, string>
  previousCheckoutId?: string | null
  onStaleQuote: (fresh: CheckoutQuote) => void
  ready: boolean
  blockedReason?: string
}) {
  const buildPayload = useCheckoutPayload()
  const [config, setConfig] = useState<PaypalPublicConfig | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    fetchPaypalConfig().then((c) => {
      if (alive) setConfig(c)
    })
    return () => {
      alive = false
    }
  }, [])

  const available = !!config?.enabled
  const live = available && ready && !!quote

  const start = async () => {
    if (!quote || busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch("/api/shop/checkout/paypal/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...buildPayload(selections),
          quoteRevision: quote.revision,
          previousCheckoutId: previousCheckoutId || undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.status === 409 && data?.quote) {
        // Stale — adopt the fresh quote; this slot re-renders on it.
        onStaleQuote(data.quote as CheckoutQuote)
        setBusy(false)
        return
      }
      if (!res.ok || !data?.approveUrl) {
        setError(data?.error || "PayPal couldn't start — you have not been charged. Try again or use a card.")
        setBusy(false)
        return
      }
      window.location.assign(String(data.approveUrl))
    } catch {
      setError("PayPal couldn't start — you have not been charged. Try again or use a card.")
      setBusy(false)
    }
  }

  if (!live) {
    const reason = !available
      ? config === null
        ? "Checking PayPal availability…"
        : "PayPal isn't available yet — card and wallet checkout above work as usual."
      : blockedReason || "Add your details above — PayPal starts from the same totals."
    return (
      <div data-paypal-custom-method-slot>
        <button
          type="button"
          disabled
          aria-disabled="true"
          className="mt-3 h-12 w-full cursor-not-allowed rounded-lg border-none bg-[#ffc439] text-[16px] font-extrabold italic text-[#003087] opacity-50"
        >
          PayPal
        </button>
        <p className="mt-2 text-center text-[12px] text-[#6b7280]">{reason}</p>
      </div>
    )
  }

  return (
    <div data-paypal-custom-method-slot>
      <button
        type="button"
        onClick={() => void start()}
        disabled={busy}
        className="mt-3 h-12 w-full rounded-lg border-none bg-[#ffc439] text-[16px] font-extrabold italic text-[#003087] transition-opacity disabled:cursor-wait disabled:opacity-60"
      >
        {busy ? "Taking you to PayPal…" : "PayPal"}
      </button>
      <p className="mt-2 text-center text-[12px] text-[#6b7280]">
        You&apos;ll finish on PayPal&apos;s site and come right back here — same order, same total{" "}
        {formatCents(quote.dueCents)}. Your order is confirmed by our server when PayPal confirms the payment.
      </p>
      {error && (
        <p className="mt-2 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700">
          <WarningCircle size={16} className="mt-0.5 shrink-0" /> {error}
        </p>
      )}
    </div>
  )
}

// ===========================================================================
// Payment section inner — mounted inside <Elements> with the
// attempt's client secret. Confirm flow (research §7): validate →
// re-verify the quote revision against the server (idempotent
// attempt retrieve; a 409 means the total moved — adopt the fresh
// quote and STOP, nothing confirms against a stale total) →
// confirmPayment redirect:'if_required' with the canonical return
// route. A browser-side "succeeded" is never treated as proof: the
// shopper lands on the return page, which re-reads state server-side.
// ===========================================================================

function PaymentInner({
  quote,
  attempt,
  selections,
  onStaleQuote,
  onFlowState,
}: {
  quote: CheckoutQuote
  attempt: Attempt
  selections: Record<string, string>
  onStaleQuote: (fresh: CheckoutQuote) => void
  onFlowState: (state: CheckoutState, message?: string) => void
}) {
  const stripe = useStripe()
  const elements = useElements()
  const s = useCart()
  const router = useRouter()
  const buildPayload = useCheckoutPayload()
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const pay = async () => {
    if (!stripe || !elements || submitting) return
    setSubmitting(true)
    setError(null)
    onFlowState("confirming")
    try {
      const { error: submitError } = await elements.submit()
      if (submitError) {
        setError(submitError.message || "Check your payment details and try again.")
        onFlowState("collecting")
        return
      }
      // Revision re-verification, just before money moves.
      const verifyRes = await fetch("/api/shop/checkout/attempt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...buildPayload(selections), quoteRevision: quote.revision, previousCheckoutId: attempt.checkoutId }),
      })
      const verifyData = await verifyRes.json().catch(() => ({}))
      if (verifyRes.status === 409 && verifyData?.quote) {
        onStaleQuote(verifyData.quote as CheckoutQuote)
        onFlowState("collecting", "Your total was updated — review it, then pay.")
        return
      }
      if (!verifyRes.ok || verifyData?.checkoutId !== attempt.checkoutId) {
        setError(verifyData?.error || "We couldn't verify your total — please try again.")
        onFlowState("sync_failed")
        return
      }

      const { error: confirmError, paymentIntent } = await stripe.confirmPayment({
        elements,
        clientSecret: attempt.clientSecret as string,
        confirmParams: {
          return_url: `${window.location.origin}/shop/checkout/return`,
          ...(s.deliveryMethod === "ship"
            ? {
                shipping: {
                  name: `${s.firstName} ${s.lastName}`.trim(),
                  phone: s.phone || undefined,
                  address: {
                    line1: s.address,
                    line2: s.addressLine2 || undefined,
                    city: s.city,
                    state: s.state,
                    postal_code: s.postalCode,
                    country: "US",
                  },
                },
              }
            : {}),
        },
        redirect: "if_required",
      })
      if (confirmError) {
        setError(confirmError.message || "Your payment wasn't completed. You have not been charged.")
        onFlowState("sync_failed")
        return
      }
      if (paymentIntent) {
        const state = stateFromPaymentIntentStatus(paymentIntent.status, { attempted: true })
        if (state === "paid" || state === "pending_resolution") {
          // Not proof — the return page re-reads the payment server-side.
          router.push(`/shop/checkout/return?payment_intent=${encodeURIComponent(paymentIntent.id)}`)
          return
        }
        if (state === "awaiting_authentication") {
          onFlowState("awaiting_authentication", "Your bank needs one more step — follow the prompt to finish.")
          return
        }
        setError("Your payment wasn't completed. You have not been charged — check the details and try again.")
        onFlowState("sync_failed")
      }
    } catch (e: any) {
      setError(e?.message || "Something went wrong — you have not been charged.")
      onFlowState("sync_failed")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div>
      <div className="overflow-hidden rounded-[10px] border border-[#cfd4cf]">
        <div className="p-4">
          <PaymentElement
            options={{
              layout: "tabs",
              defaultValues: {
                billingDetails: {
                  email: s.email || undefined,
                  name: `${s.firstName} ${s.lastName}`.trim() || undefined,
                  address: { country: "US" },
                },
              },
            }}
          />
        </div>
      </div>

      <PayPalCustomMethodSlot
        quote={quote}
        selections={selections}
        previousCheckoutId={attempt.checkoutId}
        onStaleQuote={onStaleQuote}
        ready
      />

      {error && (
        <p className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700">
          <WarningCircle size={16} className="mt-0.5 shrink-0" /> {error}
        </p>
      )}

      <button
        type="button"
        onClick={() => void pay()}
        disabled={submitting || !stripe || !elements}
        className="mt-[18px] h-14 w-full rounded-lg border border-border bg-white text-[16px] font-bold tracking-[0.05em] text-brand-teal transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
      >
        {submitting ? "PROCESSING…" : `PAY ${formatCents(quote.dueCents)}`}
      </button>
      <p className="mt-2.5 text-center text-[12px] text-[#6b7280]">
        🐾 By paying you agree to our terms &amp; privacy policy. A receipt and tracking updates go to {s.email || "your email"}.
      </p>
    </div>
  )
}

// ===========================================================================
// Summary rail — server quote numbers only (store values until the
// first quote lands). The Estimated tax line ALWAYS renders.
// ===========================================================================

function SummaryRail({ quote, quoteBusy }: { quote: CheckoutQuote | null; quoteBusy: boolean }) {
  const s = useCart()
  const itemCount = s.items.reduce((n, i) => n + i.quantity, 0)
  const groupByKey = new Map((quote?.groups || []).map((g) => [g.groupKey, g]))
  const storeSubtotal = s.items.reduce((sum, i) => sum + (parsePriceToCents(i.price) || 0) * i.quantity, 0)

  const selectedServices = (quote?.groups || [])
    .map((g) => g.options.find((o) => o.rateKey === g.selectedRateKey))
    .filter(Boolean)
  const shippingLabel =
    s.deliveryMethod === "pickup"
      ? "Pickup in salon"
      : selectedServices.length > 0
        ? `Shipping — ${selectedServices.map((o) => TIER_LABEL[o!.tier] || o!.service).join(" + ")}`
        : "Shipping"

  return (
    <aside className="h-fit rounded-xl p-[22px]" style={{ background: SAGE }}>
      <h2 className="mb-3.5 text-[16px] font-bold text-[#17191c]">
        Your bag · {itemCount} item{itemCount === 1 ? "" : "s"}
      </h2>

      <div className="space-y-3.5">
        {(quote?.lines || []).length > 0
          ? quote!.lines.map((l) => {
              const g = groupByKey.get(l.groupKey)
              return (
                <div key={l.productId} className="flex gap-3 border-b pb-3.5" style={{ borderColor: "#dde3dd" }}>
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#e8e8e8]">
                    {l.image ? (
                      <img src={l.image} alt="" className="h-full w-full object-contain" />
                    ) : (
                      <PawPrint size={20} className="text-[#6b7280]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold leading-[1.35] text-[#17191c]">{l.name}</p>
                    <p className="mt-0.5 text-[12px] text-[#6b7280]">
                      Qty {l.quantity} · {formatCents(l.unitCents)} each
                      {g ? (
                        <>
                          <br />
                          Sold by <b className="text-[#17191c]">{g.sellerName}</b>
                          {g.origin ? <> · Ships from {g.origin.city}, {g.origin.state}</> : null}
                        </>
                      ) : null}
                    </p>
                  </div>
                  <p className="ml-auto whitespace-nowrap text-[14px] font-bold text-[#17191c]">{formatCents(l.lineTotalCents)}</p>
                </div>
              )
            })
          : s.items.map((i) => (
              <div key={i.productId} className="flex gap-3 border-b pb-3.5" style={{ borderColor: "#dde3dd" }}>
                <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#e8e8e8]">
                  {i.image ? <img src={i.image} alt="" className="h-full w-full object-contain" /> : <PawPrint size={20} className="text-[#6b7280]" />}
                </div>
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold leading-[1.35] text-[#17191c]">{i.name}</p>
                  <p className="mt-0.5 text-[12px] text-[#6b7280]">Qty {i.quantity}</p>
                </div>
                <p className="ml-auto whitespace-nowrap text-[14px] font-bold text-[#17191c]">
                  {formatCents((parsePriceToCents(i.price) || 0) * i.quantity)}
                </p>
              </div>
            ))}
      </div>

      <div className="mt-3.5 text-[14px]">
        <div className="flex justify-between py-[5px]">
          <span className="text-[#3c4147]">Subtotal</span>
          <span>{formatCents(quote ? quote.subtotalCents : storeSubtotal)}</span>
        </div>
        {quote && quote.discountCents > 0 && (
          <div className="flex justify-between py-[5px]">
            <span className="text-[#3c4147]">Promo{quote.discount?.code ? ` ${quote.discount.code}` : ""}</span>
            <span className="font-semibold" style={{ color: TEAL }}>−{formatCents(quote.discountCents)}</span>
          </div>
        )}
        {quote && quote.giftCardAppliedCents > 0 && (
          <div className="flex justify-between py-[5px]">
            <span className="text-[#3c4147]">Gift card{quote.giftCard ? ` (··${quote.giftCard.last4})` : ""}</span>
            <span className="font-semibold" style={{ color: TEAL }}>−{formatCents(quote.giftCardAppliedCents)}</span>
          </div>
        )}
        <div className="flex justify-between py-[5px]">
          <span className="text-[#3c4147]">{shippingLabel}</span>
          <span>
            {quote
              ? s.deliveryMethod === "ship" && !quote.shippingComplete
                ? // Unrated is NOT $0.00: until the rated quote lands,
                  // the line says so — a $0.00 here would read as free
                  // shipping the quote never promised.
                  quoteBusy
                  ? "Rating…"
                  : "Not rated yet — add your ZIP"
                : quote.shippingWaivedByClub
                  ? "Covered by Free Shipping Club"
                  : formatCents(quote.shippingCents)
              : quoteBusy
                ? "Rating…"
                : "—"}
          </span>
        </div>
        <div className="flex justify-between py-[5px]">
          <span className="text-[#3c4147]">Estimated tax</span>
          <span>
            {quote
              ? quote.taxCents != null
                ? `${formatCents(quote.taxCents)} `
                : "Calculated once your address is in"
              : "—"}
            {quote && quote.taxCents != null && quote.taxBehavior === "inclusive" && <span className="text-[11px] text-[#6b7280]">(included in prices)</span>}
          </span>
        </div>
        <div className="mt-2 flex justify-between border-t pt-3 text-[17px] font-extrabold" style={{ borderColor: "#cfd6cf" }}>
          <span>Total</span>
          <span>{quote ? formatCents(quote.totalCents) : formatCents(storeSubtotal)}</span>
        </div>
        {quote && quote.giftCardAppliedCents > 0 && (
          <div className="flex justify-between py-[5px] text-[14px]">
            <span className="text-[#3c4147]">Due at payment</span>
            <span className="font-bold">{formatCents(quote.dueCents)}</span>
          </div>
        )}
      </div>
      <p className="mt-2 text-[12px] text-[#6b7280]">
        Tax is calculated for your delivery address and shown here before you pay — the amount charged is the amount on this page.
      </p>
      {quoteBusy && <p className="mt-2 text-[12px] text-[#6b7280]">Updating your quote…</p>}
    </aside>
  )
}

// ===========================================================================
// The page
// ===========================================================================

export function CustomCheckout() {
  const s = useCart()
  const router = useRouter()
  const stripePromise = useMemo(() => getStripePromise(), [])
  const buildPayload = useCheckoutPayload()

  const [sessionUser, setSessionUser] = useState<SessionUser>(null)
  const [quote, setQuote] = useState<CheckoutQuote | null>(null)
  const [quoteBusy, setQuoteBusy] = useState(false)
  const [quoteError, setQuoteError] = useState<string | null>(null)
  const [selections, setSelections] = useState<Record<string, string>>({})
  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [attemptBusy, setAttemptBusy] = useState(false)
  const [attemptError, setAttemptError] = useState<string | null>(null)
  const [flowState, setFlowState] = useState<CheckoutState>("collecting")
  const [flowNote, setFlowNote] = useState<string | null>(null)
  const [walletAvailable, setWalletAvailable] = useState<Record<string, boolean> | null>(null)
  const [completingGiftCard, setCompletingGiftCard] = useState(false)
  const attemptRevisionRef = useRef<string | null>(null)
  const beganRef = useRef(false)

  // -- Sign-in only pre-fills (empty fields only). Guests check out.
  useEffect(() => {
    let alive = true
    fetch("/api/auth/portal-session", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return
        const u = d?.user || null
        setSessionUser(u ? { name: String(u.name || ""), email: String(u.email || "") } : null)
        if (!u) return
        const cur = useCart.getState()
        const parts = String(u.name || "").split(/\s+/).filter(Boolean)
        const prefill: { firstName?: string; lastName?: string; email?: string } = {}
        if (!cur.email.trim() && u.email) prefill.email = String(u.email)
        if (!cur.firstName.trim() && parts[0]) prefill.firstName = parts[0]
        if (!cur.lastName.trim() && parts.length > 1) prefill.lastName = parts.slice(1).join(" ")
        if (Object.keys(prefill).length > 0) useCart.getState().patch(prefill)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  // -- GA4 begin_checkout, once.
  useEffect(() => {
    if (beganRef.current || s.items.length === 0) return
    beganRef.current = true
    track.beginCheckout(
      s.items.map((i) => ({
        item_id: i.productId,
        item_name: i.name,
        item_category: i.category ?? undefined,
        price: priceToDollars(i.price),
        quantity: i.quantity,
      })),
      "shop",
    )
  }, [s.items])

  // -- The form's validity — ONE definition: these predicates decide
  //    both what the fields show and whether the flow advances (no
  //    disabled-with-valid-data stalls, no enabled-with-invalid).
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email.trim())
  const contactOk = !!s.firstName.trim() && !!s.lastName.trim() && emailOk && s.phone.trim().length >= 7
  const addressOk =
    !!s.address.trim() && !!s.city.trim() && !!s.state.trim() && s.postalCode.trim().length >= 5
  const deliveryOk = s.deliveryMethod === "pickup" ? true : addressOk
  const allValid = s.items.length > 0 && contactOk && deliveryOk

  // -- Live quote: any quote input changing re-quotes (debounced).
  const payload = buildPayload(selections)
  const payloadKey = JSON.stringify(payload)
  useEffect(() => {
    if (s.items.length === 0) return
    setQuoteBusy(true)
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/shop/checkout/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: payload.items,
            deliveryMethod: payload.deliveryMethod,
            email: payload.email,
            address:
              payload.deliveryMethod === "ship"
                ? {
                    address: (payload as any).address || "",
                    addressLine2: (payload as any).addressLine2 || "",
                    city: (payload as any).city || "",
                    state: (payload as any).state || "",
                    postalCode: (payload as any).postalCode || "",
                  }
                : null,
            couponCode: (payload as any).couponCode || null,
            giftCardCode: (payload as any).giftCardCode || null,
            selections,
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          setQuoteError(data?.error || "We couldn't quote this order — please try again.")
          return
        }
        setQuoteError(null)
        setQuote(data.quote as CheckoutQuote)
      } catch {
        setQuoteError("We couldn't quote this order — please try again.")
      } finally {
        setQuoteBusy(false)
      }
    }, 450)
    return () => clearTimeout(t)
    // payloadKey captures every quote input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payloadKey])

  // -- Attempt init: once the form is valid and the quote is
  //    complete, create (or idempotently retrieve) the payment
  //    attempt locked to the quote revision.
  useEffect(() => {
    if (!allValid || !quote) return
    if (quote.discountRefusal || quote.giftCardRefusal || !quote.shippingComplete) return
    if (attemptRevisionRef.current === quote.revision) return
    let alive = true
    setAttemptBusy(true)
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/shop/checkout/attempt", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...buildPayload(selections),
            quoteRevision: quote.revision,
            previousCheckoutId: attempt?.checkoutId || undefined,
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (!alive) return
        if (res.status === 409 && data?.quote) {
          // Stale — adopt the fresh quote; this effect re-runs on it.
          attemptRevisionRef.current = null
          setQuote(data.quote as CheckoutQuote)
          return
        }
        if (!res.ok) {
          setAttemptError(data?.error || "We couldn't prepare your payment — please try again.")
          return
        }
        setAttemptError(null)
        attemptRevisionRef.current = (data.quote as CheckoutQuote).revision
        setAttempt({
          checkoutId: data.checkoutId,
          clientSecret: data.clientSecret,
          giftCardOnly: !!data.giftCardOnly,
          revision: (data.quote as CheckoutQuote).revision,
        })
        if (data.state === "paid") {
          router.push(`/shop/checkout/return?order_id=${encodeURIComponent(data.checkoutId)}`)
        }
      } catch {
        if (alive) setAttemptError("We couldn't prepare your payment — please try again.")
      } finally {
        if (alive) setAttemptBusy(false)
      }
    }, 600)
    return () => {
      alive = false
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allValid, quote?.revision])

  const attemptStale = !!attempt && !!quote && attempt.revision !== quote.revision

  // -- Express (wallet) confirm: wallet details become the store's
  //    truth, then the attempt is created for THOSE details and
  //    confirmed — the deferred-intent pattern.
  const handleExpressConfirm = useCallback(
    async (event: any, stripe: any, elements: any) => {
      if (!stripe || !elements) return
      setFlowState("confirming")
      setFlowNote(null)
      try {
        const bd = event?.billingDetails || {}
        const sa = event?.shippingAddress || {}
        const nameParts = String(bd.name || "").split(/\s+/).filter(Boolean)
        const walletAddress = sa?.address
          ? {
              address: sa.address.line1 || "",
              addressLine2: sa.address.line2 || "",
              city: sa.address.city || "",
              state: sa.address.state || "",
              postalCode: sa.address.postal_code || "",
            }
          : null
        // ONE state store: the wallet's data is written into the same
        // store the form + rail read.
        useCart.getState().patch({
          ...(nameParts[0] ? { firstName: nameParts[0] } : {}),
          ...(nameParts.length > 1 ? { lastName: nameParts.slice(1).join(" ") } : {}),
          ...(bd.email ? { email: bd.email } : {}),
          ...(bd.phone ? { phone: bd.phone } : {}),
          ...(walletAddress
            ? {
                address: walletAddress.address,
                addressLine2: walletAddress.addressLine2,
                city: walletAddress.city,
                state: walletAddress.state,
                postalCode: walletAddress.postalCode,
                deliveryMethod: "ship" as const,
              }
            : {}),
        })
        const st = useCart.getState()
        const attemptBody = {
          items: st.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          deliveryMethod: "ship",
          email: st.email,
          phone: st.phone,
          address: st.address,
          addressLine2: st.addressLine2,
          city: st.city,
          state: st.state,
          postalCode: st.postalCode,
          notes: st.notes,
          ...(st.appliedOffer ? { couponCode: st.appliedOffer.code } : {}),
          ...(st.appliedGiftCard ? { giftCardCode: st.appliedGiftCard.code } : {}),
          selections,
        }
        // Quote for the wallet's address first (its ZIP rates the
        // shipping), then the attempt at that exact revision.
        const qRes = await fetch("/api/shop/checkout/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: attemptBody.items,
            deliveryMethod: "ship",
            email: attemptBody.email,
            address: {
              address: attemptBody.address,
              addressLine2: attemptBody.addressLine2,
              city: attemptBody.city,
              state: attemptBody.state,
              postalCode: attemptBody.postalCode,
            },
            couponCode: attemptBody.couponCode || null,
            giftCardCode: attemptBody.giftCardCode || null,
            selections,
          }),
        })
        const qData = await qRes.json().catch(() => ({}))
        if (!qRes.ok || !qData?.quote) throw new Error(qData?.error || "We couldn't quote your order.")
        const walletQuote = qData.quote as CheckoutQuote
        setQuote(walletQuote)

        const aRes = await fetch("/api/shop/checkout/attempt", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...attemptBody, quoteRevision: walletQuote.revision }),
        })
        const aData = await aRes.json().catch(() => ({}))
        if (!aRes.ok || !aData?.clientSecret) throw new Error(aData?.error || "We couldn't prepare your payment.")
        attemptRevisionRef.current = walletQuote.revision
        setAttempt({
          checkoutId: aData.checkoutId,
          clientSecret: aData.clientSecret,
          giftCardOnly: false,
          revision: walletQuote.revision,
        })

        const { error, paymentIntent } = await stripe.confirmPayment({
          elements,
          clientSecret: aData.clientSecret,
          confirmParams: {
            return_url: `${window.location.origin}/shop/checkout/return`,
            ...(walletAddress
              ? {
                  shipping: {
                    name: bd.name || `${st.firstName} ${st.lastName}`.trim(),
                    phone: bd.phone || undefined,
                    address: {
                      line1: walletAddress.address,
                      line2: walletAddress.addressLine2 || undefined,
                      city: walletAddress.city,
                      state: walletAddress.state,
                      postal_code: walletAddress.postalCode,
                      country: "US",
                    },
                  },
                }
              : {}),
          },
          redirect: "if_required",
        })
        if (error) {
          setFlowNote(error.message || "Your payment wasn't completed. You have not been charged.")
          setFlowState("sync_failed")
          return
        }
        if (paymentIntent) {
          const st8 = stateFromPaymentIntentStatus(paymentIntent.status, { attempted: true })
          if (st8 === "paid" || st8 === "pending_resolution") {
            router.push(`/shop/checkout/return?payment_intent=${encodeURIComponent(paymentIntent.id)}`)
            return
          }
          if (st8 === "awaiting_authentication") {
            setFlowState("awaiting_authentication")
            setFlowNote("Your bank needs one more step — follow the prompt to finish.")
            return
          }
          setFlowState("sync_failed")
          setFlowNote("Your payment wasn't completed. You have not been charged.")
        }
      } catch (e: any) {
        setFlowState("sync_failed")
        setFlowNote(e?.message || "Express checkout didn't complete — the full checkout below works as usual.")
      }
    },
    [router, selections],
  )

  // A 409 from any payment start (card verify, PayPal create) means
  // the total moved: drop the attempt and adopt the fresh quote —
  // the attempt effect re-runs on it. One definition, every method.
  const adoptFreshQuote = (fresh: CheckoutQuote) => {
    attemptRevisionRef.current = null
    setAttempt(null)
    setQuote(fresh)
  }

  const completeGiftCardOrder = async () => {
    if (!attempt || completingGiftCard) return
    setCompletingGiftCard(true)
    setFlowState("confirming")
    try {
      const res = await fetch("/api/shop/checkout/attempt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...buildPayload(selections), quoteRevision: quote?.revision, finalize: true }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setAttemptError(data?.error || "We couldn't complete your order — please try again.")
        setFlowState("sync_failed")
        return
      }
      if (data.state === "paid") {
        router.push(`/shop/checkout/return?order_id=${encodeURIComponent(data.checkoutId)}`)
        return
      }
      setAttemptError("We couldn't complete your order — please try again.")
      setFlowState("sync_failed")
    } catch {
      setAttemptError("We couldn't complete your order — please try again.")
      setFlowState("sync_failed")
    } finally {
      setCompletingGiftCard(false)
    }
  }

  if (s.items.length === 0) {
    return (
      <div className="mx-auto max-w-[1180px] px-6 py-16 text-center">
        <PawPrint size={40} className="mx-auto text-[#6b7280]" />
        <h1 className="mt-4 text-[28px] font-bold text-[#17191c]">Your bag is empty</h1>
        <p className="mt-2 text-[14px] text-[#6b7280]">Add a few pawfection favorites, then check out here — one page, no handoffs.</p>
        <a href="/shop" className="mt-6 inline-block rounded-lg border border-border bg-white px-6 py-3 text-[13px] font-bold tracking-[0.06em] text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5">
          CONTINUE SHOPPING
        </a>
      </div>
    )
  }

  const walletReasons: string[] = []
  if (walletAvailable && s.deliveryMethod === "ship") {
    if (!walletAvailable.applePay)
      walletReasons.push("Apple Pay — needs an Apple device and this domain registered with Apple (registration is in progress)")
    if (!walletAvailable.googlePay)
      walletReasons.push("Google Pay — needs a card saved to a Google account in a supported browser")
    if (!walletAvailable.link && !walletAvailable.applePay && !walletAvailable.googlePay)
      walletReasons.push("Link — no saved Link wallet in this browser")
  }
  const noWalletsAtAll =
    walletAvailable != null &&
    !walletAvailable.applePay &&
    !walletAvailable.googlePay &&
    !walletAvailable.link &&
    !walletAvailable.amazonPay &&
    !walletAvailable.klarna

  const expressAmount = quote ? quote.dueCents : s.items.reduce((sum, i) => sum + (parsePriceToCents(i.price) || 0) * i.quantity, 0)

  return (
    <div className="mx-auto max-w-[1180px] px-6 pb-16 pt-7">
      <p className="float-right flex items-center gap-1.5 text-[13px] text-[#6b7280]">
        <LockKey size={14} weight="fill" style={{ color: TEAL }} />
        <span>
          <b style={{ color: TEAL }}>Secure checkout</b> · Powered by Stripe — card details never touch our servers
        </span>
      </p>
      <h1 className="text-[28px] font-bold tracking-[-0.01em] text-[#17191c]">Checkout</h1>
      <p className="mt-1.5 text-[14px] text-[#6b7280]">One page. Your bag, delivery, and payment — nothing hands you off to another site.</p>

      <div className="mt-[26px] grid gap-9 lg:grid-cols-[1.55fr_1fr]">
        {/* LEFT — the flow */}
        <div>
          {/* Express checkout */}
          <section className={sectionCls} style={sectionStyle}>
            <h2 className={h2Cls}>Express checkout</h2>
            <p className={hintCls}>Wallets confirm on this page — no redirect away from All About Pawz.</p>
            {s.deliveryMethod === "pickup" ? (
              <p className="text-[13px] text-[#6b7280]">
                Express wallets are for shipped orders. For pickup, complete the form below — payment works the same.
              </p>
            ) : quote?.giftCardOnly ? (
              <p className="text-[13px] text-[#6b7280]">Your gift card covers this order — no wallet needed. Complete the order in the payment section below.</p>
            ) : stripePromise && expressAmount > 0 ? (
              <Elements
                key={quote?.revision || "pre-quote"}
                stripe={stripePromise}
                options={{ mode: "payment", amount: expressAmount, currency: "usd" }}
              >
                <ExpressStripInner
                  onConfirm={handleExpressConfirm}
                  onCancel={() => {
                    setFlowState("sheet_cancelled")
                    setFlowNote("Express checkout cancelled — nothing was charged, and your details below are unchanged.")
                  }}
                  onWallets={setWalletAvailable}
                />
              </Elements>
            ) : (
              <p className="text-[13px] text-[#6b7280]">Express wallets load with your quote.</p>
            )}
            {walletAvailable != null && s.deliveryMethod === "ship" && (
              <p className="mt-3 text-[12px] leading-relaxed text-[#6b7280]">
                {noWalletsAtAll
                  ? `No express wallet is available in this browser${walletReasons.length ? `: ${walletReasons.join("; ")}` : ""}. The full checkout below works as usual.`
                  : walletReasons.length > 0
                    ? `Not available here: ${walletReasons.join("; ")}.`
                    : null}
              </p>
            )}
            {flowState === "sheet_cancelled" && flowNote && (
              <p className="mt-3 rounded-lg border bg-[#f4faf7] px-3.5 py-2.5 text-[13px] text-[#17191c]" style={{ borderColor: LINE }}>
                {flowNote}
              </p>
            )}
            <div className="mb-0.5 mt-4 flex items-center gap-3 text-[12px] text-[#6b7280]">
              <span className="h-px flex-1" style={{ background: LINE }} />
              OR CONTINUE BELOW
              <span className="h-px flex-1" style={{ background: LINE }} />
            </div>
          </section>

          {/* Contact & delivery */}
          <section className={sectionCls} style={sectionStyle}>
            <h2 className={h2Cls}>Contact &amp; delivery</h2>
            <p className={hintCls}>
              Guest checkout works — sign-in only pre-fills. Start typing your address and pick it; the ZIP rates your shipping below.
            </p>
            {sessionUser && (
              <p className="mb-2 flex items-center gap-2 rounded-lg px-3.5 py-2.5 text-[13px] text-[#17191c]" style={{ background: SAGE }}>
                <Check size={14} weight="bold" style={{ color: TEAL }} />
                Signed in as <b>{sessionUser.name || sessionUser.email}</b>
                {sessionUser.name ? <span className="text-[#6b7280]">· {sessionUser.email}</span> : null}
                <span className="text-[#6b7280]">— your details carry through checkout.</span>
              </p>
            )}
            <div className="grid gap-x-3.5 sm:grid-cols-2">
              <div>
                <label className={labelCls} htmlFor="cc-first">First name</label>
                <input id="cc-first" value={s.firstName} onChange={(e) => s.patch({ firstName: e.target.value })} className={inputCls} autoComplete="given-name" />
              </div>
              <div>
                <label className={labelCls} htmlFor="cc-last">Last name</label>
                <input id="cc-last" value={s.lastName} onChange={(e) => s.patch({ lastName: e.target.value })} className={inputCls} autoComplete="family-name" />
              </div>
              <div>
                <label className={labelCls} htmlFor="cc-email">Email</label>
                <input id="cc-email" type="email" value={s.email} onChange={(e) => s.patch({ email: e.target.value })} className={inputCls} autoComplete="email" />
              </div>
              <div>
                <label className={labelCls} htmlFor="cc-phone">Phone</label>
                <input id="cc-phone" type="tel" value={s.phone} onChange={(e) => s.patch({ phone: e.target.value })} className={inputCls} autoComplete="tel" />
              </div>
            </div>

            {s.deliveryMethod === "ship" ? (
              <>
                <label className={labelCls} htmlFor="cc-street">Street address</label>
                <AddressField />
                <div className="grid gap-x-3.5 sm:grid-cols-[2fr_1fr_1fr]">
                  <div>
                    <label className={labelCls} htmlFor="cc-city">City</label>
                    <input id="cc-city" value={s.city} onChange={(e) => s.patch({ city: e.target.value })} className={inputCls} autoComplete="address-level2" />
                  </div>
                  <div>
                    <label className={labelCls} htmlFor="cc-state">State</label>
                    <input id="cc-state" value={s.state} onChange={(e) => s.patch({ state: e.target.value.toUpperCase() })} maxLength={2} className={`${inputCls} uppercase`} autoComplete="address-level1" />
                  </div>
                  <div>
                    <label className={labelCls} htmlFor="cc-zip">ZIP code</label>
                    <input id="cc-zip" value={s.postalCode} onChange={(e) => s.patch({ postalCode: e.target.value })} className={inputCls} inputMode="numeric" autoComplete="postal-code" />
                  </div>
                </div>
                <label className={labelCls} htmlFor="cc-line2">Apt, suite, unit (optional)</label>
                <input id="cc-line2" value={s.addressLine2} onChange={(e) => s.patch({ addressLine2: e.target.value })} className={inputCls} autoComplete="address-line2" />
              </>
            ) : (
              <p className="mt-4 text-[13px] text-[#6b7280]">Pickup orders don&apos;t need a delivery address — we&apos;ll email when your order is bagged.</p>
            )}
            <label className={labelCls} htmlFor="cc-notes">Order notes (optional)</label>
            <input id="cc-notes" value={s.notes} onChange={(e) => s.patch({ notes: e.target.value })} className={inputCls} placeholder="Anything we should know about your order…" />
          </section>

          {/* Shipping speed */}
          <section className={sectionCls} style={sectionStyle}>
            <h2 className={h2Cls}>Shipping speed</h2>
            <p className={hintCls}>
              {s.deliveryMethod === "ship"
                ? `Rated live for ZIP ${s.postalCode || "…"} from each seller's origin. Pick a speed — the total updates here, not later.`
                : "Choose how you'd like to get your order."}
            </p>
            <div className="mb-1 grid gap-3 sm:grid-cols-2">
              {(
                [
                  { value: "ship", icon: Truck, title: "Ship to me", body: "Rated carrier options below, per seller." },
                  { value: "pickup", icon: Storefront, title: "Pick up in salon", body: "Memphis salon — no shipping charge; we'll email when it's bagged." },
                ] as const
              ).map(({ value, icon: Icon, title, body }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => s.patch({ deliveryMethod: value })}
                  className="flex items-start gap-3 rounded-[10px] border-[1.5px] px-4 py-3.5 text-left transition-colors"
                  style={{
                    borderColor: s.deliveryMethod === value ? TEAL : LINE,
                    background: s.deliveryMethod === value ? "#f4faf7" : "#fff",
                  }}
                >
                  <Icon size={22} weight="fill" className="mt-0.5 shrink-0" style={{ color: TEAL }} />
                  <span>
                    <span className="block text-[14px] font-bold text-[#17191c]">{title}</span>
                    <span className="mt-0.5 block text-[12px] leading-relaxed text-[#6b7280]">{body}</span>
                  </span>
                  {s.deliveryMethod === value && <Check size={15} weight="bold" className="ml-auto shrink-0" style={{ color: TEAL }} />}
                </button>
              ))}
            </div>

            {s.deliveryMethod === "ship" ? (
              <>
                {(quote?.groups || []).map((g: QuoteGroup) => (
                  <div key={g.groupKey} className="mt-2">
                    {(quote?.groups || []).length > 1 && (
                      <p className="mt-3 text-[12px] font-bold uppercase tracking-[0.06em] text-[#6b7280]">
                        Sold by {g.sellerName}
                        {g.origin ? ` · Ships from ${g.origin.city}, ${g.origin.state}` : ""}
                      </p>
                    )}
                    {g.unavailable ? (
                      <p className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-800">
                        <WarningCircle size={16} className="mt-0.5 shrink-0" /> {g.unavailable}
                      </p>
                    ) : (
                      g.options.map((o) => {
                        const selected = (selections[g.groupKey] || g.selectedRateKey) === o.rateKey
                        return (
                          <label
                            key={o.rateKey}
                            className="relative mt-2.5 block cursor-pointer rounded-[10px] border-[1.5px] px-4 py-3.5"
                            style={{ borderColor: selected ? TEAL : LINE, background: selected ? "#f4faf7" : "#fff" }}
                          >
                            <input
                              type="radio"
                              name={`ship-${g.groupKey}`}
                              className="absolute opacity-0"
                              checked={selected}
                              onChange={() => setSelections((prev) => ({ ...prev, [g.groupKey]: o.rateKey }))}
                            />
                            <span className="flex items-baseline justify-between">
                              <span className="text-[15px] font-bold text-[#17191c]">
                                <span
                                  className="relative mr-2.5 inline-block h-4 w-4 rounded-full border-2 align-[-3px]"
                                  style={{ borderColor: TEAL }}
                                >
                                  {selected && <span className="absolute inset-[3px] rounded-full" style={{ background: TEAL }} />}
                                </span>
                                {TIER_LABEL[o.tier] || o.service}
                                <span className="ml-2 text-[12px] font-normal text-[#6b7280]">
                                  {o.provider} {o.service}
                                </span>
                              </span>
                              <span className="text-[15px] font-bold text-[#17191c]">
                                {quote?.shippingWaivedByClub ? (
                                  <>
                                    <span className="mr-1.5 font-normal text-[#6b7280] line-through">{formatCents(o.cents)}</span>
                                    $0.00
                                  </>
                                ) : (
                                  formatCents(o.cents)
                                )}
                              </span>
                            </span>
                            <span className="mt-0.5 block text-[13px] text-[#6b7280]">{o.etaLabel}</span>
                            <span className="mt-1 block text-[12px] text-[#6b7280]">
                              Ships from {g.origin?.city}, {g.origin?.state} · Sold by {g.sellerName}
                            </span>
                          </label>
                        )
                      })
                    )}
                  </div>
                ))}
                {!quote && (
                  <p className="mt-2.5 text-[13px] text-[#6b7280]">
                    {addressOk ? "Rating your shipping options…" : "Enter your delivery ZIP above and rated options appear here."}
                  </p>
                )}
                <p className="mt-3 text-[13px] text-[#6b7280]">
                  Prefer pickup? <b className="text-[#17191c]">Pick up in salon — Memphis</b> is available at no charge; we&apos;ll email when it&apos;s bagged.
                </p>
              </>
            ) : (
              <div className="mt-3 rounded-[10px] border px-4 py-3.5" style={{ borderColor: LINE, background: SAGE }}>
                <p className="text-[13.5px] font-bold text-[#17191c]">All About Pawz — Memphis Salon</p>
                <p className="mt-1 text-[12.5px] text-[#6b7280]">5515 Quince Rd, Memphis, TN 38119 · We&apos;ll email when your order is bagged and ready.</p>
              </div>
            )}
          </section>

          {/* Promo & gift card — quote inputs, above payment */}
          <section className={sectionCls} style={sectionStyle}>
            <h2 className={h2Cls}>Promo &amp; gift card</h2>
            <p className={hintCls}>Both apply to the quote on the right before you pay — not after.</p>
            <label className={labelCls}>Promo or offer code</label>
            <PromoField />
            <label className={labelCls}>Gift card code</label>
            <GiftCardField />
            {quote?.giftCardRefusal && <p className="mt-2 text-[12px] text-red-700">{quote.giftCardRefusal}</p>}
            {quote?.discountRefusal && (
              <p className="mt-2 text-[12px] text-red-700">
                {quote.discountRefusal}{" "}
                <button type="button" onClick={() => s.setOffer(null)} className="font-bold underline underline-offset-2">
                  Remove the offer
                </button>{" "}
                to continue without it.
              </p>
            )}
          </section>

          {/* Payment */}
          <section className={sectionCls} style={sectionStyle}>
            <h2 className={h2Cls}>Payment</h2>
            <p className={hintCls}>
              Rendered by Stripe Elements inside this page. Confirmation happens here; your order is finalized by our server when Stripe confirms — the receipt email follows.
            </p>

            {flowState === "sync_failed" && flowNote && (
              <p className="mb-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700">
                <WarningCircle size={16} className="mt-0.5 shrink-0" /> {flowNote}
              </p>
            )}
            {flowState === "awaiting_authentication" && flowNote && (
              <p className="mb-3 rounded-lg border bg-[#f4faf7] px-3.5 py-2.5 text-[13px] text-[#17191c]" style={{ borderColor: LINE }}>
                {flowNote}
              </p>
            )}
            {attemptError && (
              <p className="mb-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700">
                <WarningCircle size={16} className="mt-0.5 shrink-0" /> {attemptError}
              </p>
            )}
            {quoteError && (
              <p className="mb-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700">
                <WarningCircle size={16} className="mt-0.5 shrink-0" /> {quoteError}
              </p>
            )}

            {attempt?.giftCardOnly && quote ? (
              <div>
                <p className="rounded-lg px-3.5 py-3 text-[13.5px] text-[#17191c]" style={{ background: SAGE }}>
                  Your gift card covers this order in full — no payment method needed.
                </p>
                <PayPalCustomMethodSlot
                  quote={quote}
                  selections={selections}
                  previousCheckoutId={attempt?.checkoutId || undefined}
                  onStaleQuote={adoptFreshQuote}
                  ready={false}
                  blockedReason="Your gift card covers this order — no PayPal payment is due."
                />
                <button
                  type="button"
                  onClick={() => void completeGiftCardOrder()}
                  disabled={completingGiftCard}
                  className="mt-[18px] h-14 w-full rounded-lg border border-border bg-white text-[16px] font-bold tracking-[0.05em] text-brand-teal disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {completingGiftCard ? "COMPLETING…" : "COMPLETE ORDER — $0.00 DUE"}
                </button>
                <p className="mt-2.5 text-center text-[12px] text-[#6b7280]">
                  🐾 By completing your order you agree to our terms &amp; privacy policy. A receipt goes to {s.email || "your email"}.
                </p>
              </div>
            ) : attempt?.clientSecret && quote && stripePromise ? (
              <div className={attemptStale ? "pointer-events-none opacity-50" : undefined}>
                <Elements
                  key={attempt.clientSecret}
                  stripe={stripePromise}
                  options={{
                    clientSecret: attempt.clientSecret,
                    appearance: { variables: { colorPrimary: TEAL, borderRadius: "8px" } },
                  }}
                >
                  <PaymentInner
                    quote={quote}
                    attempt={attempt}
                    selections={selections}
                    onStaleQuote={(fresh) => {
                      attemptRevisionRef.current = null
                      setAttempt(null)
                      setQuote(fresh)
                    }}
                    onFlowState={(state, message) => {
                      setFlowState(state)
                      setFlowNote(message ?? null)
                    }}
                  />
                </Elements>
                {attemptStale && <p className="mt-2 text-[13px] text-[#6b7280]">Your details changed — refreshing your secure payment…</p>}
              </div>
            ) : (
              <div>
                <div className="rounded-[10px] border border-[#cfd4cf] px-4 py-5 text-[13.5px] text-[#6b7280]">
                  {!contactOk
                    ? "Add your name, email, and phone above — your secure payment form loads here."
                    : !deliveryOk
                      ? "Add your delivery address above — your secure payment form loads here."
                      : attemptBusy
                        ? "Preparing your secure payment…"
                        : quote && !quote.shippingComplete
                          ? "Shipping needs a rated option before payment — see the shipping section above."
                          : "Your secure payment form loads here in a moment."}
                </div>
                <PayPalCustomMethodSlot
                  quote={quote}
                  selections={selections}
                  previousCheckoutId={attempt?.checkoutId || undefined}
                  onStaleQuote={adoptFreshQuote}
                  ready={allValid && !!quote && quote.shippingComplete && !quote.giftCardOnly}
                  blockedReason={
                    !quote
                      ? "Your totals load here first — PayPal starts from the same quote."
                      : !allValid
                        ? "Add your contact and delivery details above — PayPal starts from the same totals."
                        : !quote.shippingComplete
                          ? "Shipping needs a rated option before PayPal can start."
                          : undefined
                  }
                />
                <button
                  type="button"
                  disabled
                  className="mt-[18px] h-14 w-full cursor-not-allowed rounded-lg border border-border bg-white text-[16px] font-bold tracking-[0.05em] text-brand-teal opacity-50"
                >
                  {quote ? `PAY ${formatCents(quote.dueCents)}` : "PAY"}
                </button>
              </div>
            )}
          </section>
        </div>

        {/* RIGHT — summary rail */}
        <SummaryRail quote={quote} quoteBusy={quoteBusy} />
      </div>
    </div>
  )
}
