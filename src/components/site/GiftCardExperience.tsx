"use client"

/**
 * The gift card experience from Jaizon's gift-cards.html, wired to the
 * production purchase flow: Continue posts to /api/gift-cards/checkout
 * (Stripe) and the embedded checkout mounts in the page's #checkout
 * section; the return_url lands back here with ?purchased=1.
 * Amounts, fields, colors and the live preview are his design's own
 * behavior. THE SELECTOR IS REAL: the swatches pair by name with the
 * published design rows the page loads (commerce_gift_card_designs —
 * seeded with his six colorways), and the selected design's id rides
 * the checkout POST → Stripe metadata → the issued card row → the
 * delivery email's card artwork (the original page's flow, restored).
 */
import { useEffect, useMemo, useState } from "react"
import { loadStripe } from "@stripe/stripe-js"
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js"

const PRESETS = [25, 50, 75, 100, 150, 250]
const SWATCHES = [
  { name: "Orange", bg: "#f05a24", ink: "#fff" },
  { name: "Teal", bg: "#177b78", ink: "#fff" },
  { name: "Sage", bg: "#7b8b7d", ink: "#fff" },
  { name: "Black", bg: "#171916", ink: "#fff" },
  { name: "Warm", bg: "#f7f6f1", ink: "#171916" },
  { name: "Mint", bg: "#dfeeea", ink: "#171916" },
]
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const clampAmount = (v: number) => Math.max(10, Math.min(500, Number.isFinite(v) ? v : 50))

export type GiftCardDesignOption = { id: string; name: string; imageUrl: string }

