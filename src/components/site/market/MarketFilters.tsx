"use client"

import React, { useState } from "react"
import { usePathname, useRouter } from "next/navigation"
import { ChevronDown, ChevronUp, Search, Star } from "lucide-react"
import type { FilterSection } from "@/lib/shop/types"
import type { AppliedUrl } from "@/components/site/shop/shop-sidebar"

// ---------------------------------------------------------------------------
// MarketFilters — the category pages' facet rail (Task 3), market-styled.
//
// This is the "filters carry forward" surface: it reuses the Plp system's
// EXACT URL-param commit logic (instant-apply — every change pushes the same
// URL the legacy ShopSidebar built; the server re-resolves the grid from
// searchParams, so filters/sort/pagination all keep working through the
// /shop-filtered rewrite):
//     ?priceBucket=25-50&rating=4&availability=in-stock&brand=a,b&<facet>=…
//
// Rendered inside the market sidebar rail (below the taxonomy tree) as a
// collapsible FILTERS block; collapses to nothing on mobile's 2-col grid.
// ---------------------------------------------------------------------------

const EMPTY_APPLIED: AppliedUrl = {
  minPrice: "",
  maxPrice: "",
  priceBucket: null,
  rating: null,
  availability: [],
  facets: {},
  q: "",
}

function buildHref(next: AppliedUrl, path: string): string {
  const params = new URLSearchParams()
  if (next.minPrice.trim()) params.set("minPrice", next.minPrice.trim())
  if (next.maxPrice.trim()) params.set("maxPrice", next.maxPrice.trim())
  if (next.priceBucket) params.set("priceBucket", next.priceBucket)
  if (next.rating) params.set("rating", next.rating)
  if (next.availability.length > 0) params.set("availability", next.availability.join(","))
  if (next.q.trim()) params.set("q", next.q.trim())
  for (const [key, values] of Object.entries(next.facets)) {
    if (values.length > 0) params.set(key, values.join(","))
  }
  const qs = params.toString()
  return qs ? `${path}?${qs}` : path
}

