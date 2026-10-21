import React from "react"

// ---------------------------------------------------------------------------
// market-ui — tiny shared pieces used by every marketplace client component
// (the /shop landing's Marketplace.tsx AND the category pages' market grid,
// sidebar, and PDP overlay). Extracted from Marketplace.tsx (Task 3,
// 2026-10-20) so the two surfaces share ONE implementation — no duplicates.
//
// No "use client" directive: these are plain constants/components usable from
// both server and client trees (imported by client components they simply
// become part of that bundle).
// ---------------------------------------------------------------------------

import type { MarketGridItem } from "@/lib/shop/market-data"

export type { MarketGridItem }

/** $12.34 from cents. */
export const money = (cents: number) => `$${(cents / 100).toFixed(2)}`

/** Shared variant-tail stripper — the ONE rule, mirrored in
 *  lib/shop/product-clean.ts (data layer). The feed welds the variant
 *  descriptor onto the end of the product name with NO separator:
 *    "Parrot Baby Diapers Large And Medium Size Pet Bird Clothes"
 *  The product is "Parrot Baby Diapers"; "Large And Medium Size …" is the
 *  VARIANT, not the product. This strips a trailing size/quantity cluster
 *  (Large/Medium/Small/Size/One Size/XS–XXXL/2Pcs…) when the remaining
 *  base is a real name (≥ 2 words). Real names that merely START with a
 *  size word ("Large Breed Adult Dry Food") are untouched — the cut only
 *  happens when the size cluster starts a TAIL. */
export function stripVariantTail(n: string): string {
  if (!n) return n
  // Word-token scan: find the FIRST token index whose word is a variant
  // marker, with at least 2 real words before it.
  const words = n.split(/\s+/)
  const isMarker = (w: string) =>
    /^(?:large|medium|small|size|one|xs|s|m|l|xl|xxl|xxxl|big|pcs|pack|set)$/i.test(w) ||
    /^\d+pcs?$/i.test(w)
  for (let i = 2; i < words.length; i++) {
    if (isMarker(words[i])) {
      // Require the tail to actually read like a variant descriptor:
      // it must contain a size/qty word (Large|Medium|Small|Size|XL…|Pcs)
      const tail = words.slice(i).join(" ")
      if (/\b(?:large|medium|small|size|xs|xl|xxl|xxxl)\b|\d+\s*pcs?/i.test(tail)) {
        const base = words.slice(0, i).join(" ").trim()
        if (base.length >= 8) return base
      }
    }
  }
  return n
}

/** The CLEAN card/PDP title from a catalog name. Supplier catalog rows carry
 *  the variant flattened into the item name two ways:
 *    1. "Base - Base Variant Color Size"   (the base repeated after " - ")
 *    2. "Base Large And Medium Size …"     (variant welded on with no mark)
 *  Both strip to the clean product name ("Parrot Baby Diapers"), rendered
 *  as the design's ONE-LINE title. Names with no variant disease pass
 *  through untouched. */
/** A doubled import name ("Aquarium Stand 60x Wood Material   Aquarium
 *  Stand 60x Wood Material") collapses to one copy. Only fires when the
 *  two halves are exactly equal (case-insensitive), so a legitimate
 *  name is never cut. */
function dedupeDoubled(s: string): string {
  const t = s.replace(/\s+/g, " ").trim()
  const mid = Math.floor(t.length / 2)
  for (let cut = Math.max(8, mid - 3); cut <= Math.min(t.length - 8, mid + 3); cut++) {
    const left = t.slice(0, cut).replace(/[-\s]+$/, "").trim()
    const right = t.slice(cut).replace(/^[-\s]+/, "").trim()
    if (left && left.toLowerCase() === right.toLowerCase()) return left
  }
  return s
}

