"use client"

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import Link from "next/link"
import { Elements, ExpressCheckoutElement, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js"
import { useCart, parsePriceToCents, formatCents } from "@/lib/wizard/cart-store"
import { getStripePromise } from "@/lib/shop/stripe-client"
import { useIncludedTaxEstimate } from "@/components/site/shop/tax-estimate"

// ---------------------------------------------------------------------------
// /checkout — the custom on-site checkout (Jaizon's custome_checkpout_page
// design, wired live). Left: the order (real bag lines, server totals,
// shipping line + estimated-tax breakout). Right: payment — ONE unified
// Stripe surface on POST /api/shop/checkout/intent's single
// PaymentIntent: the Express Checkout Element row (every wallet Stripe
// offers this buyer — Apple Pay, Google Pay, PayPal, Link, Klarna,
// Amazon Pay — each authenticating through Stripe and returning to this
// page) above the Payment Element (card + the remaining methods). No
// method tiles, no second payment rail: PayPal runs through Stripe
// like every other method. The contact + shipping form pre-fills the
// Payment Element's billing defaults; it is not a payment-method gate.
// Guest checkout allowed (email required). The bag clears on success.
// ---------------------------------------------------------------------------

const CO_CSS = `
.co-wrap{max-width:1200px;margin:auto;padding:58px 28px 88px;font-family:Arial,Helvetica,sans-serif;color:#111}
.co-crumbs{font:700 10px 'Courier New',monospace;letter-spacing:.1em;text-transform:uppercase;color:#68716d;margin-bottom:20px}
.co-crumbs span{color:#087f80}
.co-eyebrow{font:700 10px 'Courier New',monospace;text-transform:uppercase;letter-spacing:.15em;color:#f05a24;margin-bottom:16px}
.co-wrap h1{font-family:Georgia,'Times New Roman',serif;font-weight:400;letter-spacing:-.04em;margin:0;font-size:clamp(42px,5vw,64px);line-height:.98}
.co-wrap h2{font-family:Georgia,'Times New Roman',serif;font-weight:400;letter-spacing:-.04em;margin:0;font-size:36px;line-height:1.05}
.co-intro p{color:#68716d;font-size:16px;line-height:1.6;margin:14px 0 0}
.co-grid{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(390px,.95fr);gap:28px;align-items:start;margin-top:35px}
.co-panel{background:#fff;border:1px solid #e1e5e2;border-radius:22px;padding:30px;box-shadow:0 12px 32px rgba(17,17,17,.035)}
.co-panel-head{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:22px}
.co-secure{font:700 10px 'Courier New',monospace;color:#087f80;display:flex;gap:7px;align-items:center}
.co-secure:before{content:"✓";width:20px;height:20px;display:grid;place-items:center;background:#e6f3ef;border-radius:50%;font-size:12px}
.co-item{display:grid;grid-template-columns:82px 1fr auto;gap:16px;align-items:center;padding:20px 0;border-bottom:1px solid #e1e5e2}
.co-item-art{height:82px;border-radius:16px;background:#f1f4f2;display:grid;place-items:center;font-size:32px;overflow:hidden}
.co-item-art img{width:100%;height:100%;object-fit:cover}
.co-item-name{font-weight:700;font-size:15px}
.co-item-meta{font-size:12px;color:#68716d;margin-top:7px;line-height:1.5}
.co-item-price{font-weight:700;font-size:14px;white-space:nowrap}
.co-qty{display:inline-flex;align-items:center;gap:10px;margin-top:10px;border:1px solid #e1e5e2;border-radius:99px;padding:4px 8px;font-size:12px}
.co-qty button{border:0;background:transparent;cursor:pointer;font-size:16px;width:20px;height:20px;color:#111}
.co-promo{display:flex;gap:10px;margin:20px 0}
.co-promo input{flex:1;min-width:0}
.co-field{width:100%;border:1px solid #d8dfdb;background:#fff;border-radius:10px;padding:13px 14px;font:14px Arial;color:#111;outline:none}
.co-field:focus{border-color:#087f80;box-shadow:0 0 0 3px rgba(8,127,128,.1)}
.co-small-btn{border:1px solid #111;background:#fff;color:#111;padding:0 18px;border-radius:10px;font-weight:700;cursor:pointer}
.co-totals{display:grid;gap:13px;padding-top:8px}
.co-total-row{display:flex;justify-content:space-between;gap:20px;font-size:13px;color:#68716d}
.co-total-row strong{color:#111;font-weight:700}
.co-total-row.grand{border-top:1px solid #e1e5e2;padding-top:18px;margin-top:3px;font-size:16px;color:#111}
.co-total-row.grand strong{font-size:25px}
.co-payment-panel{position:sticky;top:105px}
.co-payment-panel h2{font-size:34px}
.co-or{display:flex;align-items:center;gap:12px;color:#929a95;font:700 10px 'Courier New',monospace;letter-spacing:.12em;margin:21px 0}
.co-or:before,.co-or:after{content:"";height:1px;background:#e1e5e2;flex:1}
.co-form-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.co-form-field{margin-bottom:15px}
.co-form-field label{display:block;font-size:12px;font-weight:700;margin-bottom:8px}
.co-full{grid-column:1/-1}
.co-pay-submit{width:100%;border:0;border-radius:999px;background:#f05a24;color:#fff;padding:17px 22px;font-weight:800;font-size:14px;cursor:pointer;transition:.2s}
.co-pay-submit:hover{background:#d94c1c}
.co-pay-submit:disabled{opacity:.65;cursor:wait}
.co-payment-foot{display:flex;justify-content:center;gap:12px;flex-wrap:wrap;margin-top:17px;color:#68716d;font:10px 'Courier New',monospace}
.co-status{margin-top:13px;padding:12px 14px;border-radius:10px;background:#eaf5f0;color:#155e4a;font-size:12px;line-height:1.5}
.co-status.err{background:#fdecea;color:#8c2b1d}
.co-back{border:0;background:none;color:#087f80;padding:0;margin:0 0 16px;cursor:pointer;font-size:12px;font-weight:700}
.co-support{margin-top:28px;padding:18px 20px;border:1px solid #e1e5e2;border-radius:16px;display:flex;justify-content:space-between;gap:20px;align-items:center;background:#f8faf8}
.co-support p{font-size:12px;color:#68716d;margin:6px 0 0}
.co-text-link{font-size:12px;font-weight:700;color:#087f80;white-space:nowrap;text-decoration:none}
@media(max-width:950px){.co-grid{grid-template-columns:1fr}.co-payment-panel{position:static}}
@media(max-width:620px){.co-wrap{padding:38px 18px 60px}.co-panel{padding:22px 18px}.co-item{grid-template-columns:64px 1fr auto;gap:11px}.co-item-art{height:64px}.co-form-grid{grid-template-columns:1fr}.co-full{grid-column:auto}.co-support{align-items:flex-start;flex-direction:column}}
`

type Phase = "details" | "pay" | "success"

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

type IntentData = {
  clientSecret: string
  orderId: string
  totalCents: number
  dueCents: number
  subtotalCents: number
  discountCents: number
  giftCardAppliedCents: number
  giftCardLast4: string | null
  giftCardOnly: boolean
}

type CheckoutBilling = {
  name: string
  email: string
  phone: string
  line1: string
  line2: string
  city: string
  state: string
  postalCode: string
}

function CardPayInner({
  totalCents,
  billing,
  orderId,
  onSuccess,
  onError,
}: {
  totalCents: number
  billing: CheckoutBilling
  orderId: string
  onSuccess: () => void
  onError: (m: string) => void
}) {
  const stripe = useStripe()
  const elements = useElements()
  const [busy, setBusy] = useState(false)
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (!stripe || !elements || busy) return
        setBusy(true)
        const { error: submitError } = await elements.submit()
        if (submitError) {
          onError(submitError.message || "Please check your card details.")
          setBusy(false)
          return
        }
        const { error, paymentIntent } = await stripe.confirmPayment({
          elements,
          // Redirect methods rendered by the Payment Element (PayPal,
          // Klarna, Cash App Pay…) leave to authenticate and return
          // here; the page's return handler verifies the PaymentIntent
          // and shows the confirmation. Cards never redirect.
          confirmParams: {
            return_url: `${window.location.origin}/checkout?paid=1&order_id=${orderId}`,
          },
          redirect: "if_required",
        })
        if (error) {
          onError(error.message || "Payment failed. Please try again.")
          setBusy(false)
          return
        }
        if (paymentIntent && paymentIntent.status === "succeeded") onSuccess()
        else {
          onError("Payment is still processing. We'll email you when it completes.")
          setBusy(false)
        }
      }}
    >
      {/* Billing defaults come from the details the shopper just entered
          (previous step) — with NO defaults, Stripe falls back to its own
          locale/IP heuristics for the billing country, which preselected
          "Brazil" (and a +55 Link phone) on a Memphis TN order in live
          testing. Country pins to US: this checkout ships US orders and
          its address form is US-shaped (city/state/ZIP). */}
      <PaymentElement
        options={{
          layout: "tabs",
          defaultValues: {
            billingDetails: {
              name: billing.name || undefined,
              email: billing.email || undefined,
              phone: billing.phone || undefined,
              address: {
                line1: billing.line1 || undefined,
                line2: billing.line2 || undefined,
                city: billing.city || undefined,
                state: billing.state || undefined,
                postal_code: billing.postalCode || undefined,
                country: "US",
              },
            },
          },
        }}
      />
      <button className="co-pay-submit" type="submit" disabled={!stripe || busy} style={{ marginTop: 16 }}>
        {busy ? "Processing…" : `Pay ${formatCents(totalCents)}`}
      </button>
    </form>
  )
}

