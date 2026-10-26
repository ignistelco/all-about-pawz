"use client"

import { useEffect, useMemo, useState } from "react"
import { loadStripe } from "@stripe/stripe-js"
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js"

const PRESETS = [25, 50, 75, 100, 150, 250]
const field = "mt-1 w-full rounded-lg border border-gold/30 bg-white px-3 py-2.5 text-sm text-ink focus:border-gold-deep focus:outline-none"

type Design = { id: string; name: string; imageUrl: string }

export function GiftCardForm({ designs = [] }: { designs?: Design[] }) {
  const [designId, setDesignId] = useState<string>(designs[0]?.id || "")
  const design = designs.find((d) => d.id === designId)
  const [amount, setAmount] = useState<number>(50)
  const [custom, setCustom] = useState("")
  const [f, setF] = useState({ recipientName: "", recipientEmail: "", senderName: "", buyerEmail: "", message: "" })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState("")
  const [clientSecret, setClientSecret] = useState("")
  const [thanks, setThanks] = useState(false)
  const value = custom ? Number(custom) : amount

  const stripePromise = useMemo(() => {
    const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
    return key ? loadStripe(key) : null
  }, [])

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("purchased") === "1") setThanks(true)
  }, [])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setErr("")
    try {
      const res = await fetch("/api/gift-cards/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...f, amount: value, designId: designId || undefined }),
      })
      const data = await res.json()
      if (!res.ok || !data.clientSecret) throw new Error(data.error || "Could not start checkout")
      setClientSecret(data.clientSecret)
    } catch (e: any) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (thanks) {
    return (
      <div className="mt-10 rounded-2xl border border-gold/30 bg-cream/30 p-10 text-center">
        <p className="text-4xl">🐾</p>
        <h2 className="mt-3 font-display text-3xl text-ink">Your gift card is on its way</h2>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-ink-soft">
          Payment received. The recipient is getting their card by email now, and you’ll get a Stripe receipt at the address you entered.
        </p>
        <a href="/gift-cards" className="mt-6 inline-flex rounded-full border border-border bg-white px-6 py-3 text-sm font-bold text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5">Send another</a>
      </div>
    )
  }

  const valid = value >= 10 && value <= 500
  return (
    <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,420px)_1fr]">
      <div className="lg:sticky lg:top-24 lg:self-start">
        <div
          className="relative aspect-[1.586/1] overflow-hidden rounded-2xl bg-gradient-to-br from-gold-deep via-gold-deep to-ink bg-cover bg-center p-6 text-cream shadow-xl"
          style={design ? { backgroundImage: `url(${design.imageUrl})` } : undefined}
        >
          {design ? <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/55 to-transparent" /> : (<><div className="absolute -right-10 -top-10 h-44 w-44 rounded-full bg-white/10" /><div className="absolute -bottom-16 -left-8 h-48 w-48 rounded-full bg-white/5" /></>)}
          <p className="relative text-xs font-bold uppercase tracking-[0.25em] opacity-90">All About Pawz</p>
          <p className="relative mt-1 text-[11px] uppercase tracking-widest opacity-70">Gift Card</p>
          <p className="absolute bottom-14 left-6 font-display text-5xl">${valid ? value : "—"}</p>
          <p className="absolute bottom-6 left-6 right-6 truncate text-sm opacity-90">
            {f.recipientName ? `For ${f.recipientName}` : "For someone special"}
            {f.senderName ? ` · from ${f.senderName}` : ""}
          </p>
          <span className="absolute right-6 top-6 text-2xl">🐾</span>
        </div>
        {designs.length > 1 && (
          <div className="mt-4 grid grid-cols-4 gap-2">
            {designs.map((d) => (
              <button type="button" key={d.id} onClick={() => setDesignId(d.id)} aria-label={d.name} className={`overflow-hidden rounded-lg border-2 ${d.id === designId ? "border-gold-deep" : "border-transparent"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={d.imageUrl} alt={d.name} className="aspect-[1.586/1] w-full object-cover" />
              </button>
            ))}
          </div>
        )}
        {f.message && <p className="mt-4 rounded-lg bg-cream/40 p-4 text-sm italic text-ink-soft">“{f.message}”</p>}
        <p className="mt-4 text-xs text-ink-soft">Emailed instantly · Redeemable in store for grooming and retail · Secure payment by Stripe</p>
      </div>

      <div>
        {clientSecret && stripePromise ? (
          <div>
            <button type="button" onClick={() => setClientSecret("")} className="mb-4 text-sm font-semibold text-gold-deep hover:underline">← Edit details</button>
            <EmbeddedCheckoutProvider stripe={stripePromise} options={{ clientSecret }}>
              <EmbeddedCheckout />
            </EmbeddedCheckoutProvider>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-6">
            <div>
              <h2 className="text-lg font-bold text-ink">Choose an amount</h2>
              <div className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-6">
                {PRESETS.map((a) => (
                  <button
                    type="button"
                    key={a}
                    onClick={() => { setAmount(a); setCustom("") }}
                    className={`rounded-xl border-2 py-3 text-lg font-bold text-ink transition ${!custom && amount === a ? "border-gold-deep bg-cream/40" : "border-gold/30 hover:border-gold-deep"}`}
                  >
                    ${a}
                  </button>
                ))}
              </div>
              <label className="mt-3 block text-sm text-ink-soft">
                Or enter an amount ($10–$500)
                <input type="number" min={10} max={500} step="1" value={custom} onChange={(e) => setCustom(e.target.value)} className={field} />
              </label>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm text-ink-soft">Recipient name<input required value={f.recipientName} onChange={(e) => setF({ ...f, recipientName: e.target.value })} className={field} /></label>
              <label className="text-sm text-ink-soft">Recipient email<input required type="email" value={f.recipientEmail} onChange={(e) => setF({ ...f, recipientEmail: e.target.value })} className={field} /></label>
              <label className="text-sm text-ink-soft">Your name<input required value={f.senderName} onChange={(e) => setF({ ...f, senderName: e.target.value })} className={field} /></label>
              <label className="text-sm text-ink-soft">Your email (receipt)<input required type="email" value={f.buyerEmail} onChange={(e) => setF({ ...f, buyerEmail: e.target.value })} className={field} /></label>
            </div>
            <label className="block text-sm text-ink-soft">Message (optional)<textarea maxLength={400} rows={3} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} className={field} /></label>
            {err && <p role="alert" className="text-sm font-semibold text-red-700">{err}</p>}
            <button disabled={busy || !valid} className="w-full rounded-full border border-border bg-white px-6 py-3.5 text-sm font-bold text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-50">
              {busy ? "One moment…" : `Continue to payment · $${valid ? value : 0}`}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
