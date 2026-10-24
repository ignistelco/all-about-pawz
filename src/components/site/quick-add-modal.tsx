"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { Elements, ExpressCheckoutElement, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js"
import { useQuickAdd } from "@/lib/shop/quick-add-store"
import { formatCents } from "@/lib/wizard/cart-store"
import { getStripePromise } from "@/lib/shop/stripe-client"

// ---------------------------------------------------------------------------
// QuickAddModal — Jaizon's quick-add-modal.html, wired live:
//   view 1 (product): image, category eyebrow, title, stars, price,
//     description, option pills (only when the payload carries real
//     purchasable options), quantity stepper, "Checkout now · $X ↗",
//     trust ticks, Details / Shipping / Reviews tabs.
//   view 2 (payment): summary line, then ONE unified Stripe surface —
//     the Express Checkout Element row (Apple Pay / Google Pay / PayPal
//     / Link / Klarna / Amazon Pay, all authenticating through Stripe)
//     above the Payment Element (card + the rest) — on the SAME
//     /api/shop/checkout/intent PaymentIntent the bag checkout uses
//     (guest email accepted). No method tiles, no PayPal-SDK rail.
//     The bag is never involved: this is quick CHECKOUT, not quick add.
// Mounted ONCE in DesignChrome; opened from any product card through
// the useQuickAdd store. Prices shown are display values — the server
// re-verifies every price when the intent/order is created.
// ---------------------------------------------------------------------------