function ExpressPayInner({
  orderId,
  onSuccess,
  onError,
  onNoWallets,
}: {
  orderId: string
  onSuccess: () => void
  onError: (m: string) => void
  onNoWallets: () => void
}) {
  const stripe = useStripe()
  const elements = useElements()
  return (
    <ExpressCheckoutElement
      options={{
        buttonHeight: 54,
        // The PDP buy box's proven configuration: every wallet Stripe
        // offers this buyer, PayPal included — it authenticates in
        // Stripe's PayPal flow and returns here, exactly like Google
        // Pay. (klarna/link/amazonPay accept only "auto".)
        paymentMethods: {
          applePay: "always",
          googlePay: "always",
          link: "auto",
          paypal: "auto",
          klarna: "auto",
          amazonPay: "auto",
        },
      }}
      onReady={({ availablePaymentMethods }) => {
        if (!availablePaymentMethods || Object.keys(availablePaymentMethods).length === 0) onNoWallets()
      }}
      onConfirm={async (event: any) => {
        if (!stripe || !elements) return
        // The buyer never re-types what the wallet already knows: the
        // shipping details the wallet returns ride the confirmation
        // onto the PaymentIntent, and the webhook writes them onto
        // the order wherever checkout collected none.
        const ship = event?.shippingAddress
        const { error, paymentIntent } = await stripe.confirmPayment({
          elements,
          confirmParams: {
            return_url: `${window.location.origin}/checkout?paid=1&order_id=${orderId}`,
            ...(ship?.address
              ? {
                  shipping: {
                    name: ship.name || event?.billingDetails?.name || "",
                    phone: event?.billingDetails?.phone || undefined,
                    address: ship.address,
                  },
                }
              : {}),
          },
          redirect: "if_required",
        })
        if (error) {
          onError(error.message || "Payment failed. Please try again.")
          return
        }
        if (paymentIntent && paymentIntent.status === "succeeded") onSuccess()
      }}
    />
  )
}

