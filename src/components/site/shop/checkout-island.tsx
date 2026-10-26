"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Check, ArrowLeft, ArrowRight, ShoppingBag, Plus, Minus, X, Trash, Truck, Storefront, LockKey, PawPrint, CreditCard } from "@phosphor-icons/react"
import { useCart, parsePriceToCents, formatCents } from "@/lib/wizard/cart-store"
import { PromoField, useOfferQuote } from "@/components/site/shop/promo-field"
import { EstimatedTaxRow, useIncludedTaxEstimate } from "@/components/site/shop/tax-estimate"
import { track, priceToDollars, identifyViewer, affiliateCodeFromUrl } from "@/lib/analytics"

// ---------------------------------------------------------------------------
// CheckoutIsland — the shop checkout flow, mounted on the SSR shop page.
//
// Flow (mirrors the booking wizard):
//   Catalog → BAG (step 1) → CONTACT (step 2) → SHIPPING/PICKUP (step 3)
//   → REVIEW & PAY (step 4) → Stripe Checkout redirect → success screen.
//
// Activation is URL-driven (the bag page hands off with ?checkout=1; Stripe
// returns with ?checkout=success|cancel), so the SSR product grid stays the
// default view and the wizard takes over only when a checkout is in flight.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// GiftCardField — attach a gift card as a tender (§2.7). The balance is
// quoted by /api/gift-cards/balance for display; the attached code rides
// the checkout POST and is re-validated + debited server-side, so this
// field can never spend a card by itself.
// ---------------------------------------------------------------------------
export function GiftCardField() {
  const s = useCart()
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const applied = s.appliedGiftCard

  if (applied) {
    return (
      <div className="flex items-center justify-between border border-neutral-200/20 bg-white-deep px-3 py-2 text-[12px]">
        <span className="text-ink">
          Gift card ··{applied.last4} attached — balance {formatCents(applied.balanceCents)}
        </span>
        <button
          type="button"
          onClick={() => s.setGiftCard(null)}
          className="font-bold text-ink underline underline-offset-2"
        >
          Remove
        </button>
      </div>
    )
  }

  const apply = async () => {
    const value = code.trim()
    if (!value) {
      setNote("Enter a gift card code first.")
      return
    }
    setBusy(true)
    setNote(null)
    try {
      const res = await fetch("/api/gift-cards/balance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: value }),
      })
      const data = await res.json().catch(() => ({}))
      if (!data.ok) throw new Error(data.error || "That gift card couldn't be applied.")
      s.setGiftCard({ code: value, balanceCents: data.balanceCents, last4: data.last4 })
    } catch (e: any) {
      setNote(e?.message || "That gift card couldn't be applied.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-1.5">
      <div className="flex gap-2">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Gift card code"
          aria-label="Gift card code"
          className="h-9 flex-1 border border-neutral-200/30 bg-white-deep px-3 text-[12.5px] text-ink placeholder:text-ink-soft/70"
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => void apply()}
          className="h-9 border border-border bg-white px-4 text-[11px] font-bold uppercase tracking-wide text-brand-teal transition hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-40"
        >
          {busy ? "Checking…" : "Apply"}
        </button>
      </div>
      {note && <p className="text-[11px] text-red-700">{note}</p>}
    </div>
  )
}

