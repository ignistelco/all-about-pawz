"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ChevronLeft, ChevronRight } from "lucide-react"

export type DealSlide = {
  slug: string
  name: string
  brand: string | null
  image: string
  priceCents: number
  compareAtCents: number | null
  /** Name of the shop selling this item (seller's shop or Pawz Shop). */
  soldByName: string
}

const usd = (c: number) => `$${(c / 100).toFixed(2)}`

export function DealsSlider({ slides, heading }: { slides: DealSlide[]; heading: string }) {
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    if (paused || slides.length < 2) return
    const t = setInterval(() => setI((n) => (n + 1) % slides.length), 6000)
    return () => clearInterval(t)
  }, [paused, slides.length])
  if (slides.length === 0) return null
  const go = (n: number) => setI((n + slides.length) % slides.length)

  return (
    <section className="px-6 pb-7 lg:px-12" aria-roledescription="carousel" aria-label={heading}>
      <div
        className="relative mx-auto max-w-7xl overflow-hidden border border-[#0A0A0A]/15 bg-white"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        <div className="flex transition-transform duration-500 ease-out" style={{ transform: `translateX(-${i * 100}%)` }}>
          {slides.map((s, idx) => {
            const pct = s.compareAtCents && s.compareAtCents > s.priceCents ? Math.round((1 - s.priceCents / s.compareAtCents) * 100) : null
            return (
              <Link
                key={s.slug}
                href={`/products/${s.slug}`}
                className="grid min-w-full grid-cols-1 sm:grid-cols-[1.2fr_1fr]"
                aria-hidden={idx !== i}
                tabIndex={idx === i ? 0 : -1}
              >
                <div className="relative aspect-[16/10] bg-neutral-100 sm:aspect-auto sm:min-h-[280px]">
                  <img src={s.image} alt={s.name} loading={idx === 0 ? "eager" : "lazy"} className="absolute inset-0 h-full w-full object-cover" />
                </div>
                <div className="flex flex-col justify-center gap-2 bg-[#0A0A0A] px-6 py-6 text-white sm:px-9">
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#F2C500]">{pct ? `${pct}% off` : "Featured"}</p>
                  {s.brand && <p className="text-[12px] font-bold uppercase tracking-[0.12em] text-white/70">{s.brand}</p>}
                  <h2 className="line-clamp-3 font-display text-[22px] font-bold leading-tight sm:text-[28px]">{s.name}</h2>
                  <p className="mt-1 flex items-baseline gap-3">
                    <span className="text-[30px] font-bold">{usd(s.priceCents)}</span>
                    {pct && s.compareAtCents && <span className="text-[16px] text-white/60 line-through">{usd(s.compareAtCents)}</span>}
                  </p>
                  <p className="text-[12px] font-semibold text-white/70">Sold by {s.soldByName}</p>
                  <span className="mt-2 inline-flex min-h-11 w-fit items-center bg-[#F2C500] px-5 text-[12px] font-bold uppercase tracking-[0.1em] text-[#0A0A0A]">Shop now</span>
                </div>
              </Link>
            )
          })}
        </div>
        {slides.length > 1 && (
          <>
            <button onClick={() => go(i - 1)} aria-label="Previous slide" className="absolute left-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center border border-neutral-300 bg-white/95 text-[#0A0A0A] hover:bg-white">
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button onClick={() => go(i + 1)} aria-label="Next slide" className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center border border-neutral-300 bg-white/95 text-[#0A0A0A] hover:bg-white">
              <ChevronRight className="h-5 w-5" />
            </button>
            <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-2">
              {slides.map((s, d) => (
                <button key={s.slug} onClick={() => setI(d)} aria-label={`Slide ${d + 1}`} className={`h-2 w-2 rounded-full ${d === i ? "bg-[#F2C500]" : "bg-white/70"}`} />
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  )
}