const QA_CSS = `
.qa-shade{position:fixed;inset:0;background:rgba(17,17,17,.48);z-index:120;display:flex;align-items:flex-start;justify-content:center;padding:24px 16px;overflow:auto}
.qa-modal{background:#fff;width:min(1180px,100%);max-height:calc(100vh - 48px);overflow:auto;display:grid;grid-template-columns:minmax(0,1.08fr) minmax(380px,.92fr);position:relative;box-shadow:0 25px 90px rgba(0,0,0,.25)}
.qa-close{position:absolute;right:18px;top:16px;z-index:2;width:38px;height:38px;border:1px solid #dfe5e1;background:#fff;border-radius:50%;font-size:22px;cursor:pointer;line-height:1;color:#111}
.qa-visual{min-height:640px;background:#f7f9f7;position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden}
.qa-visual:before{content:'';position:absolute;width:470px;height:470px;border-radius:50%;background:#d5e6e0;right:-160px;top:-120px}
.qa-visual img.qa-main{position:relative;max-width:78%;max-height:520px;object-fit:contain}
.qa-visual .qa-art{position:relative;font-size:120px}
.qa-thumbs{position:absolute;left:20px;bottom:18px;display:flex;gap:8px;z-index:1}
.qa-thumb{width:48px;height:48px;border:1px solid #fff;background:rgba(255,255,255,.6);display:grid;place-items:center;overflow:hidden;padding:0}
.qa-thumb img{width:100%;height:100%;object-fit:cover;display:block}
.qa-thumb-on{outline:1px solid #f05a24}
.qa-content{padding:46px 42px 32px;overflow:auto;color:#111;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif}
.qa-eyebrow{font:700 10px 'SFMono-Regular',Consolas,monospace;text-transform:uppercase;letter-spacing:.15em;color:#087f80;margin-bottom:12px}
.qa-content h1{font-family:Inter, system-ui, -apple-system, "Segoe UI", sans-serif;font-weight:400;letter-spacing:-.045em;margin:0;font-size:clamp(40px,4vw,58px);line-height:.9;max-width:420px;padding-right:22px}
.qa-rating{font-size:11px;color:#68716d;margin:16px 0 24px}
.qa-stars{color:#f05a24;letter-spacing:1px}
.qa-stars .qa-empty{color:#d8dfdb}
.qa-price{font-size:20px;font-weight:800;margin-bottom:18px}
.qa-price small{font-size:10px;font-weight:400;color:#68716d}
.qa-description{font-size:13px;line-height:1.8;color:#68716d;margin:0 0 22px}
.qa-label{font:700 10px 'SFMono-Regular',Consolas,monospace;text-transform:uppercase;letter-spacing:.08em;margin-bottom:10px}
.qa-sizes{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:20px}
.qa-size{padding:11px 13px;border:1px solid #d7dfda;background:#fff;font-size:11px;cursor:pointer;color:#111}
.qa-size.active{border:1px solid #087f80;background:#eff7f4}
.qa-actions{display:grid;grid-template-columns:90px 1fr;gap:10px}
.qa-quantity{display:flex;align-items:center;justify-content:space-around;border:1px solid #dfe5e1;min-height:46px}
.qa-quantity button{border:0;background:none;font-size:18px;cursor:pointer;color:#111}
.qa-add-btn{background:#111;color:#fff;border:0;font:700 10px 'SFMono-Regular',Consolas,monospace;text-transform:uppercase;letter-spacing:.08em;cursor:pointer;min-height:46px;padding:0 14px}
.qa-add-btn:disabled{opacity:.55;cursor:wait}
.qa-assurance{font-size:10px;color:#68716d;margin:13px 0 23px}
.qa-tabs{display:flex;gap:20px;border-bottom:1px solid #dfe5e1;padding-bottom:13px;font:10px 'SFMono-Regular',Consolas,monospace;text-transform:uppercase;color:#68716d}
.qa-tabs span:first-child{color:#087f80}
.qa-detail-copy{font-size:12px;line-height:1.7;color:#68716d;margin-top:14px}
.qa-back-link{border:0;background:none;color:#087f80;padding:0;margin:0 0 20px;cursor:pointer;font-size:12px;font-weight:700}
.qa-content h2{font-family:Inter, system-ui, -apple-system, "Segoe UI", sans-serif;font-weight:400;letter-spacing:-.045em;margin:0;font-size:39px;line-height:1;margin-bottom:10px}
.qa-lede{font-size:12px;color:#68716d;line-height:1.6;margin:0}
.qa-summary{display:flex;justify-content:space-between;gap:14px;padding:15px 0;border-top:1px solid #dfe5e1;border-bottom:1px solid #dfe5e1;font-size:13px;margin:18px 0}
.qa-or{display:flex;align-items:center;gap:12px;color:#929a95;font:700 10px 'SFMono-Regular',Consolas,monospace;letter-spacing:.12em;margin:16px 0}
.qa-or:before,.qa-or:after{content:"";height:1px;background:#dfe5e1;flex:1}
.qa-field{width:100%;border:1px solid #d8dfdb;border-radius:8px;padding:12px;font:13px Inter,system-ui,sans-serif;color:#111;margin-bottom:11px;background:#fff}
.qa-field:focus{outline:2px solid #b8d9d2;border-color:#087f80}
.qa-pay-now{width:100%;padding:15px;border:0;border-radius:5px;background:#f05a24;color:#fff;font-weight:800;cursor:pointer;font-size:14px}
.qa-paypal-btn{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;height:48px;margin-top:12px;border:0;border-radius:8px;background:#FFC439;color:#003087;font-size:15px;font-weight:600;cursor:pointer}
.qa-paypal-btn:disabled{opacity:.6;cursor:wait}
.qa-paypal-btn strong{font-weight:800;font-style:italic}
.qa-modal .qa-add-btn{color:#fff}
.qa-modal .qa-pay-now{color:#fff}
.qa-pay-now:disabled{opacity:.65;cursor:wait}
.qa-status{margin-top:12px;padding:11px;background:#edf7f2;color:#155e4a;font-size:12px;line-height:1.5}
.qa-status.err{background:#fdecea;color:#8c2b1d}
.qa-safe{font-size:10px;text-align:center;color:#68716d;margin-top:12px}
.qa-success-ic{width:58px;height:58px;border-radius:50%;background:#e6f3ef;color:#087f80;display:grid;place-items:center;font-size:28px;margin-bottom:18px}
@media(max-width:850px){.qa-modal{grid-template-columns:1fr;max-width:620px}.qa-visual{min-height:300px}.qa-visual img.qa-main{max-height:260px}.qa-content{padding:30px 26px}.qa-content h1{font-size:44px}}
@media(max-width:600px){.qa-shade{padding:0}.qa-modal{max-height:100vh;max-height:100dvh;width:100%;display:block}.qa-visual{min-height:235px}.qa-thumbs{left:12px;bottom:10px}.qa-thumb{width:36px;height:36px}.qa-content{padding:27px 22px}.qa-content h1{font-size:42px}.qa-close{right:12px;top:12px}.qa-pay-options{gap:7px}}
`

type View = "product" | "payment" | "success"

const money = (cents: number) => formatCents(cents)
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function Stars({ avg, count }: { avg?: number | null; count?: number }) {
  const filled = avg != null && count ? Math.max(0, Math.min(5, Math.round(avg))) : 0
  return (
    <div className="qa-rating">
      <span className="qa-stars" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((i) => (
          <span key={i} className={i <= filled ? undefined : "qa-empty"}>
            ★
          </span>
        ))}
      </span>{" "}
      {avg != null && count ? `${avg.toFixed(1)} · ${count} review${count === 1 ? "" : "s"}` : null}
    </div>
  )
}