export function CheckoutIsland() {
  const s = useCart()
  // Activation is URL-driven and derived during render (no effect state):
  // the bag page hands off with ?checkout=1; Stripe returns with
  // ?checkout=success|cancel. The wizard takes over only when in flight.
  const searchParams = useSearchParams()
  const checkoutParam = searchParams.get("checkout")
  const [view, setView] = useState<"catalog" | "checkout" | "success">(
    // ?checkout=1 no longer enters the island wizard: shop checkout
    // lives on /checkout (embedded Stripe Elements — the hosted
    // session wizard below is retired for shop entry; see the mount
    // effect). The island still renders ?checkout=success returns for
    // the session-based flows that land back here.
    checkoutParam === "success" ? "success" : "catalog",
  )
  const [notice, setNotice] = useState<string | null>(
    checkoutParam === "cancel"
      ? "Checkout cancelled — your bag is saved whenever you're ready."
      : null,
  )
  const [verify, setVerify] = useState<"checking" | "paid" | "pending" | null>(
    checkoutParam === "success" ? (searchParams.get("session_id") ? "checking" : "paid") : null,
  )

  // GA4 purchase — fires once on the Stripe success return, with the bag
  // contents still in localStorage (the reset only happens when the visitor
  // clicks CONTINUE SHOPPING) and the Stripe session id as transaction_id.
  const purchaseSent = useRef(false)
  useEffect(() => {
    if (purchaseSent.current || view !== "success") return
    purchaseSent.current = true
    const sessionId = searchParams.get("session_id")
    track.purchase(
      sessionId || `shop-${Date.now()}`,
      s.items.map((i) => ({
        item_id: i.productId,
        item_name: i.name,
        item_category: i.category ?? undefined,
        price: priceToDollars(i.price),
        quantity: i.quantity,
      })),
      undefined,
      affiliateCodeFromUrl(),
    )
    // Stitch the funnel identity in PostHog — the same email the
    // server-side captures use as distinct_id.
    identifyViewer(s.email)
  }, [view, searchParams, s.items])

  // GA4 begin_checkout — fires when the checkout wizard is entered.
  const checkoutStarted = useRef(false)
  useEffect(() => {
    if (checkoutStarted.current || view !== "checkout" || s.items.length === 0) return
    checkoutStarted.current = true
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
  }, [view, s.items])

  // Side effects only: verify payment with Stripe + scrub the URL so a
  // refresh doesn't re-trigger the flow.
  useEffect(() => {
    if (typeof window === "undefined" || !checkoutParam) return
    if (checkoutParam === "success") {
      s.patch({ step: 0 })
      const sessionId = searchParams.get("session_id")
      if (sessionId) {
        fetch(`/api/shop/verify?session_id=${encodeURIComponent(sessionId)}`)
          .then((r) => r.json())
          .then((d) => setVerify(d.paid ? "paid" : "pending"))
          .catch(() => setVerify("pending"))
      }
    } else if (checkoutParam === "1") {
      // Shop checkout entry goes to the canonical /checkout page
      // (quote-pinned PaymentIntent + Stripe Elements, in-page). The
      // bag rides the shared cart store, so nothing is lost in the
      // hop. This island's own pay step POSTed /api/shop/checkout and
      // redirected to the Stripe-HOSTED page — that path is closed
      // for the shop flow.
      window.location.replace("/checkout")
      return
    }
    window.history.replaceState({}, "", "/shop")
    // Activation params are read once on mount.
     
  }, [])

  if (view === "success") {
    return (
      <div className="border border-neutral-200/30 bg-card p-10 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#0A0A0A]">
          <Check size={32} weight="bold" className="text-white" />
        </div>
        <h2 className="mt-4 font-display text-[28px] text-ink">Order Received</h2>
        <p className="script mt-2 text-[24px]">From Pawz to PAWfection</p>
        <p className="mx-auto mt-4 max-w-md text-[13px] leading-relaxed text-ink-soft">
          {verify === "paid"
            ? "Thank you — your payment was received and your order is confirmed. A receipt email is on its way."
            : verify === "checking"
              ? "Confirming your payment with Stripe…"
              : "We've received your order and are confirming your payment. You'll get a receipt by email shortly."}
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <a href="/shop" className="inline-flex items-center justify-center rounded-md border border-border bg-white px-5 py-2.5 text-[12px] font-bold tracking-[0.12em] text-brand-teal uppercase transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5" onClick={() => { s.reset(); setView("catalog") }}>CONTINUE SHOPPING</a>
          <a href="/book" className="btn-ghost">BOOK A GROOM</a>
        </div>
      </div>
    )
  }

  if (view === "checkout") {
    return (
      <div>
        {notice && (
          <p className="mb-4 border border-neutral-200/30 bg-white-deep px-4 py-2 text-[12px] text-[#0A0A0A]">{notice}</p>
        )}
        <CheckoutWizard onExit={() => { s.setStep(0); setView("catalog") }} />
      </div>
    )
  }

  return notice ? (
    <p className="mb-4 border border-neutral-200/30 bg-white-deep px-4 py-2 text-[12px] text-[#0A0A0A]">{notice}</p>
  ) : null
}

// Who is checking out, straight from /api/auth/portal-session (the cookie
// is the authority — the client never decides who it is).
type SessionUser = { name: string; email: string } | null

// The customer door URL for the shop checkout gate. The door round-trips
// ?redirect= (validated server-side in /api/auth/login), and the bag lives in
// localStorage — so the customer lands back on their bag, exactly as they
// left it, now signed in.
const CHECKOUT_LOGIN_URL = "/access-customer?redirect=/shop/bag"

// ===========================================================================
// Checkout wizard — 4 steps, same chrome as the booking wizard
// ===========================================================================

