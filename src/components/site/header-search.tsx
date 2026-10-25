"use client"

// ---------------------------------------------------------------------------
// Header search bar — true e-commerce search experience (Petco-scale).
//
// Desktop (lg+): a persistent input CENTERED in the header middle, sized at
// 60% of the viewport width (max-w-[60vw]) — the same scale Petco/Chewy use
// for their primary search. Pill-shaped white input with a magnifying glass
// icon on the left and a clear (X) button on the right when text is entered.
//
// Mobile (< lg): a search-icon trigger button that expands a full-width
// overlay covering the header. The overlay carries the same input +
// dropdown + close button.
//
// Type-ahead dropdown (appears when query length >= 2):
//   1. Products         — top 6 product hits via /api/shop/search
//      (Algolia-first, DB fallback), plus a
//      "See all results for …" row that submits to /shop?q=…
//   2. Shop Categories  — up to 5 matching cat + dog departments
//   3. Subcategories    — up to 5 matching subcategories
//   4. Guides           — up to 3 matching grooming guides
//   5. Popular Searches — always shown (Dog Food, Cat Litter, Flea & Tick,
//      Dog Beds, Cat Treats, Grooming)
//
// The product section is fetched per debounced term (abortable, memoized per
// term in a small LRU-ish map), so brand searches like "sportmix" surface
// actual products instead of the old "No matches" dead end.
//
// Behavior: 150ms debounce; Esc / outside-click / blur (with 150ms grace for
// click capture) closes the dropdown; Up/Down moves the highlight, Enter
// navigates to the highlighted row (or submits to /shop?q=… when no row is
// highlighted); route change closes both the dropdown and the mobile overlay.
//
// The component is SSR-safe: no window references during render; all
// document listeners are attached inside useEffect.
// ---------------------------------------------------------------------------

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { usePathname, useRouter } from "next/navigation"
import { ArrowRight, PawPrint, Search, X } from "lucide-react"
import {
  SHOP_NAV_TAXONOMY,
  departmentPath,
  subcategoryPath,
} from "@/lib/shop-nav"
import { GUIDES_DIRECTORY } from "@/lib/pawzsly-u/taxonomy-data"

// ---------------------------------------------------------------------------
// Pawzsly U guide list — sourced from the imported education taxonomy so the
// search result always lands on the canonical public education route.
// ---------------------------------------------------------------------------

type GuideEntry = { slug: string; title: string; href: string }

const ALL_GUIDES: GuideEntry[] = [
  ...GUIDES_DIRECTORY.flatMap((pillar) =>
    pillar.subcategories.flatMap((subcategory) =>
      subcategory.items.map((item) => ({
        slug: item.slug,
        title: item.name,
        href: `/pawzsly-u/${item.slug}`,
      })),
    ),
  ),
]

// ---------------------------------------------------------------------------
// Popular searches — always rendered at the bottom of the dropdown.
// ---------------------------------------------------------------------------

const POPULAR_SEARCHES: { label: string; query: string }[] = [
  { label: "Dog Food", query: "Dog Food" },
  { label: "Cat Litter", query: "Cat Litter" },
  { label: "Flea & Tick", query: "Flea & Tick" },
  { label: "Dog Beds", query: "Dog Beds" },
  { label: "Cat Treats", query: "Cat Treats" },
  { label: "Grooming", query: "Grooming" },
]

// ---------------------------------------------------------------------------
// Result types
// ---------------------------------------------------------------------------

type CategoryResult = { label: string; href: string; animalName: string; rank: number }
type SubResult = { label: string; href: string; parentLabel: string; rank: number }
type GuideResult = { label: string; href: string; rank: number }
type ProductResult = {
  id: string
  slug: string
  name: string
  brand: string | null
  image: string | null
  priceCents: number
  category?: string | null
}

type SearchResults = {
  categories: CategoryResult[]
  subcategories: SubResult[]
  guides: GuideResult[]
  products: ProductResult[]
  hasAny: boolean
}