// ---- Stripe inners (rendered inside <Elements>) ---------------------------

function CardPayInner({
  totalCents,
  email,
  orderId,
  onSuccess,
  onError,
}: {
  totalCents: number
  email: string
  orderId: string
  onSuccess: () => void
  onError: (msg: string) => void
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
          // Redirect methods (PayPal, Klarna…) authenticate off-page
          // and return to the shop's confirmation, same as the PDP.
          confirmParams: {
            return_url: `${window.location.origin}/shop?checkout=success&order_id=${orderId}`,
          },
          redirect: "if_required",
        })
        if (error) {
          onError(error.message || "Payment failed. Please try again.")
          setBusy(false)
          return
        }
        if (paymentIntent && paymentIntent.status === "succeeded") {
          onSuccess()
        } else {
          onError("Payment is still processing. We'll email you when it completes.")
          setBusy(false)
        }
      }}
    >
      {/* Same billing-defaults rule as /checkout: the guest email the
          shopper just typed pre-fills the form (and Link), and the
          billing country pins to US instead of Stripe's locale/IP
          heuristic (which preselected Brazil on a US order in testing).
          The modal collects no street address, so country + email are
          the defaults it can honestly supply. */}
      <PaymentElement
        options={{
          layout: "tabs",
          defaultValues: {
            billingDetails: {
              email: email || undefined,
              address: { country: "US" },
            },
          },
        }}
      />
      <button className="qa-pay-now" type="submit" disabled={!stripe || busy} style={{ marginTop: 14 }}>
        {busy ? "Processing…" : `Pay ${money(totalCents)}`}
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
  onError: (msg: string) => void
  onNoWallets: () => void
}) {
  const stripe = useStripe()
  const elements = useElements()
  return (
    <ExpressCheckoutElement
      options={{
        buttonHeight: 48,
        // The PDP buy box's proven configuration — every wallet Stripe
        // offers this buyer, PayPal included (it authenticates in
        // Stripe's PayPal flow and returns, like Google Pay).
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
        if (!availablePaymentMethods || Object.keys(availablePaymentMethods).length === 0) {
          onNoWallets()
        }
      }}
      onConfirm={async (event: any) => {
        if (!stripe || !elements) return
        // The wallet's shipping details ride the confirmation onto
        // the PaymentIntent; the webhook writes them onto the order
        // (quick checkout collects no address of its own).
        const ship = event?.shippingAddress
        const { error, paymentIntent } = await stripe.confirmPayment({
          elements,
          confirmParams: {
            return_url: `${window.location.origin}/shop?checkout=success&order_id=${orderId}`,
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

// ---- The modal -------------------------------------------------------------

export function QuickAddModal() {
  const product = useQuickAdd((s) => s.product)
  const closeQuickAdd = useQuickAdd((s) => s.closeQuickAdd)

  const [view, setView] = useState<View>("product")
  const [qty, setQty] = useState(1)
  const [optionId, setOptionId] = useState<string | null>(null)
  const [email, setEmail] = useState("")
  const [intent, setIntent] = useState<{ clientSecret: string; orderId: string } | null>(null)
  const [intentBusy, setIntentBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [noWallets, setNoWallets] = useState(false)
  const [paypalBusy, setPaypalBusy] = useState(false)
  const [successOrderId, setSuccessOrderId] = useState<string | null>(null)

  // Reset every time a new product opens the modal.
  useEffect(() => {
    if (!product) return
    setView("product")
    setQty(1)
    setOptionId(product.options?.[0]?.id ?? null)
    setIntent(null)
    setError(null)
    setNoWallets(false)
    setSuccessOrderId(null)
  }, [product])

  // Scroll lock while open — with scrollbar-width compensation on the
  // body padding so the page behind does not shift when the scrollbar
  // disappears (his design: the sheet opens over a still page).
  useEffect(() => {
    if (!product) return
    const prevOverflow = document.body.style.overflow
    const prevPad = document.body.style.paddingRight
    const scrollbar = window.innerWidth - document.documentElement.clientWidth
    document.body.style.overflow = "hidden"
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeQuickAdd()
    }
    window.addEventListener("keydown", onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      document.body.style.paddingRight = prevPad
      window.removeEventListener("keydown", onKey)
    }
  }, [product, closeQuickAdd])

  const selectedOption = useMemo(
    () => product?.options?.find((o) => o.id === optionId) ?? product?.options?.[0] ?? null,
    [product, optionId],
  )
  const unitCents = selectedOption?.priceCents ?? product?.priceCents ?? null
  const totalCents = unitCents != null ? unitCents * qty : null
  const buyProductId = selectedOption?.id ?? product?.id ?? ""

  // PayPal checkout (owner directive 2026-10-24): a buyer who wants
  // PayPal does it from this modal — it runs the regular hosted Stripe
  // flow restricted to PayPal (/api/shop/checkout with paypalOnly),
  // which goes through the user authentication process: a signed-out
  // buyer is handed to sign-in first and returns to finish.
  const payWithPayPal = async () => {
    setError(null)
    setPaypalBusy(true)
    try {
      const res = await fetch("/api/shop/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          items: [{ productId: buyProductId, quantity: qty }],
          paypalOnly: true,
        }),
      })
      if (res.status === 401) {
        window.location.href = `/access-customer?redirect=${encodeURIComponent(window.location.pathname)}`
        return
      }
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) throw new Error(data.error || "PayPal checkout is unavailable right now.")
      window.location.href = data.url
    } catch (e: any) {
      setError(e?.message || "PayPal checkout is unavailable right now.")
      setPaypalBusy(false)
    }
  }
  const emailValid = EMAIL_RE.test(email.trim())
  const stripePromise = useMemo(() => getStripePromise(), [])

  // Create (or re-create) the unified PaymentIntent when the payment
  // view has everything it needs: a valid guest email and a changed
  // product/qty/email key. UNIFIED: the modal rides the same intent
  // route as the bag checkout (source: "quick_checkout") — the retired
  // /api/shop/express-checkout dialect is gone.
  const intentKey = `${buyProductId}|${qty}|${email.trim().toLowerCase()}`
  const intentKeyRef = useRef<string>("")
  useEffect(() => {
    if (!product || view !== "payment" || !emailValid || !stripePromise) return
    if (intentKeyRef.current === intentKey && intent) return
    setIntentBusy(true)
    setError(null)
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/shop/checkout/intent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            items: [{ productId: buyProductId, quantity: qty }],
            email: email.trim(),
            source: "quick_checkout",
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data.clientSecret) throw new Error(data.error || "Checkout is unavailable right now.")
        intentKeyRef.current = intentKey
        setIntent({ clientSecret: data.clientSecret, orderId: data.orderId })
      } catch (e: any) {
        setError(e?.message || "Checkout is unavailable right now.")
      } finally {
        setIntentBusy(false)
      }
    }, 450)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product, view, emailValid, intentKey, stripePromise])

  if (!product) return null

  const orderRef = successOrderId
    ? `ORD-${successOrderId.replace(/-/g, "").slice(0, 8).toUpperCase()}`
    : null

  const handleSuccess = (orderId: string | null) => {
    setSuccessOrderId(orderId || intent?.orderId || null)
    setView("success")
  }

  return (
    <div
      className="qa-shade"
      role="dialog"
      aria-modal="true"
      aria-label={`Quick checkout ${product.name}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeQuickAdd()
      }}
    >
      <style>{QA_CSS}</style>
      <section className="qa-modal">
        <button className="qa-close" aria-label="Close quick checkout" onClick={closeQuickAdd}>
          ×
        </button>

        {/* ------------ visual ------------ */}
        <div className="qa-visual" aria-hidden={view !== "product"}>
          {product.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="qa-main" src={product.image} alt="" />
          ) : (
            <div className="qa-art">🐾</div>
          )}
          {product.image ? (
            <div className="qa-thumbs" aria-hidden="true">
              <span className="qa-thumb qa-thumb-on">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={product.image} alt="" />
              </span>
            </div>
          ) : null}
        </div>

        {/* ------------ content ------------ */}
        <div className="qa-content">
          {view === "success" ? (
            <div>
              <div className="qa-success-ic">✓</div>
              <div className="qa-eyebrow">Quick checkout</div>
              <h2>Order confirmed.</h2>
              <p className="qa-lede" style={{ marginTop: 10 }}>
                Your payment is complete{orderRef ? ` — order ${orderRef}` : ""}. A receipt is on its way to{" "}
                {email.trim() || "your email"}.
              </p>
              <div className="qa-actions" style={{ gridTemplateColumns: "1fr", marginTop: 26 }}>
                <button className="qa-add-btn" onClick={closeQuickAdd}>
                  Done
                </button>
              </div>
              <div className="qa-safe">🔒 Secure checkout · Payment details protected by your payment provider</div>
            </div>
          ) : view === "product" ? (
            <div>
              <div className="qa-eyebrow">{product.category || "Shop"}</div>
              <h1>{product.name}</h1>
              <Stars avg={product.ratingAvg} count={product.ratingCount} />
              <div className="qa-price">
                {unitCents != null ? money(unitCents) : product.priceCents === null ? "—" : ""}{" "}
                <small>tax included</small>
              </div>
              {product.description ? <p className="qa-description">{product.description}</p> : null}

              {product.options && product.options.length > 0 ? (
                <>
                  <div className="qa-label">Choose your option</div>
                  <div className="qa-sizes">
                    {product.options.map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        className={`qa-size${o.id === selectedOption?.id ? " active" : ""}`}
                        onClick={() => setOptionId(o.id)}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                </>
              ) : null}

              <div className="qa-actions">
                <div className="qa-quantity">
                  <button type="button" aria-label="Decrease quantity" onClick={() => setQty((q) => Math.max(1, q - 1))}>
                    −
                  </button>
                  <span>{qty}</span>
                  <button type="button" aria-label="Increase quantity" onClick={() => setQty((q) => Math.min(99, q + 1))}>
                    +
                  </button>
                </div>
                {unitCents != null ? (
                  <button
                    type="button"
                    className="qa-add-btn" style={{ color: "#fff" }}
                    onClick={() => {
                      setError(null)
                      setView("payment")
                    }}
                  >
                    Checkout now · {money(totalCents ?? 0)} ↗
                  </button>
                ) : product.slug ? (
                  <Link href={`/products/${product.slug}`} className="qa-add-btn" style={{ display: "grid", placeItems: "center", textDecoration: "none" }} onClick={closeQuickAdd}>
                    View product ↗
                  </Link>
                ) : (
                  <button type="button" className="qa-add-btn" disabled>
                    Checkout now ↗
                  </button>
                )}
              </div>
              <div className="qa-assurance">✓ Clear pricing · ✓ Guest checkout · ✓ Secure payment</div>

              <div className="qa-tabs">
                <span>Details</span>
                <span>Shipping</span>
                <span>Reviews</span>
              </div>
              <p className="qa-detail-copy">
                Choose the size that suits your routine. Always review the manufacturer label and feeding guidance for
                your individual animal.
              </p>
            </div>
          ) : (
            <div>
              <button type="button" className="qa-back-link" onClick={() => setView("product")}>
                ← Back to product
              </button>
              <div className="qa-eyebrow">Quick checkout</div>
              <h2>Your cart.</h2>
              <p className="qa-lede">Your selected item is in the cart. Choose a payment method to continue to checkout.</p>
              <div className="qa-summary">
                <span>
                  {product.name}
                  {selectedOption ? ` · ${selectedOption.label}` : ""} × {qty}
                </span>
                <strong>{totalCents != null ? money(totalCents) : "—"}</strong>
              </div>

              <div className="qa-label">Pay with wallet, PayPal, or card</div>

              <input
                className="qa-field"
                type="email"
                placeholder="Email address"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-label="Email address"
              />

              <button
                type="button"
                className="qa-paypal-btn"
                disabled={paypalBusy}
                onClick={() => void payWithPayPal()}
              >
                {paypalBusy ? (
                  "Taking you to PayPal…"
                ) : (
                  <>
                    Checkout with <strong>PayPal</strong>
                  </>
                )}
              </button>

              {!stripePromise ? (
                <div className="qa-status err">Payments are unavailable right now.</div>
              ) : !emailValid ? (
                <p className="qa-lede">Enter your email above to continue — it's where your receipt goes.</p>
              ) : intentBusy && !intent ? (
                <p className="qa-lede">Preparing secure payment…</p>
              ) : intent ? (
                <Elements
                  key={intent.clientSecret}
                  stripe={stripePromise}
                  options={{ clientSecret: intent.clientSecret, appearance: { variables: { borderRadius: "8px" } } }}
                >
                  {/* ONE intent, ONE surface: the wallet row first,
                      then the Payment Element for card + the rest. */}
                  {!noWallets ? (
                    <>
                      <ExpressPayInner
                        orderId={intent.orderId}
                        onSuccess={() => handleSuccess(intent.orderId)}
                        onError={setError}
                        onNoWallets={() => setNoWallets(true)}
                      />
                      <div className="qa-or">OR PAY ANOTHER WAY</div>
                    </>
                  ) : null}
                  <CardPayInner
                    totalCents={totalCents ?? 0}
                    email={email.trim()}
                    orderId={intent.orderId}
                    onSuccess={() => handleSuccess(intent.orderId)}
                    onError={setError}
                  />
                </Elements>
              ) : null}

              {error ? <div className="qa-status err">{error}</div> : null}
              <div className="qa-safe">🔒 Secure checkout · Payment details protected by your payment provider</div>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
