"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { Check, Tag, X } from "@phosphor-icons/react"
import { useCart, formatCents } from "@/lib/wizard/cart-store"

// ---------------------------------------------------------------------------
// PromoField — the bag's offer surface, shared by /shop/bag and the
// checkout wizard's Bag step:
//   • No offer attached → a code field. APPLY validates the code against
//     the server (prices are resolved server-side — never from the
//     client) and attaches it to the persisted bag.
//   • Offer attached (from here or from the Offers page) → an
//     "Offer applied" chip with the quoted savings and a REMOVE control.
// The quote is re-fetched whenever the bag or the attached code changes,
// so an offer that stops applying (expired, items removed) surfaces its
// refusal here instead of failing silently at checkout. Checkout itself
// re-validates the code server-side — this quote is display-only.
// ---------------------------------------------------------------------------

type Quote = { discountCents: number } | { refusal: string }

// Keyed quote cache — the bag totals, this field, and the review step
// can all ask for the same quote without tripling the requests.
const quoteCache = new Map<string, { at: number; promise: Promise<Quote> }>()

function fetchQuote(key: string, code: string, items: { productId: string; quantity: number }[]): Promise<Quote> {
  const hit = quoteCache.get(key)
  if (hit && Date.now() - hit.at < 5000) return hit.promise
  const promise = fetch("/api/shop/coupon/validate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, items }),
  })
    .then((r) => r.json())
    .then((d): Quote =>
      d?.applied
        ? { discountCents: Number(d.discountCents || 0) }
        : { refusal: String(d?.message || "This offer can't be applied to your bag.") },
    )
    .catch((): Quote => ({ refusal: "We couldn't check that offer — please try again." }))
  quoteCache.set(key, { at: Date.now(), promise })
  return promise
}

export function useOfferQuote(): {
  discountCents: number
  refusal: string | null
  quoted: boolean
} {
  const items = useCart((s) => s.items)
  const appliedOffer = useCart((s) => s.appliedOffer)
  const [state, setState] = useState<{ key: string; quote: Quote } | null>(null)

  const itemsKey = items.map((i) => `${i.productId}x${i.quantity}`).join(",")
  const key = appliedOffer ? `${appliedOffer.code}|${itemsKey}` : ""

  useEffect(() => {
    if (!appliedOffer || items.length === 0) return
    let alive = true
    fetchQuote(key, appliedOffer.code, items.map((i) => ({ productId: i.productId, quantity: i.quantity })))
      .then((quote) => {
        if (alive) setState({ key, quote })
      })
    return () => {
      alive = false
    }
    // key captures items + code; the fetch reads the same values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  if (!appliedOffer) return { discountCents: 0, refusal: null, quoted: false }
  if (!state || state.key !== key) return { discountCents: 0, refusal: null, quoted: false }
  if ("refusal" in state.quote) return { discountCents: 0, refusal: state.quote.refusal, quoted: true }
  return { discountCents: state.quote.discountCents, refusal: null, quoted: true }
}

export function PromoField() {
  const s = useCart()
  const { discountCents, refusal } = useOfferQuote()
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const offer = s.appliedOffer

  const applyTypedCode = async () => {
    const typed = code.trim()
    if (!typed || busy) return
    setBusy(true)
    setMessage(null)
    try {
      const items = s.items.map((i) => ({ productId: i.productId, quantity: i.quantity }))
      const res = await fetch("/api/shop/coupon/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: typed, items }),
      })
      const d = await res.json()
      if (d?.applied) {
        s.setOffer({ code: String(d.code || typed).toUpperCase(), label: String(d.label || typed) })
        setCode("")
      } else {
        setMessage(String(d?.message || "This offer can't be applied to your bag."))
      }
    } catch {
      setMessage("We couldn't check that code — please try again.")
    } finally {
      setBusy(false)
    }
  }

  if (offer) {
    return (
      <div className="border border-neutral-200/30 bg-white-deep px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Check size={13} weight="bold" className="shrink-0 text-[#0A0A0A]" />
          <p className="min-w-0 flex-1 text-[12px] text-ink-soft">
            Offer applied — <span className="font-bold text-ink">{offer.label}</span>
            <span className="ml-1.5 text-[10.5px] tracking-[0.08em]">({offer.code})</span>
            {discountCents > 0 && (
              <span className="ml-1.5 font-bold text-[#0A0A0A]">saves {formatCents(discountCents)}</span>
            )}
          </p>
          <button
            type="button"
            onClick={() => {
              s.setOffer(null)
              setMessage(null)
            }}
            className="inline-flex items-center gap-1 text-[10px] font-bold tracking-[0.12em] text-ink-soft transition-colors hover:text-red-600"
            aria-label={`Remove offer ${offer.code}`}
          >
            <X size={10} weight="bold" /> REMOVE
          </button>
        </div>
        {refusal && <p className="mt-1.5 text-[11px] text-red-700">{refusal}</p>}
      </div>
    )
  }

  return (
    <div>
      <div className="flex items-stretch gap-2">
        <div className="relative flex-1">
          <Tag size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" />
          <input
            ref={inputRef}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault()
                applyTypedCode()
              }
            }}
            placeholder="Promo or offer code"
            aria-label="Promo or offer code"
            className="w-full border border-neutral-200/35 bg-white py-2.5 pl-9 pr-3 text-[12.5px] text-ink placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-[#0A0A0A]"
          />
        </div>
        <button
          type="button"
          onClick={applyTypedCode}
          disabled={busy || !code.trim()}
          className="inline-flex items-center justify-center border border-border bg-white px-4 text-[11px] font-bold tracking-[0.12em] text-brand-teal transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? "CHECKING…" : "APPLY"}
        </button>
      </div>
      {message && <p className="mt-1.5 text-[11px] text-red-700">{message}</p>}
      <p className="mt-1.5 text-[10.5px] text-ink-soft">
        Shopping a deal?{" "}
        <Link href="/offers" className="font-bold text-ink underline decoration-neutral-300 underline-offset-2 hover:decoration-black">
          See current offers
        </Link>{" "}
        — one click attaches it to your bag, no code to remember.
      </p>
    </div>
  )
}
