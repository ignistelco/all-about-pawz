"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Check, PawPrint, Sparkle } from "@phosphor-icons/react"
import { useCart, formatCents } from "@/lib/wizard/cart-store"
import { usePetProfile } from "@/lib/pet-store"
import type { MiniRec } from "@/lib/shop/taxonomy-db"
import { isSupplierName } from "@/lib/shop/supplier-blocklist"

// ---------------------------------------------------------------------------
// PDP recommendation rails — modern cards, white canvas, hover quick-add.
//
// Data comes from the EXISTING analytics-driven merch logic (PdpData rails:
// alsoBought, mayLike, bestSellersForPet, trending, alsoViewed). No Algolia
// on the PDP — Algolia is the search bar only.
//
// SUPPLIER NAMES ARE NEVER PUBLIC. isSupplierName() (shared helper in
// lib/shop/supplier-blocklist.ts) suppresses any brand value that matches a
// known supplier/fulfillment source.
// ---------------------------------------------------------------------------

export function PdpRecCard({ item, aiPick = false }: { item: MiniRec; aiPick?: boolean }) {
  const s = useCart()
  const [added, setAdded] = useState(false)

  const strike =
    item.compareAtPriceCents != null &&
    item.priceCents != null &&
    item.compareAtPriceCents > item.priceCents
      ? item.compareAtPriceCents
      : null

  return (
    <div className="group relative flex flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white transition-shadow hover:shadow-lg">
      <Link
        href={`/products/${item.slug}`}
        className="relative block bg-white p-4"
        aria-label={item.name}
        onClick={() => {
          try {
            window.dispatchEvent(new CustomEvent("pdp:clicked", { detail: { objectID: item.id } }))
          } catch {}
        }}
      >
        <div className="absolute left-3 top-3 z-10 flex flex-col items-start gap-1.5">
          {aiPick && (
            <span className="flex items-center gap-1 rounded-full bg-[#E53935] px-2.5 py-1 text-[9.5px] font-bold uppercase tracking-[0.06em] text-white">
              <Sparkle size={10} weight="fill" aria-hidden /> AI Pick
            </span>
          )}
          {item.isBestseller && !aiPick && (
            <span className="rounded-full bg-black px-2.5 py-1 text-[9.5px] font-bold uppercase tracking-[0.06em] text-white">
              Bestseller
            </span>
          )}
          {item.isBestseller && aiPick && (
            <span className="rounded-full bg-black px-2.5 py-1 text-[9.5px] font-bold uppercase tracking-[0.06em] text-white">
              Bestseller
            </span>
          )}
        </div>
        <div className="flex h-44 items-center justify-center sm:h-48">
          {item.image ? (
            <img
              src={item.image}
              alt=""
              width={400}
              height={400}
              loading="lazy"
              className="max-h-full max-w-full object-contain transition-transform duration-200 group-hover:scale-[1.04]"
            />
          ) : (
            <span className="text-[11px] text-neutral-400">No image</span>
          )}
        </div>
      </Link>
      <div className="flex flex-1 flex-col px-4 pb-4">
        <Link href={`/products/${item.slug}`} className="hover:underline">
          <p className="line-clamp-2 min-h-[2.6em] text-[13.5px] font-semibold leading-snug text-neutral-900">{item.name}</p>
        </Link>
        <p className="mt-1.5 flex items-baseline gap-2">
          <span className="text-[15px] font-bold text-[#E53935]">
            {item.priceCents != null ? formatCents(item.priceCents) : ""}
          </span>
          {strike != null && (
            <span className="text-[12.5px] font-medium text-neutral-400 line-through">
              {formatCents(strike)}
            </span>
          )}
        </p>
        {item.inStock === false ? (
          <div
            aria-disabled="true"
            className="mt-2.5 flex min-h-[40px] w-full items-center justify-center rounded-full bg-neutral-100 text-[13px] font-bold text-neutral-500"
          >
            Sold Out
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              s.add({
                productId: item.id,
                name: item.name,
                price: item.priceCents != null ? formatCents(item.priceCents) : "",
                image: item.image,
                category: item.brand,
              })
              setAdded(true)
              try {
                window.dispatchEvent(new CustomEvent("pdp:converted", { detail: { objectID: item.id } }))
              } catch {}
            }}
            disabled={added}
            aria-label={`Add ${item.name} to bag`}
            className={`mt-2.5 flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-full text-[13px] font-bold transition-colors ${
              added ? "bg-neutral-100 text-neutral-500" : "bg-white text-brand-teal border border-border hover:border-brand-teal/60 hover:bg-brand-teal/5"
            }`}
          >
            {added ? (
              <>
                <Check size={14} weight="bold" /> Added
              </>
            ) : (
              "Add to Bag"
            )}
          </button>
        )}
      </div>
    </div>
  )
}

