import type { Metadata } from "next"
import { notFound } from "next/navigation"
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
  if (!brand) return { title: "Brand | All About Pawz" }
  return {
    title: `${brand.name} | Shop by Brand | All About Pawz`,
    description: `Shop ${brand.name} at All About Pawz — ${brand.count} products for dogs, cats, and more.`,
    alternates: { canonical: `${SITE_URL}/shop/brands/${brand.slug}` },
  }
}

export default async function BrandPage({ params, searchParams }: PageProps) {
  const { brand: slug } = await params
  const [brand, tree, sp] = await Promise.all([findShopBrand(slug), getTaxonomyTree(), searchParams])
  if (!brand || tree.length === 0) notFound()

  return (
    <>
      <PageHeader n="06" label={`SHOP / BRANDS / ${brand.name.toUpperCase()}`} />
      <section className="bg-white px-8 py-10 lg:px-12">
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
