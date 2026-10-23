import { NextResponse } from "next/server"
import { getTaxonomyTree } from "@/lib/shop/taxonomy-db"

// GET /api/shop/categories
// Public read-only category tree + the canonical customer-facing route
// for every node, served from taxonomy_nodes — the ONE category system.
// The tree is the same published taxonomy the /shop category pages
// resolve (getTaxonomyTree: subtree product counts roll up from
// commerce_catalog_item_taxonomy), so a department shown here is a
// department whose page renders those products. Used by the storefront
// mega menu (loadShopDepartments). No secrets — only category names,
// slugs, paths, and counts.
//
// History: this route used to assemble pet_product_categories (the
// legacy numeric tree) with nav paths joined from the static
// presentation tree. That store is retired from the read path — the
// tables remain in the database, nothing reads them for the shop.

export type ShopCategoryOut = {
  /** taxonomy_nodes.id (uuid). */
  id: string
  name: string
  slug: string
  productCount: number
  children: ShopCategoryOut[]
  /** Canonical route (/shop/dog/grooming/...) — the node's own path. */
  navPath: string
  featuredInMegaMenu: boolean | null
  promoBlurb: string | null
  heroImage: string | null
  sortOrder: number | null
}

export async function GET() {
  const tree = await getTaxonomyTree()

  const flat: ShopCategoryOut[] = []
  const leaf = (
    id: string,
    name: string,
    slug: string,
    productCount: number,
    navPath: string,
    heroImage: string | null,
    children: ShopCategoryOut[],
  ): ShopCategoryOut => {
    const out: ShopCategoryOut = {
      id,
      name,
      slug,
      productCount,
      children,
      navPath,
      featuredInMegaMenu: null,
      promoBlurb: null,
      heroImage,
      sortOrder: null,
    }
    flat.push(out)
    return out
  }

  const categories: ShopCategoryOut[] = tree.map((a) => {
    const animalPath = `/shop/${a.slug}`
    const groups: ShopCategoryOut[] = a.groups.map((g) => {
      const groupPath = `${animalPath}/${g.slug}`
      const subs: ShopCategoryOut[] = g.subcategories.map((s) => {
        const subPath = `${groupPath}/${s.slug}`
        const leaves: ShopCategoryOut[] = (s.children || []).map((l) =>
          leaf(l.id, l.name, l.slug, l.productCount, `${subPath}/${l.slug}`, l.heroImageUrl, []),
        )
        return leaf(s.id, s.name, s.slug, s.productCount, subPath, s.heroImageUrl, leaves)
      })
      return leaf(g.id, g.name, g.slug, g.productCount, groupPath, g.heroImageUrl, subs)
    })
    return leaf(a.id, a.name, a.slug, a.productCount, animalPath, null, groups)
  })

  return NextResponse.json({
    ready: categories.length > 0,
    categories,
    flat,
  })
}