export function displayTitle(raw: string | null | undefined): string {
  let n = (raw ?? "").trim()
  if (!n) return ""
  // Leading separator junk from brand-stripped imports (": Givepet
  // Cat Holiday…") is not part of the name either.
  n = n.replace(/^[^A-Za-z0-9"]+/, "").trim()
  if (!n) return ""
  // Flattened-variant placeholder tail ("... - Default") is import
  // junk, never part of a product's name.
  n = n.replace(/\s+-\s+Default\s*$/i, "").trim()
  n = dedupeDoubled(n)
  const i = n.indexOf(" - ")
  if (i >= 8) {
    const base = n.slice(0, i).trim()
    const rest = n.slice(i + 3).trim()
    // Only strip when the suffix repeats the base (the flattened-variant
    // pattern); a legitimate "Name - Subtitle" keeps its full name.
    if (rest.toLowerCase().startsWith(base.toLowerCase())) {
      return stripVariantTail(base)
    }
  }
  return stripVariantTail(n)
}

export function Stars({ avg }: { avg: number }) {
  const rounded = Math.max(0, Math.min(5, Math.round(avg)))
  return (
    <span aria-hidden="true">
      {"★".repeat(rounded)}
      {"☆".repeat(5 - rounded)}
    </span>
  )
}

/** Stars ALWAYS render (owner directive 2026-10-20; reconfirmed in the final
 *  spec pass): rated items show filled stars + "4.9 (128)". Unrated items
 *  render the five empty stars with NO text — the owner banned "No reviews
 *  yet" from card rating lines (the PDP review panel may still say it). */
export function RatingLine({ item }: { item: { ratingAvg: number | null; ratingCount: number } }) {
  if (item.ratingAvg != null && item.ratingCount > 0) {
    return (
      <div className="ratingline">
        <Stars avg={item.ratingAvg} />{" "}
        <span>
          {item.ratingAvg.toFixed(1)} ({item.ratingCount})
        </span>
      </div>
    )
  }
  return (
    <div className="ratingline">
      <Stars avg={0} />
    </div>
  )
}

/** The REAL description, or nothing. Supplier feed rows carry the product
 *  name (or the flattened variant name) echoed into the description column —
 *  rendering that produces a duplicated-title mess under the price. This
 *  returns null unless the description is genuinely different prose.
 *  (Owner directive: "If the database doesn't have it, leave it blank — do
 *  not ship placeholder text.") */
export function cleanDescription(
  desc: string | null | undefined,
  rawName: string | null | undefined,
): string | null {
  const d = (desc ?? "").trim()
  if (!d || d.length < 3) return null
  const names = [rawName, displayTitle(rawName)].filter(Boolean) as string[]
  const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
  const dFlat = flat(d)
  for (const n of names) {
    const nFlat = flat(n)
    if (!nFlat) continue
    if (dFlat === nFlat) return null
    // "Name — more words" where the tail is under 5 words is an echo, not prose
    if (dFlat.startsWith(nFlat)) {
      const tail = dFlat.slice(nFlat.length).trim()
      if (tail.split(" ").filter(Boolean).length < 5) return null
    }
  }
  return d
}

// Sidebar category icons — the comp's icon set (stroke SVG paths), shared by
// the /shop landing sidebar and the category pages' sidebar.
const g = (children: React.ReactNode) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <g fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      {children}
    </g>
  </svg>
)

export const SIDEBAR_ICONS: Record<string, React.ReactNode> = {
  grid: g(<><rect x="4" y="4" width="6" height="6" /><rect x="14" y="4" width="6" height="6" /><rect x="4" y="14" width="6" height="6" /><rect x="14" y="14" width="6" height="6" /></>),
  dog: g(<><path d="M7 10 5 6 2 7l1 6 3 2v4h12v-4l3-2 1-6-3-1-2 4-4-2-4 2z" /><path d="M9 15h.01M15 15h.01M10 18h4" /></>),
  cat: g(<><path d="M5 10 4 3l6 4h4l6-4-1 7a8 8 0 1 1-14 0z" /><path d="M9 13h.01M15 13h.01M10 17q2 2 4 0" /></>),
  bird: g(<><path d="M4 14c2-7 10-9 15-4l2 3-6 1-3 5-2-5z" /><path d="m17 10 5-2-2 5M8 19v2M13 19v2" /></>),
  smallpet: g(<><circle cx="12" cy="13" r="7" /><circle cx="6" cy="6" r="3" /><circle cx="18" cy="6" r="3" /><path d="M9 13h.01M15 13h.01M10 17q2 2 4 0" /></>),
  reptile: g(<><path d="M3 13c3-5 8-7 13-4l5 3-4 3-5-1-4 4-3-2 2-3z" /><circle cx="16" cy="10" r=".7" /><path d="m7 16-2 4M12 15l-1 5" /></>),
  fish: g(<><path d="M3 12s4-6 10-6 8 6 8 6-2 6-8 6S3 12 3 12z" /><path d="m3 12-2-5v10z" /><circle cx="16" cy="11" r=".8" /></>),
  aquatics: g(<><path d="M3 8q3-4 6 0t6 0 6 0M3 13q3-4 6 0t6 0 6 0M3 18q3-4 6 0t6 0 6 0" /></>),
  farm: g(<><path d="M3 20V9l9-6 9 6v11z" /><path d="M8 20v-6h8v6M8 9h.01M16 9h.01" /></>),
  travel: g(<><path d="M12 3 4 6v6c0 5 3 8 8 10 5-2 8-5 8-10V6z" /><path d="m8 12 3 3 5-6" /></>),
  health: g(<><path d="M12 21s-9-5.5-9-12a5 5 0 0 1 9-3 5 5 0 0 1 9 3c0 6.5-9 12-9 12z" /><path d="M8 12h8M12 8v8" /></>),
  training: g(<><circle cx="12" cy="12" r="8" /><path d="M8 12h8M12 8v8" /></>),
  grooming: g(<><path d="m7 3 14 14-4 4L3 7z" /><path d="m14 10 3-3M10 14l-3 3M6 6l2-2M18 18l2-2" /></>),
  food: g(<><path d="M4 10h16l-2 10H6z" /><path d="M7 7c0-2 2-2 2-4M12 7c0-2 2-2 2-4M17 7c0-2 2-2 2-4" /></>),
  bedding: g(<><path d="M3 19V6M3 15h18v4M7 15V9h5a3 3 0 0 1 3 3v3M15 15v-3a3 3 0 0 1 3-3h3v6" /></>),
  apparel: g(<><path d="m8 4 4 2 4-2 5 4-3 4-3-2v10H9V10l-3 2-3-4z" /></>),
  more: g(<><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>),
}

/** Does a pool/grid item match a sidebar node (animal label, live intent
 *  label, or honest text keywords)? — the /shop landing's client filter. */
export function matchesNode(
  p: { name: string; kind: string; group?: string | null; animal?: string; intents?: string[] },
  node: { animalLabel: string | null; keywords: string[]; label: string },
): boolean {
  if (node.animalLabel && p.animal === node.animalLabel) return true
  if (node.keywords.length > 0) {
    const hay = `${p.name} ${p.kind} ${p.group ?? ""}`.toLowerCase()
    if (node.keywords.some((k) => hay.includes(k))) return true
  }
  if (node.label && (p.intents ?? []).includes(node.label)) return true
  return false
}

export function wordsFor(label: string): string[] {
  return label
    .toLowerCase()
    .replace(/&/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3)
}

/** A grid item with no known price — the card opens the quick-look instead
 *  of offering a Quick add that cannot be priced honestly. */
export function hasPrice(item: Pick<MarketGridItem, "priceCents">): boolean {
  return item.priceCents != null && item.priceCents > 0
}
