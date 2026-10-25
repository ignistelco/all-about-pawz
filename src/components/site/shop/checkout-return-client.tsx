"use client"

import { useEffect, useRef } from "react"
import { Check, Clock, LockKey, WarningCircle } from "@phosphor-icons/react"
import { useRouter } from "next/navigation"
import { useCart } from "@/lib/wizard/cart-store"
import { track, priceToDollars, identifyViewer, affiliateCodeFromUrl } from "@/lib/analytics"

// ---------------------------------------------------------------------------
// Client helpers for the checkout return page.
//   ReturnScrubber — Stripe appends payment_intent +
//   payment_intent_client_secret + redirect_status to the return URL.
//   The page NEVER reads the secret; this scrubber removes every
//   query param from the visible URL immediately, so the secret is
//   never left sitting in a URL (history, screenshots, shared links)
//   and never reaches analytics.
//   PaidEffects — on a server-confirmed paid state only: fire the
//   GA4 purchase (transaction = the order id, never any secret) and
//   wire the Continue button to clear the bag (the island's pattern).
//   StatusRecheck — pending_resolution only: bounded re-reads of the
//   server status endpoint (each is a fresh server-side Stripe
//   retrieve; the browser's word is never taken). Stops on a final
//   state and reloads so the server page renders the truth.
// ---------------------------------------------------------------------------

export function ReturnScrubber() {
  useEffect(() => {
    if (typeof window !== "undefined" && window.location.search) {
      window.history.replaceState({}, "", window.location.pathname)
    }
  }, [])
  return null
}

export function PaidEffects({ orderId }: { orderId: string }) {
  const s = useCart()
  const sent = useRef(false)
  useEffect(() => {
    if (sent.current) return
    sent.current = true
    track.purchase(
      orderId,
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
    identifyViewer(s.email)
    // Purchase is server-confirmed paid at this point — the bag's job
    // is done. (The island resets on Continue; here the paid view
    // itself is terminal, so the cart clears on arrival.)
    s.reset()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId])
  return null
}

export function StatusRecheck({ checkoutId }: { checkoutId: string }) {
  const router = useRouter()
  const tries = useRef(0)
  useEffect(() => {
    let alive = true
    const tick = async () => {
      if (!alive || tries.current >= 10) return
      tries.current += 1
      try {
        const res = await fetch("/api/shop/checkout/status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ checkoutId }),
        })
        const data = await res.json().catch(() => ({}))
        if (!alive) return
        if (data?.state && data.state !== "pending_resolution") {
          router.refresh()
          return
        }
      } catch { /* keep waiting — the webhook/worker reconcile regardless */ }
      if (alive && tries.current < 10) timer = setTimeout(tick, 4000)
    }
    let timer = setTimeout(tick, 2500)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [checkoutId, router])
  return null
}

// State icons for the server-rendered return page: Phosphor's package calls
// createContext at module scope, so it can only load inside a client
// component — the server page renders this instead of importing icons itself.
export function ReturnIcon({ name, tone }: { name: "check" | "clock" | "lock" | "warning"; tone?: "gray" | "teal" | "red" | "white" }) {
  if (name === "check") return <Check size={32} weight="bold" className="text-white" />
  if (name === "lock") return <LockKey size={40} className="mx-auto text-[#126e68]" />
  if (name === "warning") return <WarningCircle size={40} className="mx-auto text-red-600" />
  return <Clock size={40} className={tone === "teal" ? "mx-auto text-[#126e68]" : "mx-auto text-[#6b7280]"} />
}
