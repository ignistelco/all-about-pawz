import { getTaxonomyTree, resolveTaxPath } from "@/lib/shop/taxonomy-db"
import { queryEnterpriseTaxProducts } from "@/lib/enterprise/catalog"

async function main() {
  const tree = await getTaxonomyTree().catch((e) => { console.error("tree err", e.message); return [] })
  console.log("animals:", tree.map((a) => `${a.slug}(${a.productCount})`).join(" "))
  const ids = await resolveTaxPath(["dog"]).catch(() => null)
  console.log("dog nodeIds:", ids?.nodeIds?.length)
  if (ids?.nodeIds?.length) {
    const res = await queryEnterpriseTaxProducts({ nodeIds: ids.nodeIds, sort: "best-selling", perPage: 2 }).catch((e) => { console.error("grid err", e.message); return null })
    console.log("total:", res?.total, "items:", res?.items?.length)
    for (const p of res?.items ?? []) {
      console.log(JSON.stringify({ id: p.id, slug: p.slug, name: p.name, brand: p.brand, price: p.priceCents, img: (p.image || "").slice(0, 60), rating: p.ratingAvg, count: p.ratingCount, sale: p.isOnSale, best: p.isBestseller, stock: p.inStock, desc: (p.shortDescription || "").slice(0, 60) }))
    }
  }
  process.exit(0)
}
main()
