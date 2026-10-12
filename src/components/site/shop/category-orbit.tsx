"use client"

// ---------------------------------------------------------------------------
// CategoryOrbit — the overhead round-circle category strip.
//
// Restores the pre-hero overhead category slider in circle form. CONVENTION
// (owner-approved): the rail shows CATEGORY circles only — a category's
// subcategories are REVEALED ON HOVER/FOCUS as a popover of smaller circles
// directly beneath the hovered category. Subcategories never crowd the main
// rail (that flat "subcategories before categories" strip is gone).
//
// Every circle: category hero image when available, otherwise its unique
// Lucide icon from the CATEGORY_ICONS registry, label underneath. The rail
// scrolls horizontally with fading chevron arrows, keyboard support, no
// visible scrollbar.
//
// Used on /shop and every /shop/** category page (animal → department →
// subcategory), mounted overhead directly beneath the page hero.
// ---------------------------------------------------------------------------

import { useEffect, useRef, useState, type KeyboardEvent, type FocusEvent as ReactFocusEvent } from "react"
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
  /** Subcategories — revealed in a hover/focus popover under the circle. */
  children?: OrbitItem[]
}

function CircleFace({ item, size }: { item: OrbitItem; size: "md" | "sm" }) {
  const Icon = (item.iconKey && CATEGORY_ICONS[item.iconKey]) || PawPrint
  const dims = size === "md" ? "h-[76px] w-[76px] md:h-[92px] md:w-[92px]" : "h-14 w-14"
  const icon = size === "md" ? "h-8 w-8 md:h-9 md:w-9" : "h-6 w-6"
  return (
    <span
      className={`relative block overflow-hidden rounded-full bg-[#F4F1EC] ring-1 ring-neutral-200 transition duration-200 group-hover:scale-[1.06] group-hover:ring-2 group-hover:ring-neutral-900 ${dims}`}
    >
      {item.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={item.image}
          alt=""
          loading="lazy"
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <span className={`absolute inset-0 flex items-center justify-center ${size === "md" ? "text-neutral-900" : "text-neutral-700"}`}>
          <Icon className={icon} aria-hidden="true" />
        </span>
      )}
    </span>
  )
}

function SubCircle({ item }: { item: OrbitItem }) {
  return (
    <Link
      href={item.href}
      className="group/sub flex w-[72px] shrink-0 flex-col items-center gap-1.5 text-center"
    >
      <CircleFace item={item} size="sm" />
      <span className="line-clamp-2 text-[10px] font-semibold leading-tight text-neutral-600 transition group-hover/sub:text-black">
        {item.name}
      </span>
    </Link>
  )
}

function OrbitCircle({ item }: { item: OrbitItem }) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const hasKids = !!item.children && item.children.length > 0

  const place = () => {
    const el = wrapRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    // Panel renders at `left` with translateX(-50%), so clamp the CENTER so
    // the widest possible panel (min(640, vw-24)) never leaves the viewport.
    const panelMax = Math.min(640, window.innerWidth - 24)
    const half = panelMax / 2
    const center = Math.min(Math.max(r.left + r.width / 2, half + 12), window.innerWidth - half - 12)
    setPos({ top: r.bottom + 10, left: center })
  }

  const openPanel = () => {
    if (!hasKids) return
    if (closeTimer.current) clearTimeout(closeTimer.current)
    place()
    setOpen(true)
  }

  const scheduleClose = () => {
    if (!hasKids) return
    if (closeTimer.current) clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => setOpen(false), 140)
  }

  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
  }

  useEffect(() => {
    if (!open) return
    const onScroll = () => setOpen(false)
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false)
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("keydown", onKey)
    }
  }, [open])

  // Reposition on resize while open.
  useEffect(() => {
    if (!open) return
    const onResize = () => place()
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [open])

  const onMouseEnter = () => {
    // React synthesizes mouseenter semantics from native mouseover pairs —
    // no nativeEvent type check here, it would never match.
    openPanel()
  }
  const onBlur = (e: ReactFocusEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) scheduleClose()
  }
  const onFocus = (e: ReactFocusEvent) => {
    if (e.target === e.currentTarget || wrapRef.current?.contains(e.target as Node)) {
      if ((e.target as HTMLElement).closest("[data-orbit-panel]") == null) openPanel()
    }
  }

  return (
    <div
      ref={wrapRef}
      className="group relative flex w-[88px] shrink-0 snap-start flex-col items-center gap-2 text-center md:w-[104px]"
      onMouseEnter={onMouseEnter}
      onMouseLeave={scheduleClose}
      onBlur={onBlur}
      onFocus={onFocus}
    >
      <Link href={item.href} aria-haspopup={hasKids ? "true" : undefined}>
        <CircleFace item={item} size="md" />
        <span className="mt-2 block line-clamp-2 text-[11px] font-semibold leading-tight text-ink transition group-hover:text-black md:text-xs">
          {item.name}
        </span>
      </Link>
      {hasKids && (
        <span className="pointer-events-none absolute -top-1.5 right-2 flex h-4 w-4 items-center justify-center rounded-full bg-neutral-900 text-[9px] font-bold text-white md:right-2.5" aria-hidden="true">
          {Math.min(item.children!.length, 99)}
        </span>
      )}
      {open && pos && (
        <div
          data-orbit-panel
          ref={panelRef}
          role="group"
          aria-label={`${item.name} subcategories`}
          onMouseEnter={cancelClose}
          onMouseLeave={scheduleClose}
          className="fixed z-50 max-h-[300px] w-[min(640px,calc(100vw-24px))] overflow-y-auto rounded-2xl border border-neutral-200 bg-white p-4 shadow-2xl"
          style={{ top: pos.top, left: pos.left, transform: "translateX(-50%)" }}
        >
          <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.14em] text-neutral-400">
            {item.name} — shop by subcategory
          </p>
          <div className="flex flex-wrap justify-start gap-x-4 gap-y-3">
            {item.children!.map((sub) => (
              <SubCircle key={sub.href} item={sub} />
            ))}
          </div>
        </div>
      )}
    </div>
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
    "absolute top-[38px] z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white text-neutral-900 shadow-md ring-1 ring-neutral-200 transition hover:bg-neutral-900 hover:text-white md:flex"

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
            className="no-scrollbar flex snap-x gap-4 overflow-x-auto scroll-smooth px-1 pb-1 outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/30 md:gap-5"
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