type FlatRow =
  | { kind: "category"; href: string; label: string }
  | { kind: "subcategory"; href: string; label: string }
  | { kind: "guide"; href: string; label: string }
  | { kind: "product"; href: string; label: string; product: ProductResult }
  | { kind: "all"; label: string }
  | { kind: "popular"; query: string; label: string }

// ---------------------------------------------------------------------------
// Matching — lowercase substring. Weighted:
//   name starts-with  → rank 0
//   name includes     → rank 1
//   tagline / parent  → rank 2
// Lower rank = higher relevance (rendered first).
// ---------------------------------------------------------------------------

function rankName(q: string, name: string): number {
  const n = name.toLowerCase()
  if (n.startsWith(q)) return 0
  if (n.includes(q)) return 1
  return -1
}

function buildResults(query: string): SearchResults {
  const q = query.trim().toLowerCase()
  if (q.length < 2) {
    return { categories: [], subcategories: [], guides: [], products: [], hasAny: false }
  }

  const cats: CategoryResult[] = []
  const subs: SubResult[] = []
  const guides: GuideResult[] = []

  for (const animal of SHOP_NAV_TAXONOMY) {
    const animalName = animal.name.replace(/ Supplies$/, "")
    const taglineHit = animal.tagline.toLowerCase().includes(q)
    for (const dept of animal.departments) {
      const r = rankName(q, dept.name)
      if (r >= 0) {
        cats.push({ label: dept.name, href: departmentPath(animal.slug, dept.slug), animalName, rank: r })
      } else if (taglineHit) {
        cats.push({ label: dept.name, href: departmentPath(animal.slug, dept.slug), animalName, rank: 2 })
      }
      const parentHit = dept.name.toLowerCase().includes(q)
      for (const sub of dept.subcategories) {
        const sr = rankName(q, sub.name)
        if (sr >= 0) {
          subs.push({
            label: sub.name,
            href: subcategoryPath(animal.slug, dept.slug, sub.slug),
            parentLabel: dept.name,
            rank: sr,
          })
        } else if (parentHit) {
          subs.push({
            label: sub.name,
            href: subcategoryPath(animal.slug, dept.slug, sub.slug),
            parentLabel: dept.name,
            rank: 2,
          })
        }
      }
    }
  }

  for (const g of ALL_GUIDES) {
    const r = rankName(q, g.title)
    if (r >= 0) {
      guides.push({ label: g.title, href: g.href, rank: r })
    }
  }

  cats.sort((a, b) => a.rank - b.rank)
  subs.sort((a, b) => a.rank - b.rank)
  guides.sort((a, b) => a.rank - b.rank)

  const topCats = cats.slice(0, 5)
  const topSubs = subs.slice(0, 5)
  const topGuides = guides.slice(0, 3)

  return {
    categories: topCats,
    subcategories: topSubs,
    guides: topGuides,
    products: [],
    hasAny: topCats.length + topSubs.length + topGuides.length > 0,
  }
}

// ---------------------------------------------------------------------------
// SearchField — the input + dropdown, used by both the desktop persistent
// placement and the mobile overlay. Stateless at the parent level; owns
// its own query + dropdown state.
// ---------------------------------------------------------------------------

