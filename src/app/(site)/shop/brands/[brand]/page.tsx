import type { Metadata } from "next"
import { notFound } from "next/navigation";
import Link from "next/link"
import { PageHeader } from "@/components/site/site-chrome"
import { Plp } from "@/components/site/shop/plp"
import { SITE_URL } from "@/lib/site-url"
import { findShopBrand } from "@/lib/shop/brands"
import { getTaxonomyTree } from "@/lib/shop/taxonomy-db"

type PageProps = {
  params: Promise<{ brand: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export async function generateMetadata({ params }: Pick<PageProps, "params">): Promise<Metadata> {
  const { brand: slug } = await params
  const brand = await findShopBrand(slug)
  if (!brand) {
    // Unknown brand: no such page. Owner ruling 2026-10-23 (revokes the 2026-10-22 no-404 doctrine): an address that matches nothing is GONE - a true 404. No search page served in its place, no redirect.
    return {
      title: "Page not found | All About Pawz",
      robots: { index: false, follow: false },
    }
  }
  return {
    title: `${brand.name} | Shop by Brand | All About Pawz`,
    description: `Shop ${brand.name} at All About Pawz — ${brand.count} products for dogs, cats, and more.`,
    alternates: { canonical: `${SITE_URL}/shop/brands/${brand.slug}` },
  }
}

export default async function BrandPage({ params, searchParams }: PageProps) {
  const { brand: slug } = await params
  const [brand, tree, sp] = await Promise.all([findShopBrand(slug), getTaxonomyTree(), searchParams])
  // Unknown brand (or an empty taxonomy): no such page. Owner ruling 2026-10-23 (revokes the 2026-10-22 no-404 doctrine): an address that matches nothing is GONE - a true 404. No search page served in its place, no redirect.
  if (!brand || tree.length === 0) notFound()

  return (
    <>
      <PageHeader n="06" label={`SHOP / BRANDS / ${brand.name.toUpperCase()}`} />
      <section className="bg-white px-8 py-10 lg:px-12">
        <nav className="mx-auto mb-4 flex max-w-7xl flex-wrap items-center gap-2 text-[12px] text-ink-soft" aria-label="Breadcrumb">
          <Link href="/" className="hover:text-black">Home</Link>
          <span className="text-black/40" aria-hidden="true">›</span>
          <Link href="/shop" className="hover:text-black">Shop</Link>
          <span className="text-black/40" aria-hidden="true">›</span>
          <Link href="/shop/brands" className="hover:text-black">Brands</Link>
          <span className="text-black/40" aria-hidden="true">›</span>
          <span className="text-ink">{brand.name}</span>
        </nav>
        <p className="eyebrow">BRAND</p>
        <h1 className="mt-2 font-display text-[34px] leading-[1.1] text-ink lg:text-[44px]">{brand.name}</h1>
      </section>
      <section className="border-t border-neutral-200 bg-white px-8 pb-14 pt-8 lg:px-12">
        <Plp
          scope={{
            kind: "taxonomy",
            title: brand.name,
            path: `/shop/brands/${brand.slug}`,
            nodeIds: tree.map((a) => a.id),
            rootId: tree[0].id,
          }}
          searchParams={{ ...sp, brand: brand.name }}
          path={`/shop/brands/${brand.slug}`}
        />
      </section>
    </>
  )
}
