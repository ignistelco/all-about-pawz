import type { Metadata } from "next"
import Link from "next/link"
import { PageHeader } from "@/components/site/site-chrome"
import { SITE_URL } from "@/lib/site-url"
import { listShopBrands } from "@/lib/shop/brands"

// BUILD-ZERO (owner doctrine, 2026-10-23): listShopBrands() reads the
// live catalog's brands from the database — a page whose render path
// reads the DB must not sit in the build's static-generation set.
// Renders on demand; the brand list itself stays behind its shared
// unstable_cache (300s), so a request does not re-scan the catalog.
export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Shop by Brand | All About Pawz",
  description: "Browse every brand we carry at All About Pawz — food, treats, toys, grooming, and more.",
  alternates: { canonical: `${SITE_URL}/shop/brands` },
}

export default async function BrandsPage() {
  const brands = await listShopBrands()
  const groups = new Map<string, typeof brands>()
  for (const b of brands) {
    const letter = /^[a-z]/i.test(b.name) ? b.name[0].toUpperCase() : "#"
    groups.set(letter, [...(groups.get(letter) ?? []), b])
  }
  const letters = [...groups.keys()].sort()

  return (
    <>
      <PageHeader n="06" label="SHOP / BRANDS" />
      <section className="bg-white px-8 py-12 lg:px-12">
        <div className="mx-auto max-w-7xl">
          <nav className="mb-4 flex flex-wrap items-center gap-2 text-[12px] text-ink-soft" aria-label="Breadcrumb">
            <Link href="/" className="hover:text-black">Home</Link>
            <span className="text-black/40" aria-hidden="true">›</span>
            <Link href="/shop" className="hover:text-black">Shop</Link>
            <span className="text-black/40" aria-hidden="true">›</span>
            <span className="text-ink">Brands</span>
          </nav>
          <p className="eyebrow">SHOP</p>
          <h1 className="mt-2 font-display text-[40px] leading-[1.1] text-ink lg:text-[52px]">Shop by brand</h1>
          <p className="mt-4 max-w-xl text-[14px] leading-[1.8] text-ink-soft">{brands.length} brands, A to Z.</p>
          <nav className="mt-6 flex flex-wrap gap-2" aria-label="Jump to letter">
            {letters.map((l) => (
              <a key={l} href={`#brand-${l}`} className="border border-gold/30 px-3 py-1 text-[12px] font-semibold text-ink hover:bg-cream">{l}</a>
            ))}
          </nav>
          <div className="mt-10 space-y-10">
            {letters.map((l) => (
              <section key={l} id={`brand-${l}`} className="scroll-mt-8">
                <h2 className="border-b border-gold/25 pb-2 font-display text-[26px] text-ink">{l}</h2>
                <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3 lg:grid-cols-4">
                  {groups.get(l)!.map((b) => (
                    <li key={b.slug}>
                      <Link href={`/shop/brands/${b.slug}`} className="text-[14px] text-ink-soft hover:text-gold-deep hover:underline">
                        {b.name} <span className="text-[11px] text-ink-soft/60">({b.count})</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      </section>
    </>
  )
}
