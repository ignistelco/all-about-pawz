"use client"

// ---------------------------------------------------------------------------
// CategoryOrbit — the overhead round-circle category strip.
//
// Restores the pre-hero overhead category slider in circle form: every
// category & subcategory associated with the current page renders as a
// circular chip (category hero image when available, otherwise its unique
// Lucide icon from the CATEGORY_ICONS registry) with a label underneath.
// Horizontally scrollable with fading chevron arrows on each end,
// keyboard-scrollable, no visible scrollbar.
//
// Used on /shop and every /shop/** category page (animal → department →
// subcategory), mounted overhead directly beneath the page hero.
// ---------------------------------------------------------------------------

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import Link from "next/link"
import { ChevronLeft, ChevronRight, PawPrint } from "lucide-react"
import { CATEGORY_ICONS } from "./category-icons"

export type OrbitItem = {
  name: string
  href: string
  /** Category hero image (from /Shop/categories pipeline). Wins over icon. */
  image?: string | null
  /** Key into CATEGORY_ICONS, e.g. "cat/food" or "dog". Icon fallback. */
  iconKey?: string | null
  count?: number
}

function OrbitCircle({ item }: { item: OrbitItem }) {
  const Icon = (item.iconKey && CATEGORY_ICONS[item.iconKey]) || PawPrint
  return (
    <Link
      href={item.href}
      className="group flex w-[88px] shrink-0 snap-start flex-col items-center gap-2 text-center md:w-[104px]"
    >
      <span className="relative block h-[76px] w-[76px] overflow-hidden rounded-full bg-[#F4F1EC] ring-1 ring-neutral-200 transition duration-200 group-hover:scale-[1.06] group-hover:ring-2 group-hover:ring-[#C8102E] md:h-[92px] md:w-[92px]">
        {item.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.image}
            alt=""
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center text-[#002B5C]">
            <Icon className="h-8 w-8 md:h-9 md:w-9" aria-hidden="true" />
          </span>
        )}
      </span>
      <span className="line-clamp-2 text-[11px] font-semibold leading-tight text-ink transition group-hover:text-[#C8102E] md:text-xs">
        {item.name}
      </span>
    </Link>
  )
}

export function CategoryOrbit({
  id,
  title,
  items,
}: {
  id?: string
  title?: string
  items: OrbitItem[]
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [canLeft, setCanLeft] = useState(false)
  const [canRight, setCanRight] = useState(false)

  const updateScrollState = () => {
    const el = scrollRef.current
    if (!el) return
    setCanLeft(el.scrollLeft > 2)
    setCanRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 2)
  }

  useEffect(() => {
    updateScrollState()
    const el = scrollRef.current
    if (!el) return
    el.addEventListener("scroll", updateScrollState, { passive: true })
    window.addEventListener("resize", updateScrollState)
    return () => {
      el.removeEventListener("scroll", updateScrollState)
      window.removeEventListener("resize", updateScrollState)
    }
  }, [items.length])

  // Don't render an empty strip.
  if (items.length === 0) return null

  const scrollByItems = (direction: 1 | -1) => {
    const el = scrollRef.current
    if (!el) return
    const delta = Math.round(el.clientWidth * 0.8) * direction
    el.scrollBy({ left: delta, behavior: "smooth" })
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault()
      scrollByItems(-1)
    } else if (e.key === "ArrowRight") {
      e.preventDefault()
      scrollByItems(1)
    }
  }

  const arrowCls =
    "absolute top-[38px] z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[#002B5C] shadow-md ring-1 ring-neutral-200 transition hover:bg-[#002B5C] hover:text-white md:flex"

  return (
    <section id={id} className="border-b border-neutral-200 bg-white" aria-label={title || "Category shortcuts"}>
      <div className="mx-auto max-w-7xl px-4 py-6 lg:px-12">
        {title ? <p className="eyebrow">{title}</p> : null}
        <div className="relative mt-2">
          {canLeft ? (
            <button
              type="button"
              onClick={() => scrollByItems(-1)}
              aria-label="Scroll categories left"
              className={`${arrowCls} -left-3`}
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
          ) : null}
          <div
            ref={scrollRef}
            onKeyDown={onKeyDown}
            tabIndex={0}
            role="region"
            aria-label={title || "Categories"}
            className="no-scrollbar flex snap-x gap-4 overflow-x-auto scroll-smooth px-1 pb-1 outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40 md:gap-5"
          >
            {items.map((it) => (
              <OrbitCircle key={it.href} item={it} />
            ))}
          </div>
          {canRight ? (
            <button
              type="button"
              onClick={() => scrollByItems(1)}
              aria-label="Scroll categories right"
              className={`${arrowCls} -right-3`}
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
    </section>
  )
}
