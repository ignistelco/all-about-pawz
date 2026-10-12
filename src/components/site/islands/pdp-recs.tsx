"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Check, ShoppingBag } from "@phosphor-icons/react"
import { useCart, formatCents } from "@/lib/wizard/cart-store"
import { PdpStars } from "@/components/site/islands/product-detail"
import type { MiniRec } from "@/lib/shop/taxonomy-db"

// ---------------------------------------------------------------------------
// PDP recommendation rails — modern cards, white canvas, hover quick-add.
//
// Data comes from the EXISTING analytics-driven merch logic (PdpData rails:
// alsoBought, mayLike, bestSellersForPet, trending, alsoViewed). No Algolia
// on the PDP — Algolia is the search bar only.
//
// SUPPLIER NAMES ARE NEVER PUBLIC. isSupplierName() suppresses any brand
// value that matches a known supplier/f fulfillment source.
// ---------------------------------------------------------------------------

/** Supplier/fulfillment names that must never appear as a public brand. */
const SUPPLIER_BLOCKLIST = [
  "cj dropshipping",
  "cj",
  "cjdropshipping",
  "aliexpress",
  "alibaba",
  "dhgate",
  "supplier",
  "dropship",
]

function isSupplierName(brand: string | null | undefined): boolean {
  if (!brand) return false
  const b = brand.toLowerCase().trim()
  return SUPPLIER_BLOCKLIST.some((s) => b === s || b.includes(s))
}

export function PdpRecCard({ item, aiPick = false }: { item: MiniRec; aiPick?: boolean }) {
  const s = useCart()
  const [added, setAdded] = useState(false)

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
            <span className="rounded-full bg-[#E53935] px-2.5 py-1 text-[9.5px] font-bold uppercase tracking-[0.08em] text-white">
              AI Pick
            </span>
          )}
          {item.isOnSale && (
            <span className="rounded-full bg-[#E53935] px-2.5 py-1 text-[9.5px] font-bold uppercase tracking-[0.08em] text-white">
              Sale
            </span>
          )}
          {item.isBestseller && (
            <span className="rounded-full bg-black px-2.5 py-1 text-[9.5px] font-bold uppercase tracking-[0.08em] text-white">
              Bestseller
            </span>
          )}
          {item.isNew && !item.isOnSale && (
            <span className="rounded-full border border-black px-2.5 py-1 text-[9.5px] font-bold uppercase tracking-[0.08em] text-black">
              New
            </span>
          )}
        </div>
        <div className="flex h-60 items-center justify-center sm:h-64">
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
      <div className="flex flex-1 flex-col p-5 pt-2">
        {item.brand && !isSupplierName(item.brand) && (
          <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-neutral-400">{item.brand}</p>
        )}
        <Link href={`/products/${item.slug}`} className="mt-1 hover:underline">
          <p className="line-clamp-2 text-[14px] font-semibold leading-snug text-neutral-900">{item.name}</p>
        </Link>
        <p className="mt-2 text-[16px] font-bold text-neutral-900">
          {item.priceCents != null ? formatCents(item.priceCents) : ""}
        </p>
        {/* Quick-add reveals on hover (desktop); always visible on touch */}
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
          aria-label={`Quick add ${item.name} to bag`}
          className={`mt-3 flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-full text-[13px] font-bold transition-all ${
            added
              ? "bg-neutral-100 text-neutral-500"
              : "cursor-pointer bg-black text-white hover:bg-neutral-800 md:translate-y-1 md:opacity-0 md:group-hover:translate-y-0 md:group-hover:opacity-100"
          }`}
        >
          {added ? (
            <>
              <Check size={14} weight="bold" /> Added
            </>
          ) : (
            <>
              <ShoppingBag size={14} weight="fill" /> Quick Add
            </>
          )}
        </button>
      </div>
    </div>
  )
}

/** "Picked for {PetName}" heading — pet name when a profile exists, pet kind fallback. */
export function PawzslyPicksHeading({ petKind }: { petKind: string | null }) {
  const [petName, setPetName] = useState<string | null>(null)
  useEffect(() => {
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
  }, [])
  return (
    <span>
      Picked for {petName ? <span className="text-[#E53935]">{petName}</span> : `your ${petKind ?? "pet"}`}
    </span>
  )
}

export function PdpRailSection({
  eyebrow,
  title,
  items,
  aiPick = false,
  tone = "white",
}: {
  eyebrow: string
  title: React.ReactNode
  items: MiniRec[]
  aiPick?: boolean
  tone?: "white" | "muted"
}) {
  if (items.length === 0) return null
  return (
    <section className={`px-4 py-12 sm:px-6 lg:px-10 lg:py-16 ${tone === "muted" ? "bg-neutral-50" : "bg-white"}`}>
      <div className="mx-auto max-w-7xl">
        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-neutral-400">{eyebrow}</p>
        <h2 className="mt-2 text-[24px] font-bold tracking-[-0.01em] text-neutral-900 lg:text-[28px]">{title}</h2>
        <div className="mt-8 grid grid-cols-2 gap-5 sm:gap-6 lg:grid-cols-3 lg:gap-8">
          {items.slice(0, 6).map((item) => (
            <PdpRecCard key={item.id} item={item} aiPick={aiPick} />
          ))}
        </div>
      </div>
    </section>
  )
}