function CheckoutWizard({ onExit }: { onExit: () => void }) {
  const s = useCart()
  const router = useRouter()
  const [submitting, setSubmitting] = useState(false)
  const [redirecting, setRedirecting] = useState(false)
  const [apiError, setApiError] = useState<string | null>(null)
  const [sessionUser, setSessionUser] = useState<SessionUser>(null)

  // -----------------------------------------------------------------------
  // AUTH GATE (owner ruling: "clicking Shop should automatically know who
  // they are and log them in or present them with their login page").
  // Fired once when the checkout wizard is entered — from the bag page's
  // PROCEED TO CHECKOUT or a direct /shop?checkout=1 URL:
  //   • signed IN  → the contact step prefills the EMPTY name/email fields
  //                  (still editable) and shows a "Signed in as …" chip.
  //   • signed OUT → no anonymous checkout: present the login page. The bag
  //                  persists in localStorage, so nothing is lost — the
  //                  customer returns through /shop/bag and picks up where
  //                  they left off, signed in. The server route answers
  //                  401 regardless, so this gate is UX, not security.
  // -----------------------------------------------------------------------
  useEffect(() => {
    let alive = true
    fetch("/api/auth/portal-session", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return
        const u = d?.user || null
        setSessionUser(u ? { name: String(u.name || ""), email: String(u.email || "") } : null)
        if (!u) {
          router.replace(CHECKOUT_LOGIN_URL)
          return
        }
        // Prefill EMPTY contact fields only — never overwrite what the
        // customer already typed (the bag store persists across visits).
        const cur = useCart.getState()
        const parts = String(u.name || "").split(/\s+/).filter(Boolean)
        const prefill: { firstName?: string; lastName?: string; email?: string } = {}
        if (!cur.email.trim() && u.email) prefill.email = String(u.email)
        if (!cur.firstName.trim() && parts[0]) prefill.firstName = parts[0]
        if (!cur.lastName.trim() && parts.length > 1) prefill.lastName = parts.slice(1).join(" ")
        if (Object.keys(prefill).length > 0) useCart.getState().patch(prefill)
      })
      .catch(() => {
        /* network hiccup: let them continue — the POST's 401 answer below
           still guards the order, and the submit handler routes it here */
      })
    return () => {
      alive = false
    }
  }, [router])

  const subtotalCents = useMemo(
    () => s.items.reduce((sum, i) => sum + (parsePriceToCents(i.price) || 0) * i.quantity, 0),
    [s.items],
  )

  const stepLabels = ["Bag", "Contact", "Delivery", "Review"]

  const canNext = useMemo(() => {
    switch (s.step) {
      case 1: return s.items.length > 0
      case 2:
        return !!s.firstName.trim() && !!s.lastName.trim()
          && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email.trim())
          && s.phone.trim().length >= 7
      case 3:
        return s.deliveryMethod === "pickup"
          ? true
          : !!s.address.trim() && !!s.city.trim() && !!s.state.trim() && s.postalCode.trim().length >= 5
      case 4: return true
      default: return false
    }
  }, [s.step, s.items.length, s.firstName, s.lastName, s.email, s.phone,
      s.deliveryMethod, s.address, s.city, s.state, s.postalCode])

  const onContinue = async () => {
    setApiError(null)
    if (!canNext) return

    // GA4 add_shipping_info — fires when the delivery step is completed
    // (step 3 = Shipping / Pickup choice).
    if (s.step === 3) {
      track.addShippingInfo(
        s.items.map((i) => ({
          item_id: i.productId,
          item_name: i.name,
          item_category: i.category ?? undefined,
          price: priceToDollars(i.price),
          quantity: i.quantity,
        })),
        s.deliveryMethod,
      )
    }

    // No customer record is created here — checkout proceeds as a guest.
    // The salon-side (customers) record is only created by the booking
    // wizard or an admin walk-in; a product-only buyer exists solely in
    // Orders CRM (identified by the order's own email), and the Stripe
    // webhook enrolls the login after payment actually clears.

    s.setStep(s.step + 1)
  }

  // ----- Final submit → Stripe Checkout -----
  const submit = async () => {
    setApiError(null)
    setSubmitting(true)
    // GA4 add_payment_info — the visitor chose to pay; fired right before the
    // Stripe redirect.
    track.addPaymentInfo(
      s.items.map((i) => ({
        item_id: i.productId,
        item_name: i.name,
        item_category: i.category ?? undefined,
        price: priceToDollars(i.price),
        quantity: i.quantity,
      })),
    )
    try {
      const res = await fetch("/api/shop/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: s.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          deliveryMethod: s.deliveryMethod,
          // The attached offer rides along as its code — the server
          // re-validates it against the resolved bag and refuses the
          // checkout honestly if it no longer applies.
          ...(s.appliedOffer ? { couponCode: s.appliedOffer.code } : {}),
          ...(s.appliedGiftCard ? { giftCardCode: s.appliedGiftCard.code } : {}),
          email: s.email, phone: s.phone,
          address: s.address, addressLine2: s.addressLine2,
          city: s.city, state: s.state, postalCode: s.postalCode,
          notes: s.notes,
        }),
      })
      const data = await res.json()
      if (res.status === 401) {
        // Session vanished mid-checkout — hand them the login page (the bag
        // is waiting in localStorage when they come back).
        router.replace(CHECKOUT_LOGIN_URL)
        return
      }
      if (!res.ok) {
        setApiError(data.error || "Checkout failed")
        setSubmitting(false)
        return
      }
      if (data.url) {
        setRedirecting(true)
        window.location.href = data.url
        return
      }
      setApiError("Checkout session could not be created.")
    } catch (e: unknown) {
      setApiError((e as Error).message || "Network error")
    } finally {
      setSubmitting(false)
    }
  }

  const goBack = () => {
    setApiError(null)
    if (s.step === 1) {
      onExit()
    } else {
      s.setStep(s.step - 1)
    }
  }

  return (
    <div className="space-y-6">
      <Stepper step={s.step} labels={stepLabels} onJump={(i) => i < s.step && s.setStep(i)} />

      {apiError && (
        <div className="border border-red-300 bg-red-50 px-4 py-3 text-[12px] text-red-700">{apiError}</div>
      )}

      <div className="min-h-[340px]">
        {s.step === 1 && <StepBag />}
        {s.step === 2 && <StepContact sessionUser={sessionUser} />}
        {s.step === 3 && <StepDelivery />}
        {s.step === 4 && (
          <StepReview subtotalCents={subtotalCents} submitting={submitting} redirecting={redirecting} onSubmit={submit} />
        )}
      </div>

      {/* Nav */}
      <div className="flex items-center justify-between border-t border-neutral-200/25 pt-5">
        <button type="button" onClick={goBack} className="btn-ghost">
          <ArrowLeft size={14} weight="bold" /> {s.step === 1 ? "Keep Shopping" : "Back"}
        </button>
        {s.step < 4 ? (
          <button
            type="button"
            onClick={onContinue}
            disabled={!canNext || submitting}
            className={`inline-flex items-center justify-center rounded-md border border-border bg-white px-5 py-2.5 text-[12px] font-bold tracking-[0.12em] text-brand-teal uppercase transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5 ${!canNext || submitting ? "cursor-not-allowed opacity-40" : ""}`}
          >
            {submitting ? "Saving…" : "Continue"} <ArrowRight size={14} weight="bold" />
          </button>
        ) : null}
      </div>
    </div>
  )
}

