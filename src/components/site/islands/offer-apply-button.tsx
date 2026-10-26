"use client"

import { useSyncExternalStore } from "react"
import Link from "next/link"
import { Check, Ticket } from "@phosphor-icons/react"
import { useCart } from "@/lib/wizard/cart-store"

// ---------------------------------------------------------------------------
// OfferApplyButton — one click attaches an offer to the visitor's bag
// (the persisted cart store). No code to remember or type: the attached
// code rides the bag into checkout, where the server re-validates it
// against the coupon machinery before charging. One offer at a time —
// applying a second replaces the first.
// ---------------------------------------------------------------------------

const emptySubscribe = () => () => {}
const useHydrated = () => useSyncExternalStore(emptySubscribe, () => true, () => false)

export function OfferApplyButton({ code, label }: { code: string; label: string }) {
  const s = useCart()
  const hydrated = useHydrated()
  const attached = hydrated ? s.appliedOffer : null
  const isMine = attached?.code.toUpperCase() === code.toUpperCase()

  if (isMine) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center gap-1.5 bg-[#0A0A0A] px-4 py-2.5 text-[11px] font-bold tracking-[0.12em] text-white">
          <Check size={12} weight="bold" /> APPLIED TO YOUR BAG
        </span>
        <Link
          href="/shop/bag"
          className="text-[11px] font-bold tracking-[0.1em] text-ink underline decoration-neutral-300 underline-offset-4 hover:decoration-black"
        >
          VIEW BAG →
        </Link>
      </div>
    )
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => s.setOffer({ code: code.toUpperCase(), label })}
        className="inline-flex items-center gap-2 border border-border bg-white px-4 py-2.5 text-[11px] font-bold tracking-[0.12em] text-brand-teal transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5"
      >
        <Ticket size={13} weight="fill" /> APPLY TO MY BAG
      </button>
      {attached && (
        <p className="mt-2 text-[10.5px] text-ink-soft">
          One offer at a time — this will replace the offer currently in your bag.
        </p>
      )}
    </div>
  )
}
