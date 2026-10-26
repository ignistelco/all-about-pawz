import Image from "next/image"
import Link from "next/link"
import { ArrowUpRight, Check, type LucideIcon } from "lucide-react"
import "../../app/(education)/seopages.css"

export type PartnerLandingProps = {
  hero: {
    title: string
    cta: { label: string; href: string }
    note: string
    image: string
    imageAlt: string
    card: { title: string; rows: { label: string; value: string }[] }
  }
  band: string
  start: {
    badge: string
    title: string
    body: string
    link: { label: string; href: string }
    cards: { icon: LucideIcon; title: string; points: string[] }[]
  }
  why: {
    title: string
    items: { icon: LucideIcon; title: string; body: string }[]
    learn: { label: string; href: string }
    asides: { kicker: string; quote: string; linkLabel: string; href: string }[]
  }
  final: { title: string; body: string; cta: { label: string; href: string }; image: string; imageAlt: string }
  footnote: string
}

const CTA =
  "inline-flex min-h-11 items-center justify-center rounded-full border border-border bg-white text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 px-7 text-sm font-bold transition-colors"

export function PartnerLanding({ hero, band, start, why, final, footnote }: PartnerLandingProps) {
  return (
    <div className="seo-pages min-h-screen bg-white text-stone-900">
      <main>
        <section className="mx-auto grid w-full max-w-[1100px] items-center gap-8 px-5 py-10 md:grid-cols-2 md:py-14">
          <div>
            <h1 className="text-4xl font-black leading-[1.05] text-stone-950 sm:text-5xl lg:text-6xl">{hero.title}</h1>
            <Link href={hero.cta.href} className={`${CTA} mt-7`}>{hero.cta.label}</Link>
            <p className="mt-3 text-xs text-stone-600">{hero.note}</p>
          </div>
          <div className="relative aspect-[4/3.2] overflow-hidden rounded-2xl bg-stone-200">
            <Image src={hero.image} alt={hero.imageAlt} fill priority sizes="(max-width: 768px) 100vw, 550px" className="object-cover" />
            <div className="absolute bottom-4 right-4 w-56 rounded-lg bg-white p-3 shadow-xl">
              <p className="text-[11px] font-semibold text-stone-500">{hero.card.title}</p>
              <dl className="mt-1.5 space-y-1">
                {hero.card.rows.map((r) => (
                  <div key={r.label} className="flex items-center justify-between text-xs">
                    <dt className="text-stone-600">{r.label}</dt>
                    <dd className="font-bold text-stone-950">{r.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>

        <div className="bg-[#f4f2ea] px-5 py-4 text-center text-sm text-stone-800">{band}</div>

        <section className="mx-auto w-full max-w-[1100px] px-5 py-12">
          <span className="inline-block rounded bg-green-700 px-2 py-0.5 text-[10px] font-bold uppercase text-white">{start.badge}</span>
          <h2 className="mt-2 text-3xl font-black text-stone-950 sm:text-4xl">{start.title}</h2>
          <p className="mt-2 text-sm text-stone-700">{start.body}</p>
          <Link href={start.link.href} className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-stone-900 underline">
            {start.link.label} <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {start.cards.map((c) => (
              <article key={c.title} className="rounded-lg border border-stone-200 p-5">
                <c.icon className="h-6 w-6 text-stone-800" aria-hidden="true" />
                <h3 className="mt-3 text-base font-extrabold text-stone-950">{c.title}</h3>
                <ul className="mt-3 space-y-2">
                  {c.points.map((p) => (
                    <li key={p} className="flex gap-2 text-sm leading-snug text-stone-700">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-green-700" aria-hidden="true" />
                      {p}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>

        <section className="mx-auto w-full max-w-[1100px] px-5 pb-12">
          <div className="grid overflow-hidden rounded-xl border border-stone-200 shadow-sm md:grid-cols-[1.5fr_1fr]">
            <div className="p-7 sm:p-9">
              <h2 className="text-3xl font-black leading-tight text-stone-950">{why.title}</h2>
              <ul className="mt-6 space-y-6">
                {why.items.map((i) => (
                  <li key={i.title} className="flex gap-4">
                    <i.icon className="mt-1 h-6 w-6 shrink-0 text-stone-800" aria-hidden="true" />
                    <div>
                      <h3 className="text-sm font-extrabold text-stone-950">{i.title}</h3>
                      <p className="mt-1 text-sm leading-relaxed text-stone-700">{i.body}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <Link href={why.learn.href} className="mt-7 inline-flex min-h-10 items-center rounded-full border border-stone-900 px-5 text-sm font-bold text-stone-950 hover:bg-stone-100">{why.learn.label}</Link>
            </div>
            <div className="space-y-3 bg-stone-100 p-4">
              {why.asides.map((a) => (
                <figure key={a.kicker} className="rounded-md bg-[#f4f2ea] p-5">
                  <p className="text-xs font-bold uppercase tracking-widest text-stone-500">{a.kicker}</p>
                  <blockquote className="mt-3 text-sm leading-relaxed text-stone-800">{a.quote}</blockquote>
                  <Link href={a.href} className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-stone-900 underline">
                    {a.linkLabel} <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  </Link>
                </figure>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto w-full max-w-[1100px] px-5 pb-12">
          <div className="grid overflow-hidden rounded-xl bg-[#f4f2ea] md:grid-cols-2">
            <div className="flex flex-col items-start justify-center p-8 sm:p-10">
              <h2 className="text-3xl font-black leading-tight text-stone-950 sm:text-4xl">{final.title}</h2>
              <p className="mt-3 text-sm leading-relaxed text-stone-700">{final.body}</p>
              <Link href={final.cta.href} className={`${CTA} mt-6`}>{final.cta.label}</Link>
            </div>
            <div className="relative min-h-60">
              <Image src={final.image} alt={final.imageAlt} fill sizes="(max-width: 768px) 100vw, 550px" className="object-cover" />
            </div>
          </div>
          <p className="mt-8 text-[11px] text-stone-500">{footnote}</p>
        </section>
      </main>
    </div>
  )
}