export function MarketFilters({
  sections,
  applied,
  hideHeader,
}: {
  sections: FilterSection[]
  applied: AppliedUrl
  /** When the FILTER icon next to "Browse categories" owns the toggle
   * (MarketPlpGrid), the in-rail header button is hidden. */
  hideHeader?: boolean
}) {
  const router = useRouter()
  const pathname = usePathname()
  const [open, setOpen] = useState(() => hasAnyApplied(applied))

  const [draft, setDraft] = useState<AppliedUrl>(applied)
  const [sectionQueries, setSectionQueries] = useState<Record<string, string>>({})
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({})

  if (sections.length === 0) return null

  // Keep the draft in lockstep with the URL (server re-render).
  const appliedCount = countApplied(applied)

  const commit = (next: AppliedUrl) => {
    setDraft(next)
    router.push(buildHref(next, pathname), { scroll: false })
  }

  const clearAll = () => {
    setDraft(EMPTY_APPLIED)
    setSectionQueries({})
    setExpandedSections({})
    router.push(pathname, { scroll: false })
  }

  const toggleAvailability = (value: string) => {
    commit({
      ...draft,
      availability: draft.availability.includes(value)
        ? draft.availability.filter((v) => v !== value)
        : [...draft.availability, value],
    })
  }

  const toggleFacet = (key: string, value: string) => {
    const cur = draft.facets[key] || []
    const next = cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value]
    commit({
      ...draft,
      facets: { ...draft.facets, [key]: next },
    })
  }

  const setBucket = (value: string) => {
    commit({ ...draft, priceBucket: draft.priceBucket === value ? null : value })
  }

  const setRating = (value: string) => {
    commit({ ...draft, rating: draft.rating === value ? null : value })
  }

  return (
    <div className="market-filters">
      {!hideHeader && (
        <button
          type="button"
          className="market-filters-head"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <span>
            Filters
            {appliedCount > 0 && <span className="market-filters-count"> ({appliedCount})</span>}
          </span>
          <span className="side-chevron" aria-hidden="true">
            {open ? "−" : "+"}
          </span>
        </button>
      )}
      {/* In-body clear only in rail mode (hideHeader=false) — the filter
          drawer's header owns the Clear all when the icon owns the toggle. */}
      {!hideHeader && appliedCount > 0 && (
        <button type="button" className="market-filters-clear" onClick={clearAll}>
          Clear all
        </button>
      )}
      {(hideHeader ? true : open) && (
        <div className="market-filters-body">
          {sections.map((section) => (
            <FilterBlock key={section.kind === "check" ? `check-${section.key}` : section.kind} label={section.label}>
              {section.kind === "price" && (
                <div className="market-filters-space">
                  <div className="market-price-inputs">
                    <PriceInput
                      label="Min"
                      value={draft.minPrice}
                      onChange={(v) => setDraft((d) => ({ ...d, minPrice: v, priceBucket: null }))}
                      onCommit={() => commit(draft)}
                    />
                    <span aria-hidden="true">—</span>
                    <PriceInput
                      label="Max"
                      value={draft.maxPrice}
                      onChange={(v) => setDraft((d) => ({ ...d, maxPrice: v, priceBucket: null }))}
                      onCommit={() => commit(draft)}
                    />
                  </div>
                  <ul>
                    {section.buckets.map((b) => (
                      <li key={b.value}>
                        <CheckRow
                          checked={draft.priceBucket === b.value}
                          onToggle={() => setBucket(b.value)}
                          label={b.label}
                          count={b.count}
                          name="Price"
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {section.kind === "rating" && (
                <ul>
                  {section.rows.map((r) => (
                    <li key={r.value}>
                      <CheckRow
                        checked={draft.rating === r.value}
                        onToggle={() => setRating(r.value)}
                        label={
                          <span className="market-rating-label">
                            <span className="market-stars" aria-hidden="true">
                              {Array.from({ length: 5 }).map((_, i) => (
                                <Star
                                  key={i}
                                  className={`market-star ${i < Number.parseInt(r.value, 10) ? "filled" : ""}`}
                                  strokeWidth={1.5}
                                />
                              ))}
                            </span>
                            <span className="sr-only">{r.label}</span>
                            <span aria-hidden="true">&amp; up</span>
                          </span>
                        }
                        count={r.count}
                        name={`Rating ${r.label}`}
                      />
                    </li>
                  ))}
                </ul>
              )}

              {section.kind === "check" && section.key === "availability" && (
                <ul>
                  {section.options.map((o) => (
                    <li key={o.value}>
                      <CheckRow
                        checked={draft.availability.includes(o.value)}
                        onToggle={() => toggleAvailability(o.value)}
                        label={o.label}
                        count={o.count}
                        name={section.label}
                      />
                    </li>
                  ))}
                </ul>
              )}

              {section.kind === "check" && section.key !== "availability" && (
                <FacetCheckList
                  section={section}
                  draft={draft}
                  onToggle={toggleFacet}
                  sectionQueries={sectionQueries}
                  setSectionQueries={setSectionQueries}
                  expandedSections={expandedSections}
                  setExpandedSections={setExpandedSections}
                />
              )}
            </FilterBlock>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function hasAnyApplied(a: AppliedUrl): boolean {
  return countApplied(a) > 0
}

function countApplied(a: AppliedUrl): number {
  const facetCount = Object.values(a.facets).reduce((s, vs) => s + vs.length, 0)
  return (
    (a.minPrice.trim() ? 1 : 0) +
    (a.maxPrice.trim() ? 1 : 0) +
    (a.priceBucket ? 1 : 0) +
    (a.rating ? 1 : 0) +
    a.availability.length +
    facetCount +
    (a.q.trim() ? 1 : 0)
  )
}

function FilterBlock({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="market-filter-section">
      <p className="market-filter-label">{label}</p>
      {children}
    </div>
  )
}

function PriceInput({
  label,
  value,
  placeholder,
  onChange,
  onCommit,
}: {
  label: string
  value: string
  placeholder?: string
  onChange: (v: string) => void
  onCommit: () => void
}) {
  return (
    <label className="market-price-input">
      <span aria-hidden="true">$</span>
      <span className="sr-only">{label} price</span>
      <input
        type="text"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ""))}
        onBlur={onCommit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            onCommit()
          }
        }}
        placeholder={placeholder ?? "MIN"}
        aria-label={`${label} price in dollars`}
      />
    </label>
  )
}

function CheckRow({
  checked,
  onToggle,
  label,
  count,
  name,
}: {
  checked: boolean
  onToggle: () => void
  label: React.ReactNode
  count: number
  name: string
}) {
  return (
    <label className="market-check-row">
      <input type="checkbox" checked={checked} onChange={() => onToggle()} name={name} />
      <span className="market-check-box" aria-hidden="true">
        <svg viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="M2 6.5 4.5 9 10 3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className="market-check-label">{label}</span>
      {count > 0 && <span className="market-check-count">({count})</span>}
    </label>
  )
}

function FacetCheckList({
  section,
  draft,
  onToggle,
  sectionQueries,
  setSectionQueries,
  expandedSections,
  setExpandedSections,
}: {
  section: Extract<FilterSection, { kind: "check" }>
  draft: AppliedUrl
  onToggle: (key: string, value: string) => void
  sectionQueries: Record<string, string>
  setSectionQueries: React.Dispatch<React.SetStateAction<Record<string, string>>>
  expandedSections: Record<string, boolean>
  setExpandedSections: React.Dispatch<React.SetStateAction<Record<string, boolean>>>
}) {
  const key = section.key
  const query = sectionQueries[key] || ""
  const expanded = expandedSections[key] === true
  const defaultVisible = section.defaultVisible ?? 6
  const isSearchable = section.searchable === true
  const isCollapsible = section.collapsible === true

  // Checked options first, then alphabetical — stable per render.
  const sortedOptions = [...section.options].sort((a, b) => {
    const aChecked = (draft.facets[key] || []).includes(a.value) ? 0 : 1
    const bChecked = (draft.facets[key] || []).includes(b.value) ? 0 : 1
    if (aChecked !== bChecked) return aChecked - bChecked
    return a.label.localeCompare(b.label)
  })

  const filtered = isSearchable
    ? sortedOptions.filter((o) => o.label.toLowerCase().includes(query.toLowerCase()))
    : sortedOptions

  const showAll = expanded || !isCollapsible || filtered.length <= defaultVisible
  const visibleOptions = showAll ? filtered : filtered.slice(0, defaultVisible)

  return (
    <div>
      {isSearchable && (
        <div className="market-facet-search">
          <Search className="market-facet-search-icon" strokeWidth={2} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setSectionQueries((q) => ({ ...q, [key]: e.target.value }))}
            placeholder={`Search ${section.label.toLowerCase()}…`}
            aria-label={`Search ${section.label}`}
          />
        </div>
      )}

      {filtered.length === 0 ? (
        <p className="market-facet-empty">
          {isSearchable && query ? "No matches in this facet." : "No options yet."}
        </p>
      ) : (
        <>
          <ul>
            {visibleOptions.map((o) => {
              const checked = (draft.facets[key] || []).includes(o.value)
              return (
                <li key={o.value}>
                  <CheckRow
                    checked={checked}
                    onToggle={() => onToggle(key, o.value)}
                    label={o.label}
                    count={o.count}
                    name={section.label}
                  />
                </li>
              )
            })}
          </ul>

          {isCollapsible && filtered.length > defaultVisible && (
            <button
              type="button"
              className="market-facet-more"
              onClick={() => setExpandedSections((s) => ({ ...s, [key]: !expanded }))}
              aria-expanded={expanded}
              aria-label={`${expanded ? "Show less" : "Show all"} ${section.label}`}
            >
              {expanded ? (
                <>
                  Show less <ChevronUp className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                </>
              ) : (
                <>
                  Show all <ChevronDown className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                </>
              )}
            </button>
          )}
        </>
      )}
    </div>
  )
}
