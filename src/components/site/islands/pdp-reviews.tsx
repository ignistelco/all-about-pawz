"use client"

import { useMemo, useState } from "react"
import { Heart } from "@phosphor-icons/react"
import { PdpStars, ReviewForm } from "@/components/site/islands/product-detail"
import type { PdpReview } from "@/lib/shop/taxonomy-db"

function fmtDate(iso: string | null): string {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
}

type SortKey = "recent" | "highest" | "lowest"

const SORT_LABELS: Record<SortKey, string> = {
  recent: "Most Recent",
  highest: "Highest Rated",
  lowest: "Lowest Rated",
}

export function PdpReviews({
  productId,
  ratingAvg,
  ratingCount,
  reviews,
}: {
  productId: string
  ratingAvg: number | null
  ratingCount: number
  reviews: PdpReview[]
}) {
  const [sort, setSort] = useState<SortKey>("recent")
  const [saved, setSaved] = useState<Record<string, boolean>>({})

  const histogram = useMemo(() => {
    const total = Math.max(1, reviews.length)
    return [5, 4, 3, 2, 1].map((star) => {
      const count = reviews.filter((r) => Math.round(r.rating) === star).length
      return { star, count, pct: Math.round((count / total) * 100) }
    })
  }, [reviews])

  const sorted = useMemo(() => {
    const arr = [...reviews]
    if (sort === "highest") arr.sort((x, y) => y.rating - x.rating)
    else if (sort === "lowest") arr.sort((x, y) => x.rating - y.rating)
    else
      arr.sort(
        (x, y) =>
          new Date(y.createdAt ?? 0).getTime() - new Date(x.createdAt ?? 0).getTime(),
      )
    return arr
  }, [reviews, sort])

  return (
    <section id="reviews" className="scroll-mt-24 bg-white px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <div className="mx-auto max-w-7xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="text-[20px] font-bold tracking-[-0.01em] text-neutral-900 lg:text-[22px]">
            Customer Reviews
          </h2>
          <label className="flex items-center gap-2 text-[13px] text-neutral-500">
            Sort by:
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
              className="cursor-pointer rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-[13px] font-medium text-neutral-900"
            >
              {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
                <option key={k} value={k}>
                  {SORT_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-5 flex flex-col gap-8 lg:flex-row lg:gap-14">
          {/* Summary */}
          <div className="shrink-0">
            <div className="flex items-center gap-3">
              <span className="text-[40px] font-bold leading-none tracking-[-0.02em] text-neutral-900">
                {ratingAvg != null ? ratingAvg.toFixed(1) : "—"}
              </span>
              <div>
                <PdpStars value={ratingAvg ?? 0} size={16} />
                <p className="mt-1 text-[13px] text-neutral-500">
                  {ratingCount > 0 ? `${ratingCount.toLocaleString()} reviews` : "No reviews yet"}
                </p>
              </div>
            </div>
            {reviews.length > 0 && (
              <div className="mt-4 w-56" aria-label="Rating distribution">
                {histogram.map((h) => (
                  <div key={h.star} className="flex items-center gap-2 py-[3px] text-[12px] text-neutral-500">
                    <span className="w-6 shrink-0 font-semibold">{h.star} ★</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-neutral-100">
                      <div className="h-full rounded-full bg-neutral-900" style={{ width: `${h.pct}%` }} />
                    </div>
                    <span className="w-8 shrink-0 text-right">{h.pct}%</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Review list */}
          <div className="min-w-0 flex-1">
            {sorted.length > 0 ? (
              <ul className="divide-y divide-neutral-200 border-y border-neutral-200">
                {sorted.map((r) => (
                  <li key={r.id} className="flex gap-4 py-5">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-neutral-200 text-[13px] font-bold text-neutral-600" aria-hidden>
                          {r.author.charAt(0).toUpperCase()}
                        </span>
                        <span className="text-[13.5px] font-bold text-neutral-900">{r.author}</span>
                        {r.verified && (
                          <span className="text-[11.5px] text-neutral-400">· Verified Purchase</span>
                        )}
                      </div>
                      <div className="mt-2">
                        <PdpStars value={r.rating} size={13} />
                      </div>
                      {r.title && (
                        <h3 className="mt-1.5 text-[14.5px] font-bold text-neutral-900">{r.title}</h3>
                      )}
                      {r.body && (
                        <p className="mt-1 max-w-2xl text-[13.5px] leading-[1.75] text-neutral-600">{r.body}</p>
                      )}
                      {r.createdAt && (
                        <p className="mt-1.5 text-[12px] text-neutral-400">{fmtDate(r.createdAt)}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label={saved[r.id] ? "Unsave review" : "Save review"}
                      aria-pressed={!!saved[r.id]}
                      onClick={() => setSaved((s) => ({ ...s, [r.id]: !s[r.id] }))}
                      className={`flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors ${
                        saved[r.id]
                          ? "border-[#E53935] text-[#E53935]"
                          : "border-neutral-200 text-neutral-400 hover:border-neutral-400 hover:text-neutral-700"
                      }`}
                    >
                      <Heart size={16} weight={saved[r.id] ? "fill" : "regular"} aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-2xl border border-neutral-200 bg-neutral-50 p-8 text-center text-[14px] text-neutral-500">
                No reviews yet — be the first to share how it worked for your pet.
              </p>
            )}
          </div>
        </div>

        <div className="mt-8 max-w-3xl">
          <ReviewForm productId={productId} />
        </div>
      </div>
    </section>
  )
}