export default function CheckoutPage() {
  const items = useCart((s) => s.items)
  const deliveryMethod = useCart((s) => s.deliveryMethod)
  const appliedOffer = useCart((s) => s.appliedOffer)
  const setQty = useCart((s) => s.setQty)
  const clearCart = useCart((s) => s.clearCart)
  const patch = useCart((s) => s.patch)
  const firstName = useCart((s) => s.firstName)
  const lastName = useCart((s) => s.lastName)
  const email = useCart((s) => s.email)
  const phone = useCart((s) => s.phone)
  const address = useCart((s) => s.address)
  const addressLine2 = useCart((s) => s.addressLine2)
  const city = useCart((s) => s.city)
  const state = useCart((s) => s.state)
  const postalCode = useCart((s) => s.postalCode)

  const emptySubscribe = () => () => {}
  const hydrated = useSyncExternalStore(emptySubscribe, () => true, () => false)

  const [phase, setPhase] = useState<Phase>("details")
  const [promoCode, setPromoCode] = useState("")
  const [promoNote, setPromoNote] = useState<string | null>(null)
  const [giftCode, setGiftCode] = useState("")
  const [giftNote, setGiftNote] = useState<string | null>(null)
  const [giftBalance, setGiftBalance] = useState<{ balanceCents: number; last4: string } | null>(null)
  const [giftBusy, setGiftBusy] = useState(false)
  const [intentData, setIntentData] = useState<IntentData | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [noWallets, setNoWallets] = useState(false)
  const intentFingerprintRef = useRef<string>("")
  const clearedRef = useRef(false)

  useEffect(() => {
    if (appliedOffer?.code) setPromoCode((cur) => cur || appliedOffer.code)
  }, [appliedOffer])

  // Prefill the ZIP from the shopper's saved delivery zip (header strip /
  // PDP estimate — stored as "NNNNN", "NNNNN:m" or "NNNNN:a"). A shopper
  // who already told us their zip shouldn't have to retype it here; until
  // now checkout ignored the saved zip entirely. Runs once, and only when
  // the form's ZIP is still empty.
  const zipPrefilledRef = useRef(false)
  useEffect(() => {
    if (zipPrefilledRef.current || postalCode.trim()) return
    zipPrefilledRef.current = true
    try {
      const raw =
        document.cookie.split("; ").find((x) => x.startsWith("aapawz_zip="))?.split("=")[1] ||
        localStorage.getItem("aapawz_zip") ||
        ""
      const m = /^(\d{5})(?::[ma])?$/.exec(raw)
      if (m) patch({ postalCode: m[1] })
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const subtotalCents = useMemo(
    () => items.reduce((sum, i) => sum + (parsePriceToCents(i.price) || 0) * i.quantity, 0),
    [items],
  )
  const totalCents = intentData?.totalCents ?? subtotalCents
  // Estimated tax breakout for the summary — the same edge-function
  // estimate the bag shows (tax backed OUT of the tax-inclusive total;
  // it never changes what is charged). Failure-soft: null hides the
  // figure and the summary falls back to the "included in prices" line.
  const taxEstimate = useIncludedTaxEstimate(totalCents)
  const stripePromise = useMemo(() => getStripePromise(), [])
  const isPickup = deliveryMethod === "pickup"

  useEffect(() => {
    if (phase === "success" && !clearedRef.current) {
      clearedRef.current = true
      clearCart()
    }
  }, [phase, clearCart])

  // Redirect-return: PayPal / Klarna / Cash App Pay (Payment Element)
  // and wallet redirects leave the page to authenticate and come back
  // to /checkout?paid=1&order_id=… with Stripe's payment_intent +
  // payment_intent_client_secret params appended. Verify the intent
  // with Stripe.js and land on the confirmation — the webhook marks
  // the order paid through the same path either way.
  const returnCheckedRef = useRef(false)
  useEffect(() => {
    if (returnCheckedRef.current || !stripePromise) return
    const params = new URLSearchParams(window.location.search)
    const clientSecret = params.get("payment_intent_client_secret")
    const orderId = params.get("order_id")
    if (params.get("paid") !== "1" || !clientSecret || !orderId) return
    returnCheckedRef.current = true
    if (params.get("redirect_status") === "failed") {
      setError("That payment didn't go through — check your details and try again.")
      return
    }
    stripePromise.then(async (stripe) => {
      if (!stripe) return
      const { paymentIntent } = await stripe.retrievePaymentIntent(clientSecret)
      if (paymentIntent && (paymentIntent.status === "succeeded" || paymentIntent.status === "processing")) {
        setIntentData({
          clientSecret: "",
          orderId,
          totalCents: paymentIntent.amount,
          dueCents: paymentIntent.amount,
          subtotalCents: paymentIntent.amount,
          discountCents: 0,
          giftCardAppliedCents: 0,
          giftCardLast4: null,
          giftCardOnly: false,
        })
        setPhase("success")
      } else if (paymentIntent) {
        setError("Your payment is still processing. We'll email you when it completes.")
      }
    })
  }, [stripePromise])

  const orderRef = intentData ? `ORD-${intentData.orderId.replace(/-/g, "").slice(0, 8).toUpperCase()}` : null

  const buildPayload = () => ({
    items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
    deliveryMethod,
    email: email.trim(),
    phone: phone.trim() || undefined,
    address: address.trim() || undefined,
    addressLine2: addressLine2.trim() || undefined,
    city: city.trim() || undefined,
    state: state.trim() || undefined,
    postalCode: postalCode.trim() || undefined,
    couponCode: promoCode.trim() || undefined,
    giftCardCode: giftBalance ? giftCode.trim() || undefined : undefined,
  })

  const applyGiftCard = async () => {
    const code = giftCode.trim()
    if (!code) {
      setGiftNote("Enter a gift card code first.")
      return
    }
    setGiftBusy(true)
    setGiftNote(null)
    try {
      const res = await fetch("/api/gift-cards/balance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      })
      const data = await res.json().catch(() => ({}))
      if (!data.ok) throw new Error(data.error || "That gift card couldn't be applied.")
      setGiftBalance({ balanceCents: data.balanceCents, last4: data.last4 })
      setGiftNote(
        `Gift card ••${data.last4} has ${formatCents(data.balanceCents)} — it will be applied when you continue, before your card is charged.`,
      )
    } catch (e: any) {
      setGiftBalance(null)
      setGiftNote(e?.message || "That gift card couldn't be applied.")
    } finally {
      setGiftBusy(false)
    }
  }

  const handleContinue = async () => {
    setError(null)
    if (!EMAIL_RE.test(email.trim())) {
      setError("A valid email is required — it's where your receipt goes.")
      return
    }
    if (!firstName.trim() || !lastName.trim()) {
      setError("Please add your name.")
      return
    }
    if (!isPickup && (!address.trim() || !city.trim() || !state.trim() || !postalCode.trim())) {
      setError("Please complete your shipping address.")
      return
    }
    if (!isPickup && !/^\d{5}(-\d{4})?$/.test(postalCode.trim())) {
      setError("Please enter a valid 5-digit ZIP code.")
      return
    }
    const payload = buildPayload()
    const fingerprint = JSON.stringify(payload)
    if (intentData && intentFingerprintRef.current === fingerprint) {
      setPhase("pay")
      return
    }
    setBusy(true)
    try {
      const res = await fetch("/api/shop/checkout/intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || (!data.clientSecret && !data.giftCardOnly)) throw new Error(data.error || "Checkout is unavailable right now.")
      intentFingerprintRef.current = fingerprint
      setIntentData({
        clientSecret: data.clientSecret || "",
        orderId: data.orderId,
        totalCents: data.totalCents,
        dueCents: data.dueCents ?? data.totalCents,
        subtotalCents: data.subtotalCents,
        discountCents: data.discountCents || 0,
        giftCardAppliedCents: data.giftCardAppliedCents || 0,
        giftCardLast4: data.giftCardLast4 || null,
        giftCardOnly: Boolean(data.giftCardOnly),
      })
      // Gift card covered the whole order — the server already finalized
      // it (paid by gift card, card debited, receipt sent). No payment
      // step remains.
      setPhase(data.giftCardOnly ? "success" : "pay")
    } catch (e: any) {
      setError(e?.message || "Checkout is unavailable right now.")
    } finally {
      setBusy(false)
    }
  }

  // ---- empty bag ----
  if (hydrated && items.length === 0 && phase !== "success") {
    return (
      <section className="co-wrap">
        <style>{CO_CSS}</style>
        <div className="co-crumbs">
          Cart <span>/ Checkout</span>
        </div>
        <div className="co-intro">
          <div className="co-eyebrow">Simple. Secure. All About Pawz.</div>
          <h1>Your bag is empty.</h1>
          <p>Add something for your animal first — then check out here.</p>
        </div>
        <div style={{ marginTop: 30 }}>
          <Link href="/shop" className="co-pay-submit" style={{ display: "inline-block", width: "auto", padding: "15px 26px", textDecoration: "none" }}>
            Continue shopping ↗
          </Link>
        </div>
      </section>
    )
  }

  // ---- success ----
  if (phase === "success") {
    return (
      <section className="co-wrap">
        <style>{CO_CSS}</style>
        <div className="co-crumbs">
          Cart <span>/ Checkout</span>
        </div>
        <div className="co-panel" style={{ maxWidth: 640, margin: "20px auto 0", textAlign: "center", padding: 44 }}>
          <div
            style={{
              width: 58,
              height: 58,
              borderRadius: "50%",
              background: "#e6f3ef",
              color: "#087f80",
              display: "grid",
              placeItems: "center",
              fontSize: 28,
              margin: "0 auto 18px",
            }}
          >
            ✓
          </div>
          <h2>Order confirmed.</h2>
          <p style={{ color: "#68716d", fontSize: 14, lineHeight: 1.7, marginTop: 12 }}>
            {orderRef ? (
              <>
                Your order number is <strong style={{ color: "#111" }}>{orderRef}</strong>.{" "}
              </>
            ) : null}
            A receipt is on its way to {email.trim() || "your email"}.
          </p>
          <Link href="/shop" className="co-pay-submit" style={{ display: "inline-block", width: "auto", padding: "15px 26px", textDecoration: "none", marginTop: 22 }}>
            Continue shopping ↗
          </Link>
        </div>
      </section>
    )
  }

  // ---- pre-hydration ----
  // The bag lives in a localStorage-persisted store: during SSR and the
  // first client paint `items` is still empty, and rendering the order
  // panel in that state flashes a WRONG order — an empty list with
  // Subtotal $0.00 and Total $0.00 — for a beat before the real bag
  // lands (observed live 2026-10-22). Never render a total that isn't
  // known yet: hold this loading shell until hydration completes; the
  // empty-bag gate above and the real checkout below take it from there.
  if (!hydrated) {
    const bar = (w: string, h = 14) => (
      <div style={{ width: w, height: h, borderRadius: 6, background: "#e8ecea" }} />
    )
    return (
      <section className="co-wrap" aria-busy="true">
        <style>{CO_CSS}</style>
        <div className="co-intro">
          <div className="co-crumbs">
            Cart <span>/ Checkout</span>
          </div>
          <div className="co-eyebrow">Simple. Secure. All About Pawz.</div>
          <h1>Checkout, made easy.</h1>
          <p>Loading your order…</p>
        </div>
        <div className="co-grid">
          <section className="co-panel" aria-label="Loading your order">
            <div className="co-panel-head">
              <h2 id="co-order-title">Your order</h2>
              <span className="co-secure">Secure checkout</span>
            </div>
            <div style={{ display: "grid", gap: 14, padding: "6px 0 4px" }}>
              {bar("82%")}
              {bar("64%")}
              {bar("74%")}
            </div>
            <div className="co-totals">
              <div className="co-total-row">
                <span>Subtotal</span>
                {bar("72px")}
              </div>
              <div className="co-total-row grand">
                <span>Total due today</span>
                {bar("72px")}
              </div>
            </div>
          </section>
        </div>
      </section>
    )
  }

  return (
    <section className="co-wrap">
      <style>{CO_CSS}</style>
      <div className="co-intro">
        <div className="co-crumbs">
          Cart <span>/ Checkout</span>
        </div>
        <div className="co-eyebrow">Simple. Secure. All About Pawz.</div>
        <h1>Checkout, made easy.</h1>
        <p>Review your order and choose how you’d like to pay.</p>
      </div>

      <div className="co-grid">
        {/* ------------ order panel ------------ */}
        <section className="co-panel" aria-labelledby="co-order-title">
          <div className="co-panel-head">
            <h2 id="co-order-title">Your order</h2>
            <span className="co-secure">Secure checkout</span>
          </div>
          {items.map((i) => {
            const lineCents = (parsePriceToCents(i.price) || 0) * i.quantity
            return (
              <div className="co-item" key={i.productId}>
                <div className="co-item-art" aria-hidden="true">
                  {i.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={i.image} alt="" />
                  ) : (
                    "🐾"
                  )}
                </div>
                <div>
                  <div className="co-item-name">{i.name}</div>
                  {i.category ? <div className="co-item-meta">{i.category}</div> : null}
                  <div className="co-qty">
                    <button type="button" aria-label="Decrease quantity" onClick={() => setQty(i.productId, i.quantity - 1)}>
                      −
                    </button>
                    <span>{i.quantity}</span>
                    <button type="button" aria-label="Increase quantity" onClick={() => setQty(i.productId, i.quantity + 1)}>
                      +
                    </button>
                  </div>
                </div>
                <div className="co-item-price">{formatCents(lineCents)}</div>
              </div>
            )
          })}

          <div className="co-promo">
            <input
              className="co-field"
              placeholder="Promo code"
              aria-label="Promo code"
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value)}
            />
            <button
              className="co-small-btn"
              type="button"
              onClick={() =>
                setPromoNote(promoCode.trim() ? `Code ${promoCode.trim().toUpperCase()} will be validated when you continue.` : "Enter a promo code first.")
              }
            >
              Apply
            </button>
          </div>
          {promoNote ? (
            <div className="co-status" style={{ marginTop: 0 }}>
              {promoNote}
            </div>
          ) : null}

          <div className="co-promo">
            <input
              className="co-field"
              placeholder="Gift card code"
              aria-label="Gift card code"
              value={giftCode}
              onChange={(e) => {
                setGiftCode(e.target.value)
                setGiftBalance(null)
              }}
            />
            <button className="co-small-btn" type="button" onClick={applyGiftCard} disabled={giftBusy}>
              {giftBusy ? "Checking…" : "Apply"}
            </button>
          </div>
          {giftNote ? (
            <div className="co-status" style={{ marginTop: 0 }}>
              {giftNote}
            </div>
          ) : null}

          <div className="co-totals">
            <div className="co-total-row">
              <span>Subtotal</span>
              <strong>{formatCents(intentData?.subtotalCents ?? subtotalCents)}</strong>
            </div>
            {intentData && intentData.discountCents > 0 ? (
              <div className="co-total-row">
                <span>Discount</span>
                <strong>-{formatCents(intentData.discountCents)}</strong>
              </div>
            ) : null}
            {intentData && intentData.giftCardAppliedCents > 0 ? (
              <div className="co-total-row">
                <span>Gift card{intentData.giftCardLast4 ? ` (••${intentData.giftCardLast4})` : ""}</span>
                <strong>-{formatCents(intentData.giftCardAppliedCents)}</strong>
              </div>
            ) : !intentData && giftBalance ? (
              <div className="co-total-row">
                <span>Gift card (••{giftBalance.last4})</span>
                <strong>-{formatCents(Math.min(giftBalance.balanceCents, subtotalCents))}</strong>
              </div>
            ) : null}
            <div className="co-total-row">
              <span>Shipping</span>
              <strong>{isPickup ? "Pickup at the salon" : "Complimentary"}</strong>
            </div>
            {taxEstimate ? (
              <div className="co-total-row">
                <span>
                  Estimated tax{" "}
                  <span style={{ fontSize: 10.5 }}>
                    (included in prices{taxEstimate.source === "taxjar" ? " · by ZIP" : ""})
                  </span>
                </span>
                <strong>{formatCents(taxEstimate.taxCents)}</strong>
              </div>
            ) : (
              <div className="co-total-row">
                <span>Tax</span>
                <strong>Included in prices</strong>
              </div>
            )}
            <div className="co-total-row grand">
              <span>Total due today</span>
              <strong>
                {formatCents(
                  intentData
                    ? intentData.dueCents
                    : giftBalance
                      ? Math.max(0, subtotalCents - Math.min(giftBalance.balanceCents, subtotalCents))
                      : totalCents,
                )}
              </strong>
            </div>
          </div>
        </section>

        {/* ------------ payment panel ------------ */}
        <section className="co-panel co-payment-panel" aria-labelledby="co-payment-title">
          <div className="co-panel-head">
            <h2 id="co-payment-title">Payment</h2>
            <span className="co-secure">Encrypted</span>
          </div>

          {phase === "pay" && intentData ? (
            <>
              <button type="button" className="co-back" onClick={() => setPhase("details")}>
                ← Back to details
              </button>
              {!stripePromise ? (
                <div className="co-status err">Payments are unavailable right now.</div>
              ) : (
                <Elements
                  key={intentData.clientSecret}
                  stripe={stripePromise}
                  options={{ clientSecret: intentData.clientSecret, appearance: { variables: { borderRadius: "10px" } } }}
                >
                  {/* ONE intent, ONE surface: the wallet row first
                      (Apple Pay / Google Pay / PayPal / Link / Klarna /
                      Amazon Pay — Stripe renders what this buyer has),
                      then the Payment Element for card + the rest. */}
                  {!noWallets ? (
                    <>
                      <ExpressPayInner
                        orderId={intentData.orderId}
                        onSuccess={() => setPhase("success")}
                        onError={setError}
                        onNoWallets={() => setNoWallets(true)}
                      />
                      <div className="co-or">OR PAY ANOTHER WAY</div>
                    </>
                  ) : null}
                  <CardPayInner
                    totalCents={intentData.dueCents}
                    orderId={intentData.orderId}
                    billing={{
                      name: `${firstName} ${lastName}`.trim(),
                      email: email.trim(),
                      phone: phone.trim(),
                      line1: address.trim(),
                      line2: addressLine2.trim(),
                      city: city.trim(),
                      state: state.trim(),
                      postalCode: postalCode.trim(),
                    }}
                    onSuccess={() => setPhase("success")}
                    onError={setError}
                  />
                </Elements>
              )}
              {error ? <div className="co-status err">{error}</div> : null}
            </>
          ) : (
            <>
              <p style={{ fontSize: 13, color: "#68716d", margin: "0 0 20px", lineHeight: 1.6 }}>
                Your contact and delivery details. On the next step you pay through Stripe — wallet,
                PayPal, or card — and anything your wallet already knows is filled in for you.
              </p>

              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  handleContinue()
                }}
              >
                <div className="co-form-field">
                  <label htmlFor="co-email">Email address</label>
                  <input
                    className="co-field"
                    type="email"
                    id="co-email"
                    placeholder="you@example.com"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => patch({ email: e.target.value })}
                  />
                </div>
                <div className="co-form-grid">
                  <div className="co-form-field">
                    <label htmlFor="co-first">First name</label>
                    <input
                      className="co-field"
                      type="text"
                      id="co-first"
                      autoComplete="given-name"
                      required
                      value={firstName}
                      onChange={(e) => patch({ firstName: e.target.value })}
                    />
                  </div>
                  <div className="co-form-field">
                    <label htmlFor="co-last">Last name</label>
                    <input
                      className="co-field"
                      type="text"
                      id="co-last"
                      autoComplete="family-name"
                      required
                      value={lastName}
                      onChange={(e) => patch({ lastName: e.target.value })}
                    />
                  </div>
                </div>
                {isPickup ? (
                  <p style={{ fontSize: 13, color: "#68716d", lineHeight: 1.6, margin: "0 0 15px" }}>
                    Pickup at the salon — no shipping address needed.
                  </p>
                ) : (
                  <>
                    <div className="co-form-field">
                      <label htmlFor="co-address">Street address</label>
                      <input
                        className="co-field"
                        type="text"
                        id="co-address"
                        autoComplete="street-address"
                        required
                        value={address}
                        onChange={(e) => patch({ address: e.target.value })}
                      />
                    </div>
                    <div className="co-form-field">
                      <label htmlFor="co-address2">Apartment, suite, etc. (optional)</label>
                      <input
                        className="co-field"
                        type="text"
                        id="co-address2"
                        autoComplete="address-line2"
                        value={addressLine2}
                        onChange={(e) => patch({ addressLine2: e.target.value })}
                      />
                    </div>
                    <div className="co-form-grid">
                      <div className="co-form-field">
                        <label htmlFor="co-city">City</label>
                        <input
                          className="co-field"
                          type="text"
                          id="co-city"
                          autoComplete="address-level2"
                          required
                          value={city}
                          onChange={(e) => patch({ city: e.target.value })}
                        />
                      </div>
                      <div className="co-form-field">
                        <label htmlFor="co-state">State</label>
                        <input
                          className="co-field"
                          type="text"
                          id="co-state"
                          autoComplete="address-level1"
                          required
                          value={state}
                          onChange={(e) => patch({ state: e.target.value })}
                        />
                      </div>
                      <div className="co-form-field">
                        <label htmlFor="co-zip">ZIP code</label>
                        <input
                          className="co-field"
                          type="text"
                          id="co-zip"
                          autoComplete="postal-code"
                          inputMode="numeric"
                          required
                          value={postalCode}
                          onChange={(e) => patch({ postalCode: e.target.value })}
                        />
                      </div>
                      <div className="co-form-field">
                        <label htmlFor="co-phone">Phone (optional)</label>
                        <input
                          className="co-field"
                          type="tel"
                          id="co-phone"
                          autoComplete="tel"
                          value={phone}
                          onChange={(e) => patch({ phone: e.target.value })}
                        />
                      </div>
                    </div>
                  </>
                )}
                <button className="co-pay-submit" type="submit" disabled={busy}>
                  {busy ? "Preparing…" : "Continue to payment"}
                </button>
                {error ? <div className="co-status err">{error}</div> : null}
              </form>
            </>
          )}

          <div className="co-payment-foot">
            <span>🔒 SECURE CHECKOUT</span>
            <span>POWERED BY STRIPE</span>
          </div>
        </section>
      </div>

      <div className="co-support">
        <div>
          <strong>Need a hand?</strong>
          <p>Our support team can help you with checkout or your account.</p>
        </div>
        <Link className="co-text-link" href="/open-a-ticket">
          Open a Ticket ↗
        </Link>
      </div>
    </section>
  )
}