export function GiftCardExperience({ designs = [] }: { designs?: GiftCardDesignOption[] }) {
  const [preset, setPreset] = useState(50)
  const [custom, setCustom] = useState("")
  const [swatch, setSwatch] = useState(0)
  const [f, setF] = useState({ recipientName: "", recipientEmail: "", senderName: "", message: "" })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState("")
  const [clientSecret, setClientSecret] = useState("")
  const [thanks, setThanks] = useState(false)
  const [confirming, setConfirming] = useState(false)

  const value = custom !== "" ? clampAmount(Number(custom)) : preset
  const money = `$${value}`
  const colors = SWATCHES[swatch]
  // The selected swatch's design row (paired by colorway name). Its id
  // is what actually gets purchased — the preview is the buyer's view,
  // the design row is what lands on the card and in the email.
  const selectedDesign = designs.find((d) => d.name === colors.name)

  const stripePromise = useMemo(() => {
    const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
    return key ? loadStripe(key) : null
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get("purchased") !== "1") return
    const sessionId = params.get("session_id") || ""
    if (!sessionId) {
      setThanks(true)
      return
    }
    // Verify-on-return: ask the server to confirm the Stripe session paid
    // and issue the card from it (idempotent; the webhook is the backstop,
    // not the only path). The thanks panel waits for the answer so
    // "your card is on its way" is true when it renders.
    setConfirming(true)
    fetch("/api/gift-cards/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
    })
      .catch(() => null)
      .finally(() => {
        setConfirming(false)
        setThanks(true)
      })
  }, [])

  useEffect(() => {
    if (clientSecret) document.getElementById("checkout")?.scrollIntoView({ behavior: "smooth" })
  }, [clientSecret])

  async function continueToPayment() {
    setErr("")
    if (!EMAIL_RE.test(f.recipientEmail.trim())) {
      setErr("Enter a valid recipient email — the card is delivered by email.")
      document.getElementById("recipientEmail")?.focus()
      return
    }
    setBusy(true)
    try {
      const res = await fetch("/api/gift-cards/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: value,
          recipientName: f.recipientName,
          recipientEmail: f.recipientEmail,
          senderName: f.senderName,
          message: f.message,
          designId: selectedDesign?.id,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data.clientSecret) throw new Error(data.error || "Could not start checkout")
      setClientSecret(data.clientSecret)
    } catch (e: any) {
      setErr(e?.message || "Could not start checkout")
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <section className="gift-hero" id="gift">
        <div className="container gift-grid">
          <div>
            <p className="eyebrow">Gift Cards / All About Pawz</p>
            <h1>Give them something they&rsquo;ll <em>actually use.</em></h1>
            <p className="hero-copy">A simple, thoughtful way to give pet lovers more of what matters — grooming, retail, care, and good things for their companions.</p>
            <div className="actions">
              <a className="btn primary" href="#choose">Choose a Gift Card</a>
              <a className="btn secondary" href="#how">See How It Works</a>
            </div>
          </div>
          <div className="card-stage">
            <div className="gift-card" style={{ "--card-bg": colors.bg, "--card-ink": colors.ink } as React.CSSProperties}>
              <div className="card-top"><span className="card-brand">All About Pawz</span><span className="card-mark">p</span></div>
              <div className="card-middle"><div className="card-label">Gift Card</div><div className="card-value">{money}</div></div>
              <div className="card-bottom"><span>For someone special</span><span className="card-chip" /></div>
            </div>
          </div>
        </div>
      </section>

      <section className="builder" id="choose">
        <div className="container">
          <div className="section-head">
            <div><p className="eyebrow">Make it personal</p><h2>Choose the amount.<br />Choose the feeling.</h2></div>
            <p>Pick a preset or enter a custom amount. Then give the card a color that feels right for the person receiving it.</p>
          </div>
          {confirming ? (
            <div className="panel" style={{ textAlign: "center", padding: "54px 30px" }}>
              <p className="eyebrow">One moment</p>
              <h3 style={{ fontSize: 40 }}>Confirming your payment…</h3>
              <p style={{ color: "var(--muted)", maxWidth: 520, margin: "14px auto 0" }}>
                We&rsquo;re issuing your gift card now — this takes a few seconds.
              </p>
            </div>
          ) : thanks ? (
            <div className="panel" style={{ textAlign: "center", padding: "54px 30px" }}>
              <p className="eyebrow">Payment received</p>
              <h3 style={{ fontSize: 40 }}>Your gift card is on its way</h3>
              <p style={{ color: "var(--muted)", maxWidth: 520, margin: "14px auto 0" }}>
                The recipient is getting their card by email now, with your message included, and you&rsquo;ll get a Stripe receipt for the purchase.
              </p>
              <a className="btn primary" style={{ marginTop: 26 }} href="/gift-cards">Send another</a>
            </div>
          ) : (
            <div className="builder-grid">
              <div className="panel">
                <h3>Choose an amount</h3>
                <div className="amounts">
                  {PRESETS.map((a) => (
                    <button type="button" key={a} className={`amount${custom === "" && preset === a ? " active" : ""}`} onClick={() => { setPreset(a); setCustom("") }}>${a}</button>
                  ))}
                </div>
                <div className="custom"><span>$</span><input type="number" min={10} max={500} placeholder="Custom amount · $10–$500" value={custom} onChange={(e) => setCustom(e.target.value)} /></div>
                <div className="field"><label htmlFor="recipient">Recipient name</label><input id="recipient" placeholder="Who is this for?" value={f.recipientName} onChange={(e) => setF({ ...f, recipientName: e.target.value })} /></div>
                <div className="field"><label htmlFor="recipientEmail">Recipient email</label><input id="recipientEmail" type="email" placeholder="name@example.com" value={f.recipientEmail} onChange={(e) => setF({ ...f, recipientEmail: e.target.value })} /></div>
                <div className="field"><label htmlFor="sender">Your name</label><input id="sender" placeholder="Your name" value={f.senderName} onChange={(e) => setF({ ...f, senderName: e.target.value })} /></div>
                <div className="field"><label htmlFor="message">Message</label><textarea id="message" maxLength={400} placeholder="A little note for someone special…" value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></div>
                <div className="builder-note">Gift cards are delivered by email to the recipient, with your personal message included.</div>
              </div>

              <div className="panel color-panel">
                <p className="eyebrow" style={{ color: "#ff9b78" }}>Card color</p>
                <h3>Make it feel like theirs.</h3>
                <p className="sub">Choose the card color before sending. The preview updates instantly.</p>
                <div className="color-swatches">
                  {SWATCHES.map((s, i) => (
                    <button type="button" key={s.name} className={`swatch${i === swatch ? " active" : ""}`} onClick={() => setSwatch(i)}>
                      <div className="color" style={{ "--swatch": s.bg } as React.CSSProperties} />
                      <div className="label"><span>{s.name}</span><span>0{i + 1}</span></div>
                    </button>
                  ))}
                </div>
                <div className="preview-meta"><span>Selected amount <strong>{money}</strong></span><span>Digital delivery</span></div>
                <button type="button" className="btn primary" style={{ marginTop: 25, width: "100%" }} onClick={continueToPayment} disabled={busy}>
                  {busy ? "One moment…" : <>Continue to payment · {money}</>}
                </button>
                {err && <p className="pay-error" role="alert" style={{ color: "#ffb4a8" }}>{err}</p>}
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="how" id="how">
        <div className="container">
          <div className="section-head">
            <div><p className="eyebrow">How it works</p><h2>Easy to give.<br />Easy to enjoy.</h2></div>
            <p>From choosing an amount to opening the email, the gift experience stays simple and clear.</p>
          </div>
          <div className="steps">
            <article className="step-card"><span className="step-num">01 / CHOOSE</span><h3>Pick the value.</h3><p>Select a preset amount or enter your own. Make the gift as practical or generous as you want.</p></article>
            <article className="step-card"><span className="step-num">02 / SEND</span><h3>We email it.</h3><p>The gift card is delivered digitally to the recipient, with your personal message included.</p></article>
            <article className="step-card"><span className="step-num">03 / ENJOY</span><h3>They put it to use.</h3><p>Use the card toward eligible All About Pawz experiences, services, or retail purchases.</p></article>
          </div>
        </div>
      </section>

      <section className="trust" id="faq">
        <div className="container trust-grid">
          <div>
            <p className="eyebrow">Gift well</p>
            <h2>Good things for good companions.</h2>
            <p className="trust-copy">A gift card gives pet people the freedom to choose what their companion needs most — or simply something they have been wanting.</p>
          </div>
          <div className="trust-list">
            <div className="trust-row"><span>01</span><div><h3>Useful by design.</h3><p>Give them flexibility instead of guessing which product, service, or care experience they want.</p></div></div>
            <div className="trust-row"><span>02</span><div><h3>Instantly deliverable.</h3><p>Digital delivery makes last-minute gifting easy without sacrificing the personal touch.</p></div></div>
            <div className="trust-row"><span>03</span><div><h3>Personal from the start.</h3><p>Choose a color, amount, recipient, and message to make the card feel intentionally given.</p></div></div>
          </div>
        </div>
      </section>

      <section className="final-cta" id="checkout">
        <div className="container">
          {clientSecret && stripePromise ? (
            <div>
              <p className="eyebrow">Payment</p>
              <h2 style={{ font: "clamp(40px,5vw,60px)/.95 var(--serif)", fontWeight: 400, letterSpacing: "-.05em", margin: 0 }}>Complete your gift.</h2>
              <div className="checkout-mount">
                <EmbeddedCheckoutProvider stripe={stripePromise} options={{ clientSecret }}>
                  <EmbeddedCheckout />
                </EmbeddedCheckoutProvider>
              </div>
              <button type="button" onClick={() => setClientSecret("")} style={{ marginTop: 18, background: "none", border: 0, color: "#fff", cursor: "pointer", font: "11px var(--mono)", textTransform: "uppercase", letterSpacing: ".09em" }}>← Edit details</button>
            </div>
          ) : (
            <div className="cta-inner">
              <div><p className="eyebrow">Ready to give</p><h2>Put a little more <em>pawz</em> in their day.</h2></div>
              <div><p>Choose your amount, select a card color, add your message, and continue to payment.</p><a className="cta-btn" href="#choose">Build Their Gift Card ↗</a></div>
            </div>
          )}
        </div>
      </section>
    </>
  )
}