/** "Picked for {PetName}" heading — pet name when a profile exists, pet kind fallback. */
export function PawzslyPicksHeading({ petKind }: { petKind: string | null }) {
  const { activePet } = usePetProfile()
  const [petName, setPetName] = useState<string | null>(null)
  useEffect(() => {
    // Prefer the activePet from the store (header dropdown, works for guests)
    if (activePet?.name) {
      setPetName(activePet.name)
      return
    }
    // Fall back to database for logged-in users
    let cancelled = false
    fetch("/api/customer/pets", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d?.pets?.[0]?.name) setPetName(String(d.pets[0].name))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [activePet?.name])
  return (
    <span>
      Picked for {petName ? <span className="text-[#E53935]">{petName}</span> : `your ${petKind ?? "pet"}`}
    </span>
  )
}

export function PdpRailSection({
  eyebrow,
  title,
  subtitle,
  items,
  aiPick = false,
  tone = "white",
  seeAllHref,
}: {
  eyebrow: string
  title: React.ReactNode
  subtitle?: string
  items: MiniRec[]
  aiPick?: boolean
  tone?: "white" | "muted"
  seeAllHref?: string
}) {
  if (items.length === 0) return null
  return (
    <section className={`px-4 py-8 sm:px-6 lg:px-10 lg:py-10 ${tone === "muted" ? "bg-neutral-50" : "bg-white"}`}>
      <div className="mx-auto max-w-7xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="flex items-center gap-1.5 text-[13px] font-bold text-neutral-900">
              {aiPick && <PawPrint size={16} weight="fill" className="text-[#E53935]" aria-hidden />}
              <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-neutral-400">{eyebrow}</span>
            </p>
            <h2 className="mt-1 text-[22px] font-bold tracking-[-0.01em] text-neutral-900 lg:text-[24px]">{title}</h2>
            {subtitle && <p className="mt-0.5 text-[13.5px] text-neutral-500">{subtitle}</p>}
          </div>
          {seeAllHref && (
            <Link href={seeAllHref} className="shrink-0 text-[13px] font-semibold text-neutral-600 hover:text-neutral-900 hover:underline">
              See all recommendations →
            </Link>
          )}
        </div>
        <div className="mt-6 grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-4 lg:gap-5">
          {items.slice(0, 4).map((item) => (
            <PdpRecCard key={item.id} item={item} aiPick={aiPick} />
          ))}
        </div>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Frequently Bought Together — checkbox mini-cards with "+" separators and
// a pink summary card: black "Add all to Bag", total + save %.
// ---------------------------------------------------------------------------

export function FbtSection({ items }: { items: MiniRec[] }) {
  const s = useCart()
  const [checked, setChecked] = useState<Record<string, boolean>>({})
  const [addedAll, setAddedAll] = useState(false)

  const withPrice = items.filter((m) => m.priceCents != null && m.priceCents > 0).slice(0, 3)
  useEffect(() => {
    // Default: everything checked (matches the mockup's pre-checked state).
    setChecked(Object.fromEntries(withPrice.map((m) => [m.id, true])))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length])

  if (withPrice.length === 0) return null

  const selected = withPrice.filter((m) => checked[m.id])
  const total = selected.reduce((sum, m) => sum + (m.priceCents ?? 0), 0)
  const totalStrike = selected.reduce((sum, m) => sum + (m.compareAtPriceCents ?? m.priceCents ?? 0), 0)
  const savePct = totalStrike > total && total > 0 ? Math.round((1 - total / totalStrike) * 100) : null

  const toggle = (id: string) => {
    setChecked((c) => ({ ...c, [id]: !c[id] }))
    setAddedAll(false)
  }

  const addAll = () => {
    for (const m of selected) {
      s.add({
        productId: m.id,
        name: m.name,
        price: m.priceCents != null ? formatCents(m.priceCents) : "",
        image: m.image,
        category: m.brand,
      })
    }
    setAddedAll(true)
  }

  return (
    <section className="bg-white px-4 py-8 sm:px-6 lg:px-10 lg:py-10" aria-label="Frequently bought together">
      <div className="mx-auto max-w-7xl">
        <h2 className="text-[20px] font-bold tracking-[-0.01em] text-neutral-900 lg:text-[22px]">
          Frequently Bought Together
        </h2>
        <div className="mt-5 flex flex-col gap-4 lg:flex-row lg:items-stretch">
          {withPrice.map((m, i) => {
            const strike =
              m.compareAtPriceCents != null && m.priceCents != null && m.compareAtPriceCents > m.priceCents
                ? m.compareAtPriceCents
                : null
            return (
              <div key={m.id} className="flex flex-1 items-stretch gap-4">
                {i > 0 && (
                  <span aria-hidden className="flex items-center text-[20px] font-bold text-neutral-300">
                    +
                  </span>
                )}
                <div
                  className={`relative flex-1 rounded-2xl border bg-white p-4 transition-colors ${
                    checked[m.id] ? "border-neutral-300" : "border-neutral-200 opacity-60"
                  }`}
                >
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={!!checked[m.id]}
                    aria-label={`Include ${m.name}`}
                    onClick={() => toggle(m.id)}
                    className={`absolute left-3 top-3 z-10 flex h-5 w-5 cursor-pointer items-center justify-center rounded border-2 transition-colors ${
                      checked[m.id] ? "border-brand-teal bg-brand-teal" : "border-neutral-300 bg-white"
                    }`}
                  >
                    {checked[m.id] && <Check size={12} weight="bold" className="text-white" aria-hidden />}
                  </button>
                  <Link href={`/products/${m.slug}`} className="block pt-4" aria-label={m.name}>
                    <div className="flex h-32 items-center justify-center">
                      {m.image ? (
                        <img src={m.image} alt="" width={240} height={240} loading="lazy" className="max-h-full max-w-full object-contain" />
                      ) : (
                        <span className="text-[11px] text-neutral-400">No image</span>
                      )}
                    </div>
                    <p className="mt-2 line-clamp-2 min-h-[2.6em] text-[13px] font-semibold leading-snug text-neutral-900">
                      {m.name}
                    </p>
                    <p className="mt-1 flex items-baseline gap-1.5">
                      <span className="text-[14px] font-bold text-[#E53935]">
                        {m.priceCents != null ? formatCents(m.priceCents) : ""}
                      </span>
                      {strike != null && (
                        <span className="text-[12px] text-neutral-400 line-through">{formatCents(strike)}</span>
                      )}
                    </p>
                  </Link>
                </div>
              </div>
            )
          })}
          {/* Summary card */}
          <div className="flex flex-col justify-center rounded-2xl bg-[#FDECEA] p-5 lg:w-64 lg:shrink-0">
            <button
              type="button"
              onClick={addAll}
              disabled={selected.length === 0 || addedAll}
              className={`flex min-h-[46px] w-full cursor-pointer items-center justify-center rounded-full text-[14px] font-bold transition-colors ${
                addedAll ? "bg-neutral-200 text-neutral-500" : "bg-white text-brand-teal border border-border hover:border-brand-teal/60 hover:bg-brand-teal/5"
              }`}
            >
              {addedAll ? "Added to Bag" : `Add all to Bag`}
            </button>
            <p className="mt-3 text-center text-[14px] text-neutral-700">
              <span className="font-bold text-neutral-900">Total: {formatCents(total)}</span>{" "}
              {totalStrike > total && (
                <span className="text-neutral-400 line-through">{formatCents(totalStrike)}</span>
              )}{" "}
              {savePct != null && <span className="font-bold text-[#E53935]">Save {savePct}%</span>}
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