function SearchField({
  inputId,
  autoFocus,
  focusTick,
  onClose,
}: {
  inputId: string
  autoFocus?: boolean
  /** Bump to programmatically focus the field (⌘K / mobilebar Search). */
  focusTick?: number
  onClose?: () => void
}) {
  const router = useRouter()
  const pathname = usePathname()

  const [query, setQuery] = useState("")
  const [debouncedQuery, setDebouncedQuery] = useState("")
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)

  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Debounce the query — 150ms after the user stops typing. setState is
  // inside the timeout callback (not synchronous in the effect body), so
  // the set-state-in-effect rule does not fire.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 150)
    return () => clearTimeout(t)
  }, [query])

  // Programmatic focus — the global header routes ⌘K (desktop) and the
  // mobilebar's Search entry here.
  useEffect(() => {
    if (focusTick) inputRef.current?.focus()
  }, [focusTick])

  // Product type-ahead — same debounced term, fetched from /api/shop/search
  // (server-side enterprise search RPC). Abortable: each new term cancels the
  // previous request. Memoized per term so backspacing doesn't refetch.
  const [products, setProducts] = useState<ProductResult[]>([])
  const [productsLoading, setProductsLoading] = useState(false)
  const suggestCache = useRef<Map<string, ProductResult[]>>(new Map())

  // Clear stale product hits as the term shrinks below 2 chars — React's
  // "adjust state during render" pattern (avoids setState-in-effect), the
  // same approach this file uses for lastPath / lastDebounced.
  const trimmedTerm = debouncedQuery.trim()
  const [lastTerm, setLastTerm] = useState(trimmedTerm)
  if (trimmedTerm !== lastTerm) {
    setLastTerm(trimmedTerm)
    if (trimmedTerm.length < 2) {
      setProducts([])
      setProductsLoading(false)
    }
  }

  useEffect(() => {
    const q = debouncedQuery.trim()
    if (q.length < 2) return
    const key = q.toLowerCase()
    const hit = suggestCache.current.get(key)
    if (hit) {
      setProducts(hit)
      setProductsLoading(false)
      return
    }
    const ctrl = new AbortController()
    setProductsLoading(true)
    fetch(`/api/shop/search?q=${encodeURIComponent(q)}&limit=6`, { signal: ctrl.signal })
      .then((res) => (res.ok ? res.json() : { items: [] }))
      .then((data: { items?: ProductResult[] }) => {
        const items = Array.isArray(data.items) ? data.items : []
        if (suggestCache.current.size > 50) suggestCache.current.clear()
        suggestCache.current.set(key, items)
        setProducts(items)
        setProductsLoading(false)
      })
      .catch(() => {
        // Aborted (newer keystroke) or network hiccup — the taxonomy rows
        // remain the answer; never block the dropdown on this.
        setProductsLoading(false)
      })
    return () => ctrl.abort()
  }, [debouncedQuery])

  // Close on route change — React's recommended "adjust state during
  // render when a prop/value changes" pattern (avoids setState-in-effect).
  // See https://react.dev/learn/you-might-not-need-an-effect#resetting-all-state-when-a-prop-changes
  const [lastPath, setLastPath] = useState(pathname)
  if (pathname !== lastPath) {
    setLastPath(pathname)
    setOpen(false)
  }

  // Outside-click → close the dropdown.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener("mousedown", onPointerDown)
    return () => document.removeEventListener("mousedown", onPointerDown)
  }, [open])

  // Auto-focus the input when requested (mobile overlay opens).
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus()
  }, [autoFocus])

  // Cancel any pending blur-close when the field unmounts.
  useEffect(() => {
    return () => {
      if (blurTimer.current) clearTimeout(blurTimer.current)
    }
  }, [])

  const results = useMemo(() => {
    const r = buildResults(debouncedQuery)
    return { ...r, products, hasAny: r.hasAny || products.length > 0 }
  }, [debouncedQuery, products])

  const flatList = useMemo<FlatRow[]>(() => {
    const flat: FlatRow[] = []
    for (const p of results.products) {
      flat.push({ kind: "product", href: `/products/${p.slug}`, label: p.name, product: p })
    }
    if (results.products.length > 0) {
      flat.push({ kind: "all", label: `See all results for “${debouncedQuery.trim()}”` })
    }
    for (const c of results.categories) flat.push({ kind: "category", href: c.href, label: c.label })
    for (const s of results.subcategories) flat.push({ kind: "subcategory", href: s.href, label: s.label })
    for (const g of results.guides) flat.push({ kind: "guide", href: g.href, label: g.label })
    for (const p of POPULAR_SEARCHES) flat.push({ kind: "popular", query: p.query, label: p.label })
    return flat
  }, [results, debouncedQuery])

  // Section start offsets into flatList (for ID + active-row lookup).
  const prodStart = 0
  const allStart = results.products.length
  const catStart = allStart + (results.products.length > 0 ? 1 : 0)
  const subStart = catStart + results.categories.length
  const guideStart = subStart + results.subcategories.length
  const popStart = guideStart + results.guides.length

  const showDropdown = open && debouncedQuery.trim().length >= 2

  // Reset the keyboard highlight whenever the debounced query changes —
  // same "adjust during render" pattern (avoids setState-in-effect).
  const [lastDebounced, setLastDebounced] = useState(debouncedQuery)
  if (debouncedQuery !== lastDebounced) {
    setLastDebounced(debouncedQuery)
    setActiveIndex(-1)
  }

  // I2/I3: record the search (and result clicks) into public.search_events
  // via the beacon endpoint — fire-and-forget; analytics never block or
  // break the shopper's search.
  const recordSearchEvent = (payload: Record<string, unknown>) => {
    try {
      const body = JSON.stringify(payload)
      if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        navigator.sendBeacon("/api/shop/search/events", new Blob([body], { type: "application/json" }))
      } else {
        void fetch("/api/shop/search/events", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {})
      }
    } catch { /* analytics are best-effort */ }
  }

  const navigateTo = (href: string) => {
    const q = debouncedQuery.trim()
    if (q.length >= 2) recordSearchEvent({ query: q, surface: "header", clicked_ref: href })
    setOpen(false)
    onClose?.()
    router.push(href)
  }

  const submitSearch = (q: string) => {
    const trimmed = q.trim()
    if (!trimmed) return
    recordSearchEvent({ query: trimmed, surface: "header", result_count: products.length })
    setOpen(false)
    onClose?.()
    router.push(`/shop?q=${encodeURIComponent(trimmed)}`)
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      if (!showDropdown) {
        setOpen(true)
        return
      }
      e.preventDefault()
      setActiveIndex((i) => (i + 1 >= flatList.length ? 0 : i + 1))
    } else if (e.key === "ArrowUp") {
      if (!showDropdown) return
      e.preventDefault()
      setActiveIndex((i) => (i <= 0 ? flatList.length - 1 : i - 1))
    } else if (e.key === "Enter") {
      e.preventDefault()
      if (showDropdown && activeIndex >= 0 && flatList[activeIndex]) {
        const row = flatList[activeIndex]
        if (row.kind === "popular") {
          submitSearch(row.query)
        } else if (row.kind === "all") {
          submitSearch(debouncedQuery)
        } else {
          navigateTo(row.href)
        }
      } else {
        submitSearch(query)
      }
    } else if (e.key === "Escape") {
      if (open) {
        setOpen(false)
      } else {
        onClose?.()
      }
    }
  }

  const activeRowId =
    showDropdown && activeIndex >= 0 && flatList[activeIndex]
      ? `${inputId}-opt-${activeIndex}`
      : undefined

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="flex items-center gap-2.5 rounded-full border border-[#e5e8ea] bg-white px-4 py-2.5 shadow-sm focus-within:border-[#087b72] focus-within:ring-2 focus-within:ring-[#087b72]/25 transition-colors">
        <Search className="h-4 w-4 shrink-0 text-ink-soft" strokeWidth={1.7} aria-hidden="true" />
        <input
          ref={inputRef}
          id={inputId}
          type="search"
          value={query}
          enterKeyHint="search"
          // Cascade-proof outline suppression: the header renders inside
          // .pawz-landing scope (global-header), and landing.css carries
          // the UN-LAYERED rule `.pawz-landing input:focus-visible {
          // outline: 3px solid var(--orange) }` (#f05a24) — un-layered
          // rules beat the Tailwind `focus:outline-none` utility below,
          // so keyboard focus drew a red-orange rectangle hugging the
          // pill. Inline style beats the stylesheet rule (same
          // cascade-proofing as the 56px thumb fix). Focus indication
          // is NOT lost: the wrapper already shows focus-within teal
          // border + ring.
          style={{ outline: "none" }}
          onChange={(e) => {
            setQuery(e.target.value)
            if (!open && e.target.value.trim().length >= 2) setOpen(true)
          }}
          onFocus={() => {
            if (query.trim().length >= 2) setOpen(true)
          }}
          onBlur={() => {
            // 150ms grace so suggestion clicks register before the
            // dropdown unmounts.
            if (blurTimer.current) clearTimeout(blurTimer.current)
            blurTimer.current = setTimeout(() => setOpen(false), 150)
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search for dog food, cat litter, flea & tick, beds…"
          aria-label="Search shop, breeds, and guides"
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls={`${inputId}-listbox`}
          aria-autocomplete="list"
          aria-activedescendant={activeRowId}
          className="min-w-0 flex-1 bg-transparent text-[13px] leading-tight text-ink placeholder:text-ink-soft/60 focus:outline-none [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setQuery("")
              setDebouncedQuery("")
              setActiveIndex(-1)
              inputRef.current?.focus()
            }}
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-ink-soft hover:bg-[#f5f7f7] hover:text-black"
          >
            <X className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
          </button>
        )}
      </div>

      {showDropdown && (
        <div
          id={`${inputId}-listbox`}
          role="listbox"
          // Mega-menu panel (owner directive): a WIDE panel centered under
          // the search field — not a narrow column scroller. Rows keep the
          // 56px thumb fix (inline-sized wrapper + img) from 0887c7c8.
          className="custom-scrollbar absolute left-1/2 top-full z-50 mt-1 max-h-[70vh] w-[min(880px,92vw)] -translate-x-1/2 overflow-y-auto overscroll-contain rounded-xl border border-[#e5e8ea] bg-white pb-1.5 shadow-xl"
        >
          {/* The wait must be VISIBLE whenever products are in flight —
              not only when taxonomy found nothing. Taxonomy rows render
              instantly (client-side), products ride the API; gating this
              row on !hasAny made the dropdown look final — categories,
              subcategories, popular searches, no products — for the whole
              fetch (owner report 2026-10-22: "the products don't render
              in the search"). The row sits where Products will land. */}
          {productsLoading && (
            <div className="px-3 py-3 text-[11px] leading-relaxed text-ink-soft" role="status">
              Searching products…
            </div>
          )}

          {!results.hasAny && !productsLoading && (
            <div className="px-3 py-3 text-[11px] leading-relaxed text-ink-soft">
              No matches — try{" "}
              <span className="font-semibold text-ink">&ldquo;dog food&rdquo;</span>,{" "}
              <span className="font-semibold text-ink">&ldquo;cat litter&rdquo;</span>,{" "}
              <span className="font-semibold text-ink">&ldquo;flea &amp; tick&rdquo;</span>…
            </div>
          )}

          {results.products.length > 0 && (
            <SearchSection label="Products">
              {results.products.map((p, i) => {
                const idx = prodStart + i
                return (
                  <SearchRow
                    key={`prod-${p.id}`}
                    id={`${inputId}-opt-${idx}`}
                    active={idx === activeIndex}
                    onClick={() => navigateTo(`/products/${p.slug}`)}
                    onMouseEnter={() => setActiveIndex(idx)}
                  >
                    {/* Fixed 56px square thumb. The inline size is load-
                        bearing: .pawz-landing img { width: 100% } in
                        landing.css is un-layered and crushes the layered
                        w-14 utility — the image blew out to full row
                        width and the name/price columns collapsed to
                        zero (owner report 2026-10-21). The wrapper owns
                        the box; the img fills it proportionally. */}
                    <span className="block h-14 w-14 shrink-0 overflow-hidden rounded-md border border-ink/10 bg-[#f7f8f7]">
                      {p.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={p.image}
                          alt=""
                          loading="lazy"
                          draggable={false}
                          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center">
                          <PawPrint className="h-6 w-6 text-ink-soft" strokeWidth={1.5} aria-hidden="true" />
                        </span>
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-semibold leading-snug text-ink">{p.name}</span>
                      {(p.brand || p.category) && (
                        <span className="mt-0.5 block truncate text-[10px] uppercase tracking-[0.12em] text-ink-soft">
                          {[p.brand, p.category].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </span>
                    {p.priceCents > 0 && (
                      <span className="shrink-0 text-[12.5px] font-bold text-ink">
                        ${(p.priceCents / 100).toFixed(2)}
                      </span>
                    )}
                  </SearchRow>
                )
              })}
              <SearchRow
                id={`${inputId}-opt-${allStart}`}
                active={allStart === activeIndex}
                onClick={() => submitSearch(debouncedQuery)}
                onMouseEnter={() => setActiveIndex(allStart)}
              >
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-black" strokeWidth={1.7} aria-hidden="true" />
                <span className="flex-1 truncate font-semibold">
                  See all results for &ldquo;{debouncedQuery.trim()}&rdquo;
                </span>
              </SearchRow>
            </SearchSection>
          )}

          {results.categories.length > 0 && (
            <SearchSection label="Shop Categories">
              {results.categories.map((c, i) => {
                const idx = catStart + i
                return (
                  <SearchRow
                    key={`cat-${c.href}`}
                    id={`${inputId}-opt-${idx}`}
                    active={idx === activeIndex}
                    onClick={() => navigateTo(c.href)}
                    onMouseEnter={() => setActiveIndex(idx)}
                  >
                    <PawPrint className="h-3.5 w-3.5 shrink-0 text-black" strokeWidth={1.7} aria-hidden="true" />
                    <span className="flex-1 truncate">
                      <span className="font-semibold">{c.label}</span>
                      <span className="ml-2 text-[10px] uppercase tracking-[0.12em] text-ink-soft">
                        {c.animalName}
                      </span>
                    </span>
                    <ArrowRight className="h-3 w-3 shrink-0 text-ink-soft" strokeWidth={1.7} aria-hidden="true" />
                  </SearchRow>
                )
              })}
            </SearchSection>
          )}

          {results.subcategories.length > 0 && (
            <SearchSection label="Subcategories">
              {results.subcategories.map((s, i) => {
                const idx = subStart + i
                return (
                  <SearchRow
                    key={`sub-${s.href}`}
                    id={`${inputId}-opt-${idx}`}
                    active={idx === activeIndex}
                    onClick={() => navigateTo(s.href)}
                    onMouseEnter={() => setActiveIndex(idx)}
                  >
                    <PawPrint className="h-3.5 w-3.5 shrink-0 text-ink-soft" strokeWidth={1.7} aria-hidden="true" />
                    <span className="flex-1 truncate">
                      <span className="font-semibold">{s.label}</span>
                      <span className="ml-2 text-[10px] text-ink-soft">in {s.parentLabel}</span>
                    </span>
                  </SearchRow>
                )
              })}
            </SearchSection>
          )}

          {results.guides.length > 0 && (
            <SearchSection label="Guides">
              {results.guides.map((g, i) => {
                const idx = guideStart + i
                return (
                  <SearchRow
                    key={`guide-${g.href}`}
                    id={`${inputId}-opt-${idx}`}
                    active={idx === activeIndex}
                    onClick={() => navigateTo(g.href)}
                    onMouseEnter={() => setActiveIndex(idx)}
                  >
                    <ArrowRight className="h-3 w-3 shrink-0 text-black" strokeWidth={1.7} aria-hidden="true" />
                    <span className="flex-1 truncate font-semibold">{g.label}</span>
                  </SearchRow>
                )
              })}
            </SearchSection>
          )}

          <SearchSection label="Popular Searches">
            {POPULAR_SEARCHES.map((p, i) => {
              const idx = popStart + i
              return (
                <SearchRow
                  key={`pop-${p.query}`}
                  id={`${inputId}-opt-${idx}`}
                  active={idx === activeIndex}
                  onClick={() => submitSearch(p.query)}
                  onMouseEnter={() => setActiveIndex(idx)}
                >
                  <Search className="h-3.5 w-3.5 shrink-0 text-ink-soft" strokeWidth={1.7} aria-hidden="true" />
                  <span className="flex-1 truncate">{p.label}</span>
                  <span className="text-[10px] uppercase tracking-[0.12em] text-ink-soft">Shop</span>
                </SearchRow>
              )
            })}
          </SearchSection>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Section + row primitives — keep the field markup tidy and the styling
// spec in one place.
// ---------------------------------------------------------------------------

function SearchSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-b border-[#e5e8ea] last:border-0">
      <div className="px-3 pt-3 pb-1.5 text-[9.5px] font-bold uppercase tracking-[0.16em] text-ink-soft">
        {label}
      </div>
      <div>{children}</div>
    </div>
  )
}

function SearchRow({
  id,
  active,
  onClick,
  onMouseEnter,
  children,
}: {
  id: string
  active: boolean
  onClick: () => void
  onMouseEnter: () => void
  children: ReactNode
}) {
  return (
    <div
      id={id}
      role="option"
      aria-selected={active}
      onMouseEnter={onMouseEnter}
      onClick={onClick}
      className={`flex min-h-[44px] cursor-pointer items-center gap-2.5 px-3 py-2.5 text-[12px] text-ink hover:bg-[#f5f7f7] ${
        active ? "bg-[#f5f7f7]" : ""
      }`}
    >
      {children}
    </div>
  )
}

// ---------------------------------------------------------------------------
// HeaderSearch — the public entry. Renders the desktop persistent field
// (lg+), the mobile trigger button (< lg), and the mobile full-width
// overlay that takes over the header when open.
// ---------------------------------------------------------------------------

export function HeaderSearch() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [desktopFocusTick, setDesktopFocusTick] = useState(0)
  const pathname = usePathname()

  // Close the mobile overlay on route change — "adjust during render"
  // pattern (avoids setState-in-effect).
  const [lastPath, setLastPath] = useState(pathname)
  if (pathname !== lastPath) {
    setLastPath(pathname)
    setMobileOpen(false)
  }

  // ⌘K / Ctrl+K focuses the desktop field; the "aapawz:open-search" window
  // event (the mobilebar's Search entry) opens the mobile overlay on small
  // screens and focuses the field on large ones.
  useEffect(() => {
    const openSearch = () => {
      if (window.matchMedia("(min-width: 1024px)").matches) {
        setDesktopFocusTick((t) => t + 1)
      } else {
        setMobileOpen(true)
      }
    }
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        openSearch()
      }
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("aapawz:open-search", openSearch)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("aapawz:open-search", openSearch)
    }
  }, [])

  return (
    <>
      {/* Desktop: the persistent header search field (the global header's
          middle column — the /shop page's "big search bar" layout). */}
      <div className="hidden w-full min-w-0 max-w-none lg:block">
        <SearchField inputId="header-search-desktop" focusTick={desktopFocusTick} />
      </div>

      {/* Mobile: trigger button */}
      <button
        type="button"
        aria-label="Search"
        onClick={() => setMobileOpen(true)}
        className="flex h-9 w-9 items-center justify-center rounded text-ink hover:bg-black/5 lg:hidden"
      >
        <Search className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
      </button>

      {/* Mobile overlay — PORTALED to the document root (owner report
          2026-10-21: "the search bar does not work on mobile"). This
          component renders inside the header's .head-search container,
          which is display:none at phone widths (Search/Account/Bag live
          only on the bottom rail) — an overlay rendered in that subtree
          could never appear, portal or not. At the root it renders as a
          fixed top bar over the header zone; the field's results
          dropdown flows over the page below it. */}
      {mobileOpen &&
        createPortal(
          <div className="fixed inset-x-0 top-0 z-[70] flex items-center gap-2 bg-white px-3 py-3 shadow-[0_1px_0_rgba(23,25,28,0.1),0_12px_32px_rgba(23,25,28,0.12)] lg:hidden">
            <div className="flex-1">
              <SearchField
                inputId="header-search-mobile"
                autoFocus
                onClose={() => setMobileOpen(false)}
              />
            </div>
            <button
              type="button"
              aria-label="Close search"
              onClick={() => setMobileOpen(false)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded text-ink hover:bg-black/5"
            >
              <X className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
            </button>
          </div>,
          document.body,
        )}
    </>
  )
}
