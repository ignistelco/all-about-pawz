"use client"

import React from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { SORT_OPTIONS, type SortKey } from "@/lib/shop/types"

// ---------------------------------------------------------------------------
// MarketToolbar — the category grid's toolbar (Task 3), market-styled:
// "N products" count + the sort select. Sort commits to the SAME URL param
// the legacy PlpToolbar used (?sort=…&page reset) so the server re-resolves
// the grid — the URL-param system IS "filters carry forward".
// ---------------------------------------------------------------------------

export function MarketToolbar({
  total,
  shown,
  sort,
}: {
  total: number
  shown: number
  sort: SortKey
}) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const setSort = (value: string) => {
    const params = new URLSearchParams(searchParams.toString())
    params.set("sort", value)
    params.delete("page")
    router.push(`${pathname}?${params.toString()}`, { scroll: false })
  }

  return (
    <div className="toolbar market-toolbar">
      <div className="filters" role="group" aria-label="Filter products" />
      <label className="sortlabel">
        Sort{" "}
        <select
          id="productSort"
          aria-label="Sort products"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          {SORT_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <span className="productcount" id="productCount" aria-live="polite">
        {shown === total
          ? `${total} product${total === 1 ? "" : "s"}`
          : `${shown} of ${total} products`}
      </span>
    </div>
  )
}