// ===========================================================================
// Step 1 — BAG
// ===========================================================================

function StepBag() {
  const s = useCart()
  const subtotalCents = s.items.reduce((sum, i) => sum + (parsePriceToCents(i.price) || 0) * i.quantity, 0)
  // The estimate is a breakout of the amount actually being charged —
  // net of any attached offer, the same basis the Review step shows.
  const { discountCents } = useOfferQuote()
  const netCents = Math.max(0, subtotalCents - discountCents)
  if (s.items.length === 0) {
    return (
      <div className={`${stepWrapCls} space-y-4 text-center`}>
        <ShoppingBag size={40} className="mx-auto text-[#0A0A0A]/50" />
        <h2 className="font-display text-[22px] text-ink">Your bag is empty</h2>
        <p className="text-[12px] text-ink-soft">Add a few pawfection favorites to continue.</p>
      </div>
    )
  }
  return (
    <div className={`${stepWrapCls} space-y-5`}>
      <div>
        <p className="eyebrow">STEP 1 — YOUR BAG</p>
        <h2 className="mt-2 font-display text-[24px] text-ink">Review your bag</h2>
        <p className="mt-1 text-[12px] text-ink-soft">Adjust quantities or remove items before continuing.</p>
      </div>

      <ul className="divide-y divide-gold/20 border-y border-neutral-200/20">
        {s.items.map((i) => (
          <li key={i.productId} className="flex items-center gap-4 py-4">
            <div className="flex h-20 w-16 shrink-0 items-center justify-center overflow-hidden border border-neutral-200/25 bg-white-deep">
              {i.image ? (
                <img src={i.image} alt={i.alt || i.name} width={128} height={160} className="h-full w-full object-contain p-1" />
              ) : (
                <PawPrint size={20} className="text-[#0A0A0A]/40" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-bold text-ink">{i.name}</p>
              <p className="mt-0.5 text-[12px] text-[#0A0A0A]">{i.price}</p>
              <div className="mt-2 inline-flex items-center border border-neutral-200/35 bg-white">
                <QtyBtn onClick={() => s.setQty(i.productId, i.quantity - 1)} label="Decrease quantity">
                  {i.quantity <= 1 ? <Trash size={12} /> : <Minus size={12} weight="bold" />}
                </QtyBtn>
                <span className="w-8 text-center text-[12px] font-bold text-ink">{i.quantity}</span>
                <QtyBtn onClick={() => s.setQty(i.productId, i.quantity + 1)} label="Increase quantity" disabled={i.quantity >= 10}>
                  <Plus size={12} weight="bold" />
                </QtyBtn>
              </div>
            </div>
            <div className="text-right">
              <p className="text-[13px] font-bold text-ink">
                {formatCents((parsePriceToCents(i.price) || 0) * i.quantity)}
              </p>
              <button
                type="button"
                onClick={() => s.remove(i.productId)}
                className="mt-2 inline-flex items-center gap-1 text-[10px] font-bold tracking-[0.1em] text-ink-soft hover:text-red-600"
              >
                <X size={10} weight="bold" /> REMOVE
              </button>
            </div>
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-between">
        <p className="text-[11px] text-ink-soft">
          <Truck size={12} weight="fill" className="mr-1 inline text-[#0A0A0A]" />
          Complimentary standard shipping on every order.
        </p>
        <p className="text-[14px] font-bold text-ink">
          Subtotal <span className="text-[#0A0A0A]">{formatCents(subtotalCents)}</span>
        </p>
      </div>

      {/* Estimated tax, up front — a breakout of the tax already inside
          the prices above (never added on top; the total is unchanged).
          Hides until the estimate answers; the delivery ZIP refines it. */}
      <div className="space-y-1 text-[12px]">
        <EstimatedTaxRow amountCents={netCents} />
      </div>

      <PromoField />
    </div>
  )
}

function QtyBtn({ children, onClick, label, disabled }: { children: React.ReactNode; onClick: () => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-9 w-9 items-center justify-center text-ink transition-colors hover:bg-white-deep hover:text-[#0A0A0A] disabled:opacity-30"
    >
      {children}
    </button>
  )
}

// ===========================================================================
// Step 2 — CONTACT
// ===========================================================================

function StepContact({ sessionUser }: { sessionUser: SessionUser }) {
  const s = useCart()
  return (
    <div className={`${stepWrapCls} space-y-5`}>
      <div>
        <p className="eyebrow">STEP 2 — CONTACT</p>
        <h2 className="mt-2 font-display text-[24px] text-ink">What is your name and contact?</h2>
        <p className="mt-1 text-[12px] text-ink-soft">We&apos;ll use this for your order confirmation and receipt.</p>
      </div>
      {sessionUser && (
        <div className="flex items-center gap-2.5 border border-neutral-200/30 bg-white-deep px-4 py-3">
          <Check size={14} weight="bold" className="shrink-0 text-[#0A0A0A]" />
          <p className="min-w-0 truncate text-[12px] text-ink-soft">
            Signed in as{" "}
            <span className="font-bold text-ink">{sessionUser.name || sessionUser.email}</span>
            {sessionUser.name ? <span className="ml-1">· {sessionUser.email}</span> : null}
            <span className="ml-1">— your details carry through checkout.</span>
          </p>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="FIRST NAME" required>
          <input value={s.firstName} onChange={(e) => s.patch({ firstName: e.target.value })} placeholder="Jane" className={inputCls} autoComplete="given-name" />
        </Field>
        <Field label="LAST NAME" required>
          <input value={s.lastName} onChange={(e) => s.patch({ lastName: e.target.value })} placeholder="Smith" className={inputCls} autoComplete="family-name" />
        </Field>
        <Field label="EMAIL" required>
          <input type="email" value={s.email} onChange={(e) => s.patch({ email: e.target.value })} placeholder="jane@email.com" className={inputCls} autoComplete="email" />
        </Field>
        <Field label="PHONE" required>
          <input type="tel" value={s.phone} onChange={(e) => s.patch({ phone: e.target.value })} placeholder="901-722-1114" className={inputCls} autoComplete="tel" />
        </Field>
      </div>
    </div>
  )
}

// ===========================================================================
// Step 3 — DELIVERY (shipping or pickup)
// ===========================================================================

function StepDelivery() {
  const s = useCart()
  const options: { value: "ship" | "pickup"; icon: typeof Truck; title: string; body: string }[] = [
    { value: "ship", icon: Truck, title: "Ship to me", body: "Complimentary standard shipping — 5–7 business days." },
    { value: "pickup", icon: Storefront, title: "Pick up in salon", body: "Ready for pickup at our Memphis salon — we'll call you when it's bagged." },
  ]
  return (
    <div className={`${stepWrapCls} space-y-5`}>
      <div>
        <p className="eyebrow">STEP 3 — DELIVERY</p>
        <h2 className="mt-2 font-display text-[24px] text-ink">How would you like your order?</h2>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {options.map(({ value, icon: Icon, title, body }) => (
          <button
            key={value}
            type="button"
            onClick={() => s.patch({ deliveryMethod: value })}
            className={`flex items-start gap-4 border px-5 py-4 text-left transition-colors ${s.deliveryMethod === value ? "border-[#0A0A0A] bg-white-deep" : "border-neutral-200/35 bg-white hover:border-[#0A0A0A]"}`}
          >
            <Icon size={24} weight="fill" className="mt-0.5 shrink-0 text-[#0A0A0A]" />
            <div>
              <p className="text-[13px] font-bold text-ink">{title}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-ink-soft">{body}</p>
            </div>
            {s.deliveryMethod === value && <Check size={16} weight="bold" className="ml-auto shrink-0 text-[#0A0A0A]" />}
          </button>
        ))}
      </div>

      {s.deliveryMethod === "ship" ? (
        <section className="space-y-4">
          <h3 className={sectionHeaderCls}>Shipping Address</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field label="STREET ADDRESS" required>
                <input value={s.address} onChange={(e) => s.patch({ address: e.target.value })} placeholder="123 Maple Grove Ave" className={inputCls} autoComplete="street-address" />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="APT, SUITE, UNIT">
                <input value={s.addressLine2} onChange={(e) => s.patch({ addressLine2: e.target.value })} placeholder="Apt, Suite, Unit" className={inputCls} autoComplete="address-line2" />
              </Field>
            </div>
            <Field label="CITY" required>
              <input value={s.city} onChange={(e) => s.patch({ city: e.target.value })} placeholder="Riverbend" className={inputCls} autoComplete="address-level2" />
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="STATE" required>
                <input value={s.state} onChange={(e) => s.patch({ state: e.target.value })} placeholder="IL" maxLength={2} className={`${inputCls} uppercase`} autoComplete="address-level1" />
              </Field>
              <Field label="ZIP CODE" required>
                <input value={s.postalCode} onChange={(e) => s.patch({ postalCode: e.target.value })} placeholder="60614" inputMode="numeric" className={inputCls} autoComplete="postal-code" />
              </Field>
            </div>
          </div>
        </section>
      ) : (
        <section className="space-y-4">
          <h3 className={sectionHeaderCls}>Pickup Details</h3>
          <div className="border border-neutral-200/30 bg-white-deep p-5">
            <p className="text-[13px] font-bold text-ink">All About Pawz — Memphis Salon</p>
            <p className="mt-1 text-[12px] leading-relaxed text-ink-soft">
              5515 Quince Rd, Memphis, TN 38119 · Open Tue–Sat 9am–6pm, Sun 10am–4pm
            </p>
            <p className="mt-3 text-[11.5px] text-ink-soft">
              <PawPrint size={12} weight="fill" className="mr-1 inline text-[#0A0A0A]" />
              No payment needed now for pickup scheduling — just complete checkout and we&apos;ll have it bagged within one business day.
            </p>
          </div>
        </section>
      )}

      <Field label="ORDER NOTES (OPTIONAL)">
        <textarea value={s.notes} onChange={(e) => s.patch({ notes: e.target.value })} rows={3} placeholder="Anything we should know about your order…" className={inputCls} />
      </Field>
    </div>
  )
}

// ===========================================================================
// Step 4 — REVIEW & PAY
// ===========================================================================

function StepReview({ subtotalCents, submitting, redirecting, onSubmit }: {
  subtotalCents: number
  submitting: boolean
  redirecting: boolean
  onSubmit: () => void
}) {
  const s = useCart()
  // Attached-offer quote (server-validated, display-only — the checkout
  // POST re-validates the code and the order record carries the real
  // discount). A refusal here means the offer stopped applying; the
  // customer can remove it below instead of hitting a dead end at pay.
  const { discountCents, refusal: offerRefusal } = useOfferQuote()
  // Gift card tender (§2.7): spends after the offer. Display math mirrors
  // the server (validate → clamp to the live balance → subtract); the
  // checkout POST re-validates the code, so this quote is never trusted.
  const giftAppliedCents = s.appliedGiftCard
    ? Math.min(s.appliedGiftCard.balanceCents, Math.max(0, subtotalCents - discountCents))
    : 0
  const total = Math.max(0, subtotalCents - discountCents - giftAppliedCents)
  // ----------------------------------------------------------------------
  // TAX BREAKDOWN — the same shared estimate the Bag step has shown
  // since the start of checkout (tax-estimate.tsx): prices are
  // TAX-INCLUSIVE (Stripe Tax account default, TN head office), so the
  // edge function backs the included tax portion OUT of the subtotal
  // for display and the customer's total never changes. Estimated on
  // the salon's ZIP until the delivery step provides a real one.
  // ----------------------------------------------------------------------
  const tax = useIncludedTaxEstimate(total)
  return (
    <div className={`${stepWrapCls} space-y-6`}>
      <div>
        <p className="eyebrow">STEP 4 — REVIEW &amp; PAY</p>
        <h2 className="mt-2 font-display text-[24px] text-ink">One last look</h2>
        <p className="mt-1 text-[12px] text-ink-soft">You&apos;ll complete payment on Stripe&apos;s secure checkout page.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Items */}
        <section className="space-y-3">
          <h3 className={sectionHeaderCls}>Your Items</h3>
          <ul className="divide-y divide-gold/20 border-y border-neutral-200/20">
            {s.items.map((i) => (
              <li key={i.productId} className="flex items-center gap-3 py-3">
                <div className="h-14 w-12 shrink-0 overflow-hidden border border-neutral-200/25 bg-white-deep">
                  {i.image ? (
                    <img src={i.image} alt={i.alt || i.name} width={96} height={112} className="h-full w-full object-contain p-0.5" />
                  ) : null}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12.5px] font-bold text-ink">{i.name}</p>
                  <p className="text-[11px] text-ink-soft">Qty {i.quantity} × {i.price}</p>
                </div>
                <p className="text-[12.5px] font-bold text-[#0A0A0A]">
                  {formatCents((parsePriceToCents(i.price) || 0) * i.quantity)}
                </p>
              </li>
            ))}
          </ul>
          <div className="space-y-1.5 border-b border-neutral-200/20 pb-3 text-[12px]">
            <div className="flex justify-between text-ink-soft"><span>Subtotal</span><span className="text-ink">{formatCents(subtotalCents)}</span></div>
            {discountCents > 0 && (
              <div className="flex justify-between text-ink-soft">
                <span>Offer savings{s.appliedOffer ? ` (${s.appliedOffer.code})` : ""}</span>
                <span className="font-bold text-ink">−{formatCents(discountCents)}</span>
              </div>
            )}
            {s.appliedOffer && offerRefusal && (
              <div className="border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
                {offerRefusal}{" "}
                <button
                  type="button"
                  onClick={() => s.setOffer(null)}
                  className="font-bold underline underline-offset-2"
                >
                  Remove the offer
                </button>{" "}
                to continue without it.
              </div>
            )}
            {giftAppliedCents > 0 && s.appliedGiftCard && (
              <div className="flex justify-between text-ink-soft">
                <span>Gift card (··{s.appliedGiftCard.last4})</span>
                <span className="font-bold text-ink">−{formatCents(giftAppliedCents)}</span>
              </div>
            )}
            <div className="flex justify-between text-ink-soft">
              <span>{s.deliveryMethod === "ship" ? "Standard shipping" : "Pickup in salon"}</span>
              <span className="text-[#0A0A0A]">{s.deliveryMethod === "ship" ? "FREE" : "—"}</span>
            </div>
            {tax && (
              <div className="flex justify-between text-ink-soft">
                <span>Estimated tax <span className="text-[10.5px]">(included in prices{tax.source === "taxjar" ? " · by ZIP" : ""})</span></span>
                <span className="text-ink">{formatCents(tax.taxCents)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-neutral-200/20 pt-2 text-[14px] font-bold text-ink">
              <span>Total</span><span className="text-[#0A0A0A]">{formatCents(total)}</span>
            </div>
            <p className="pt-0.5 text-[10.5px] text-ink-soft">
              {tax ? "Your total never changes — sales tax is already included in our prices." : "Sales tax is already included in our prices."}
            </p>
          </div>
          <GiftCardField />
        </section>

        {/* Details */}
        <section className="space-y-3">
          <h3 className={sectionHeaderCls}>Your Details</h3>
          <div className="space-y-2 border border-neutral-200/20 bg-white-deep p-4 text-[12px]">
            <p className="text-ink-soft"><span className="font-bold text-ink">Name:</span> {s.firstName} {s.lastName}</p>
            <p className="text-ink-soft"><span className="font-bold text-ink">Email:</span> {s.email}</p>
            <p className="text-ink-soft"><span className="font-bold text-ink">Phone:</span> {s.phone}</p>
            <p className="text-ink-soft">
              <span className="font-bold text-ink">{s.deliveryMethod === "ship" ? "Ship to:" : "Pickup:"}</span>{" "}
              {s.deliveryMethod === "ship"
                ? `${s.address}${s.addressLine2 ? `, ${s.addressLine2}` : ""}, ${s.city}, ${s.state} ${s.postalCode}`
                : "All About Pawz — Memphis Salon"}
            </p>
            {s.notes && <p className="text-ink-soft"><span className="font-bold text-ink">Notes:</span> {s.notes}</p>}
          </div>
          <div className="flex items-center gap-2 border border-neutral-200/25 bg-white p-4 text-[11px] text-ink-soft">
            <LockKey size={16} weight="fill" className="shrink-0 text-[#0A0A0A]" />
            <p>Payments are processed securely by Stripe. Your card details never touch our servers.</p>
          </div>
        </section>
      </div>

      <button
        type="button"
        onClick={onSubmit}
        disabled={submitting || redirecting}
        className={`inline-flex items-center justify-center rounded-md border border-border bg-white px-5 py-2.5 text-[12px] font-bold tracking-[0.12em] text-brand-teal uppercase transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5 w-full text-[11px] ${submitting || redirecting ? "cursor-wait opacity-70" : ""}`}
      >
        <CreditCard size={14} weight="fill" />
        {redirecting ? "REDIRECTING TO STRIPE…" : submitting ? "CREATING SECURE ORDER…" : `PAY SECURELY — ${formatCents(total)}`}
      </button>
      <p className="text-center text-[10.5px] text-ink-soft">
        <PawPrint size={10} weight="fill" className="mr-1 inline text-[#0A0A0A]" />
        By completing checkout you&apos;ll receive an email receipt for this order.
      </p>
    </div>
  )
}

// ===========================================================================
// Stepper bar (same design as the booking wizard)
// ===========================================================================

function Stepper({ step, labels, onJump }: { step: number; labels: string[]; onJump: (i: number) => void }) {
  return (
    <div className="flex items-center justify-between border-b border-neutral-200/25 pb-5">
      {labels.map((label, idx) => {
        const stepNumber = idx + 1
        const isActive = step === stepNumber
        const isDone = step > stepNumber
        const canJump = step > stepNumber
        return (
          <div key={label} className="flex flex-1 items-center">
            <button
              type="button"
              onClick={() => canJump && onJump(stepNumber)}
              disabled={!canJump}
              className={`flex flex-col items-center gap-1.5 ${canJump ? "cursor-pointer" : "cursor-default"}`}
            >
              <span className={`flex h-9 w-9 items-center justify-center rounded-full border-2 text-[12px] font-bold transition-colors ${isActive ? "border-brand-teal bg-brand-teal text-white" : isDone ? "border-brand-teal bg-brand-teal text-white" : "border-neutral-200/30 bg-white text-[#0A0A0A]"}`}>
                {isDone ? <Check size={14} weight="bold" /> : stepNumber}
              </span>
              <span className={`hidden text-[8px] font-bold tracking-[0.08em] sm:block ${isActive ? "text-[#0A0A0A]" : "text-ink-soft"}`}>
                {label.toUpperCase()}
              </span>
            </button>
            {idx < labels.length - 1 && (
              <span className={`mx-1 h-px flex-1 ${step > stepNumber ? "bg-[#0A0A0A]" : "bg-[#0A0A0A]/25"}`} />
            )}
          </div>
        )
      })}
    </div>
  )
}

// ===========================================================================
// Shared field primitives (same design as the booking wizard)
// ===========================================================================

const inputCls = "w-full border border-neutral-200/35 bg-white px-3.5 py-3 text-[14px] text-ink placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-[#0A0A0A]"
const sectionHeaderCls = "text-[10px] font-bold tracking-[0.18em] text-[#0A0A0A] uppercase"
const stepWrapCls = "border border-neutral-200/30 bg-card p-7 lg:p-10"

function Field({ label, children, required }: { label: string; children: React.ReactNode; required?: boolean }) {
  return (
    <div>
      <label className={labelCls}>{label}{required && <span className="text-[#0A0A0A]"> *</span>}</label>
      {children}
    </div>
  )
}
const labelCls = "mb-1.5 block text-[9px] font-bold tracking-[0.16em] text-[#0A0A0A]"
