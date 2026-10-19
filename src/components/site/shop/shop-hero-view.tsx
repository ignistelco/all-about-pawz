"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react"

export type HeroSlide = {
  key: string
  image: string
  /** "contain" keeps a product photo at native proportions on white; "cover" is for art-directed photos. */
  fit: "cover" | "contain"
  eyebrow: string
  title: string
  sub?: string
  price?: string
  /** Name of the shop selling the featured product (product slides only). */
  soldByName?: string
  compare?: string
  code?: string
  cta: { label: string; href: string }
  note?: string
}

export type HeroTile = { key: string; image: string; title: string; body: string; cta: string; href: string }

type Offer = { id: string; name: string; code: string; description: string | null; finePrint: string | null; ctaLabel: string | null }

const OFFER_IMAGE = "/images/hero_grooming_dog_1791411047518.jpg"

/** Offers carry a CTA label from the CMS but no target route. Map the
 *  label's intent to the real page: booking labels deep link to the
 *  appointment wizard; shopping labels deep link to the sale shelf. (This
 *  hero renders ON /shop — a generic "/shop" CTA would be a link to
 *  nowhere.) */
function offerCtaHref(label: string | null): string {
  return (label || "").toLowerCase().includes("book") ? "/book/appointment" : "/shop/sale"
}

export function ShopHeroView({ slides, tiles, label }: { slides: HeroSlide[]; tiles: HeroTile[]; label: string }) {
  const [offer, setOffer] = useState<Offer | null>(null)
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    let live = true
    fetch("/api/promos/eligible?placement=shop", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => live && Array.isArray(d?.offers) && setOffer(d.offers[0] || null))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  const all: HeroSlide[] = offer
    ? [
        {
          key: `offer-${offer.id}`,
          image: OFFER_IMAGE,
          fit: "cover",
          eyebrow: "Current shop offer",
          title: offer.name,
          sub: offer.description || undefined,
          code: offer.code,
          cta: { label: offer.ctaLabel || "Shop now", href: offerCtaHref(offer.ctaLabel) },
          note: offer.finePrint || undefined,
        },
        ...slides,
      ]
    : slides

  useEffect(() => {
    if (paused || all.length < 2) return
    const t = setInterval(() => setI((n) => (n + 1) % all.length), 6500)
    return () => clearInterval(t)
  }, [paused, all.length])

  if (all.length === 0) return null
  const go = (n: number) => setI((n + all.length) % all.length)
  const cur = Math.min(i, all.length - 1)

  return (
    <section className="px-4 pb-6 pt-4 lg:px-12" aria-label={label}>
      <div className="mx-auto grid max-w-7xl gap-3 lg:grid-cols-[2fr_1fr]">
        <div className="relative overflow-hidden rounded-xl bg-[#0A0A0A]" aria-roledescription="carousel" aria-label={label}>
          <div className="flex transition-transform duration-500 ease-out" style={{ transform: `translateX(-${cur * 100}%)` }}>
            {all.map((s, idx) => (
              <div key={s.key} className="grid min-w-full grid-cols-1 sm:min-h-[340px] sm:grid-cols-[1fr_1fr]" aria-hidden={idx !== cur}>
                <div className={`relative h-[220px] sm:h-auto ${s.fit === "contain" ? "bg-white" : "bg-[#000000]"}`}>
                  <img
                    src={s.image}
                    alt={s.fit === "contain" ? s.title : ""}
                    loading={idx === 0 ? "eager" : "lazy"}
                    className={
                      s.fit === "contain"
                        ? "absolute inset-0 h-full w-full object-contain p-6 sm:p-8"
                        : "absolute inset-0 h-full w-full object-cover"
                    }
                  />
                </div>
                <div className="flex flex-col justify-center gap-2.5 px-7 py-7 text-white sm:px-9">
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#F2C500]">{s.eyebrow}</p>
                  <h2 className="line-clamp-3 font-display text-[24px] font-bold leading-[1.12] sm:text-[32px]">{s.title}</h2>
                  {s.sub && <p className="line-clamp-3 max-w-md text-[13.5px] leading-relaxed text-white/80">{s.sub}</p>}
                  {s.price && (
                    <p className="flex items-baseline gap-3">
                      <span className="text-[28px] font-bold">{s.price}</span>
                      {s.compare && <span className="text-[15px] text-white/60 line-through">{s.compare}</span>}
                    </p>
                  )}
                  {s.soldByName && (
                    <p className="text-[12px] font-semibold text-white/70">Sold by {s.soldByName}</p>
                  )}
                  <div className="mt-1 flex flex-wrap items-center gap-3">
                    {s.code && <code className="border border-white/35 bg-white/10 px-3 py-2 text-[12px] font-bold tracking-[0.12em]">{s.code}</code>}
                    <Link
                      href={s.cta.href}
                      tabIndex={idx === cur ? 0 : -1}
                      className="inline-flex min-h-11 items-center bg-[#F2C500] px-5 text-[12px] font-bold uppercase tracking-[0.1em] text-[#0A0A0A] transition-colors hover:bg-white"
                    >
                      {s.cta.label}
                    </Link>
                  </div>
                  {s.note && <p className="text-[11px] text-white/55">{s.note}</p>}
                </div>
              </div>
            ))}
          </div>
          {all.length > 1 && (
            <>
              <button onClick={() => go(cur - 1)} aria-label="Previous slide" className="absolute left-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-[#0A0A0A] shadow hover:bg-white">
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button onClick={() => go(cur + 1)} aria-label="Next slide" className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-[#0A0A0A] shadow hover:bg-white">
                <ChevronRight className="h-5 w-5" />
              </button>
              <div className="absolute bottom-3 right-4 flex items-center gap-2 rounded-full bg-white/90 px-2.5 py-1.5">
                <button onClick={() => setPaused((p) => !p)} aria-label={paused ? "Play slides" : "Pause slides"} className="text-[#0A0A0A]">
                  {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                </button>
                {all.map((s, d) => (
                  <button key={s.key} onClick={() => setI(d)} aria-label={`Slide ${d + 1}`} className={`h-2 w-2 rounded-full ${d === cur ? "bg-[#0A0A0A]" : "bg-[#0A0A0A]/25"}`} />
                ))}
              </div>
            </>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 lg:grid-rows-2">
          {tiles.slice(0, 2).map((t) => (
            <Link key={t.key} href={t.href} className="group grid min-h-[150px] grid-cols-[42%_1fr] overflow-hidden rounded-xl bg-[#0A0A0A] text-white">
              <div className="relative">
                <img src={t.image} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]" />
              </div>
              <div className="flex flex-col justify-center gap-1.5 px-5 py-4">
                <h3 className="font-display text-[19px] font-bold leading-tight">{t.title}</h3>
                <p className="text-[12.5px] leading-snug text-white/80">{t.body}</p>
                <span className="mt-1 inline-flex w-fit items-center rounded-full border border-white/70 px-4 py-1.5 text-[12px] font-bold group-hover:bg-white group-hover:text-[#0A0A0A]">{t.cta}</span>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  )
}
