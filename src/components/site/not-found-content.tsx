import Link from "next/link"
import { PageHeader } from "@/components/site/site-chrome"

const ROUTES = [
  { href: "/", label: "HOME", primary: true },
  { href: "/pawzsly-u/memphis", label: "PAWZSLY U" },
  { href: "/shop", label: "SHOP" },
  { href: "/book/appointment", label: "BOOK AN APPOINTMENT" },
]

const DASHBOARDS = [
  { href: "/access-customer", label: "Customer dashboard" },
  { href: "/access-groomer", label: "Groomer dashboard" },
  { href: "/access-seller", label: "Seller dashboard" },
]

export function NotFoundContent() {
  return (
    <>
      <PageHeader n="404" label="PAGE NOT FOUND" />
      <section className="marble bg-cream px-8 py-20 lg:px-12 lg:py-28">
        <div className="mx-auto max-w-2xl">
          <p className="eyebrow">ALL ABOUT PAWZ</p>
          <h1 className="mt-3 font-display text-[46px] leading-[1.08] text-ink lg:text-[60px]">Oops — wrong page.</h1>
          <p className="mt-6 max-w-xl text-[15px] leading-[1.85] text-ink-soft">
            That page has moved or doesn&apos;t exist. Try one of these instead.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            {ROUTES.map((r) => (
              <Link key={r.href} href={r.href} className={r.primary ? "btn-gold" : "btn-ghost"}>{r.label}</Link>
            ))}
          </div>
          <p className="mt-10 text-[11px] font-bold tracking-[0.14em] text-ink">LOOKING FOR YOUR DASHBOARD?</p>
          <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-[14px] text-ink-soft">
            {DASHBOARDS.map((d) => (
              <li key={d.href}><Link href={d.href} className="underline underline-offset-4 hover:text-ink">{d.label}</Link></li>
            ))}
          </ul>
        </div>
      </section>
    </>
  )
}
