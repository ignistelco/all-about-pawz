import { unstable_cache } from "next/cache"
import SitemapExplorer, {
  type SitemapCard,
  type SitemapTreeNode,
} from "@/components/site/sitemap-explorer"
import { SHOP_NAV_TAXONOMY, departmentPath, subcategoryPath } from "@/lib/shop-nav"
import { buildSitemapSections } from "@/lib/shop/sitemap-source"
import { SITE_URL } from "@/lib/site-url"

// The sections rebuild is a full-catalog database pass; uncached it ran on
// every request and the page timed out (>90 s, census §F1). The sitemap's
// contents change at catalog speed, not request speed — cache the build
// for an hour and serve requests from the cache.
const getSitemapSections = unstable_cache(buildSitemapSections, ["sitemap-sections"], {
  revalidate: 3600,
})

export const metadata = {
  title: "Sitemap | All About Pawz",
  description: "Every page of All About Pawz — the full shop catalog, grooming services, booking, locations, guides, learning academy, collections, partners, and policies.",
  robots: { index: false, follow: true },
  alternates: { canonical: `${SITE_URL}/sitemap` },
}

// Built on request, not at `next build`: buildSitemapSections() hits the
// database (same data as /sitemap.xml), which must not block static generation.
export const dynamic = "force-dynamic"

type Entry = { label: string; path: string; pageType: string }

const leaf = (label: string, path: string): SitemapTreeNode => ({
  id: `l:${path}`,
  label,
  href: path || "/",
})

const tree = (
  id: string,
  label: string,
  children: SitemapTreeNode[],
  opts?: { href?: string; note?: string },
): SitemapTreeNode => ({ id: `t:${id}`, label, children, href: opts?.href, note: opts?.note })

const titleize = (seg: string) =>
  seg
    .split("-")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ")

/** Group flat entries into a path-segment hierarchy (guides, policies):
 *  /pet-education/<category>/<section>/<article> becomes nested trees
 *  whose nodes link to their own hub page when that page exists. */
function hierarchy(entries: Entry[], base: string): SitemapTreeNode[] {
  type Bucket = { label: string; href?: string; kids: Map<string, Bucket>; order: string[] }
  const root = new Map<string, Bucket>()
  const rootOrder: string[] = []
  const ensure = (map: Map<string, Bucket>, order: string[], key: string, label: string) => {
    let b = map.get(key)
    if (!b) {
      b = { label, kids: new Map(), order: [] }
      map.set(key, b)
      order.push(key)
    }
    return b
  }
  for (const e of entries) {
    if (!e.path.startsWith(base + "/")) continue
    const segs = e.path.slice(base.length + 1).split("/").filter(Boolean)
    if (segs.length === 0) continue
    let map = root
    let order = rootOrder
    let bucket: Bucket | null = null
    for (let i = 0; i < segs.length; i++) {
      const isLast = i === segs.length - 1
      bucket = ensure(map, order, segs[i], isLast ? e.label : titleize(segs[i]))
      if (isLast) bucket.href = e.path
      map = bucket.kids
      order = bucket.order
    }
  }
  const toNodes = (map: Map<string, Bucket>, order: string[], prefix: string): SitemapTreeNode[] =>
    order.map((key) => {
      const b = map.get(key)!
      const kids = toNodes(b.kids, b.order, `${prefix}/${key}`)
      if (kids.length === 0) return leaf(b.label, b.href ?? `${base}${prefix}/${key}`)
      return tree(`${base}${prefix}/${key}`, b.label, kids, { href: b.href })
    })
  return toNodes(root, rootOrder, "")
}

function countNodes(nodes: SitemapTreeNode[]): number {
  let c = 0
  for (const n of nodes) {
    if (n.href) c += 1
    if (n.children) c += countNodes(n.children)
  }
  return c
}

export default async function SitemapPage() {
  const sections = await getSitemapSections()
  const byPath = new Map<string, Entry>()
  for (const list of [sections.salon, sections.booking, sections.boutique, sections.serving, sections.policies, sections.guides, sections.learn, sections.seller]) {
    for (const e of list) if (!byPath.has(e.path)) byPath.set(e.path, e)
  }
  const entry = (path: string, fallbackLabel: string): SitemapTreeNode =>
    leaf(byPath.get(path)?.label ?? fallbackLabel, path)

  // ── Shop: four levels by PATH — top line, sub line, child line ──────
  // Every shop page nests under its own first path segment (owner rule
  // 2026-10-23: a card's expansion holds that card's pages directly
  // under it — Cat Supplies under Cat, Bird under Bird; nothing floats
  // flat in the card). Nav taxonomy and the catalog taxonomy use
  // different slugs for the same animal (small-pet vs small-animal),
  // so first segments are canonicalized before bucketing; every leaf
  // keeps its own real path. Nav entries are laid in first so their
  // clean labels and ordering lead each bucket.
  const navLabel = new Map<string, string>()
  const navEntries: Entry[] = []
  for (const animal of SHOP_NAV_TAXONOMY) {
    const aPath = `/shop/${animal.slug}`
    navLabel.set(aPath, animal.name.replace(/ Supplies$/, ""))
    navEntries.push({ label: animal.name, path: aPath, pageType: "animal" })
    for (const dept of animal.departments ?? []) {
      const dPath = departmentPath(animal.slug, dept.slug)
      navLabel.set(dPath, dept.name)
      navEntries.push({ label: dept.name, path: dPath, pageType: "department" })
      for (const sub of dept.subcategories ?? []) {
        const sPath = subcategoryPath(animal.slug, dept.slug, sub.slug)
        navLabel.set(sPath, sub.name)
        navEntries.push({ label: sub.name, path: sPath, pageType: "subcategory" })
      }
    }
  }
  const ANIMAL_ALIAS: Record<string, string> = { "small-animal": "small-pet" }
  const canonSeg = (seg: string) => ANIMAL_ALIAS[seg.replace(/-supplies$/, "")] ?? seg.replace(/-supplies$/, "")
  const cleanLabel = (label: string) => {
    const i = label.indexOf(" — ")
    return i > 0 ? label.slice(i + 3) : label
  }
  type SBucket = { key: string; label: string; href?: string; kids: Map<string, SBucket>; order: string[] }
  const sEnsure = (map: Map<string, SBucket>, order: string[], key: string, label: string) => {
    let b = map.get(key)
    if (!b) {
      b = { key, label, kids: new Map(), order: [] }
      map.set(key, b)
      order.push(key)
    }
    return b
  }
  const shopRoot = new Map<string, SBucket>()
  const shopRootOrder: string[] = []
  const seenShopPaths = new Set<string>()
  const layShopEntry = (e: Entry) => {
    if (!e.path.startsWith("/shop/") || seenShopPaths.has(e.path)) return
    const segs = e.path.slice("/shop/".length).split("/").filter(Boolean)
    if (segs.length === 0) return
    seenShopPaths.add(e.path)
    let map = shopRoot
    let order = shopRootOrder
    let bucket: SBucket | null = null
    for (let i = 0; i < segs.length; i++) {
      const isLast = i === segs.length - 1
      const rawKey = i === 0 ? canonSeg(segs[0]) : segs[i]
      const pathHere = "/shop/" + segs.slice(0, i + 1).join("/")
      const label = isLast
        ? (navLabel.get(e.path) ?? (i === 0 ? e.label.replace(/ Supplies$/, "") : cleanLabel(e.label)))
        : (navLabel.get(pathHere) ?? titleize(segs[i]))
      bucket = sEnsure(map, order, rawKey, label)
      if (isLast) bucket.href = e.path
      map = bucket.kids
      order = bucket.order
    }
  }
  for (const e of navEntries) layShopEntry(e)
  for (const e of sections.boutique) {
    if (e.pageType === "brand" || e.pageType === "collection") continue
    layShopEntry(e)
  }
  const sToNodes = (map: Map<string, SBucket>, order: string[], depth: number): SitemapTreeNode[] =>
    order.map((key) => {
      const b = map.get(key)!
      const kids = sToNodes(b.kids, b.order, depth + 1)
      if (kids.length === 0) return leaf(b.label, b.href ?? `/shop/${key}`)
      return tree(`shop:${b.key}:${depth}`, b.label, kids, {
        href: b.href,
        note: depth === 0 ? `Explore ${b.label.toLowerCase()} departments` : `Category · ${kids.length} subcategories`,
      })
    })
  const shopNodes: SitemapTreeNode[] = [leaf("Shop all products", "/shop"), ...sToNodes(shopRoot, shopRootOrder, 0)]
  const brandEntries = sections.boutique.filter((e) => e.pageType === "brand")
  if (brandEntries.length > 0) {
    shopNodes.push(
      tree("brands", "Brands", brandEntries.map((e) => leaf(e.label, e.path)), {
        href: "/shop/brands",
        note: `${brandEntries.length} brands`,
      }),
    )
  }
  const collectionEntries = sections.boutique.filter((e) => e.pageType === "collection")
  if (collectionEntries.length > 0) {
    shopNodes.push(
      tree("collections", "Collections — Special Occasions", collectionEntries.map((e) => leaf(e.label, e.path)), {
        note: `${collectionEntries.length} collections`,
      }),
    )
  }
  shopNodes.push(entry("/gift-cards", "Gift cards"))

  // ── Book care: booking pages + services + locations ────────────────────
  const careNodes: SitemapTreeNode[] = []
  for (const e of sections.booking) careNodes.push(leaf(e.label, e.path))
  careNodes.push(entry("/services", "Grooming services"), entry("/pricing", "Pricing"))
  // City pages belong to the MARKETPLACE, not to a single tenant
  // (owner ruling 2026-10-23) — they list here as marketplace pages.
  // They are not a locations list: locations follow tenants (one
  // today), and nothing here presents a city page as a location.
  if (sections.serving.length > 0) {
    careNodes.push(
      tree("city-pages", "City pages", sections.serving.map((e) => leaf(e.label, e.path)), {
        note: `${sections.serving.length} marketplace city pages`,
      }),
    )
  }
  careNodes.push(entry("/partners", "Find a partner"))

  // ── Learn: Pawzsly U guides (same four-level wiring) + Academy ───────
  const learnNodes: SitemapTreeNode[] = []
  learnNodes.push(entry("/pet-education", "Pet education — Pawzsly U"))
  learnNodes.push(...hierarchy(sections.guides, "/pet-education"))
  const courseEntries = sections.learn.filter((e) => e.pageType === "course")
  const learnHubs = sections.learn.filter((e) => e.pageType !== "course")
  for (const e of learnHubs) learnNodes.push(leaf(e.label, e.path))
  if (courseEntries.length > 0) {
    learnNodes.push(
      tree("courses", "Courses", courseEntries.map((e) => leaf(e.label, e.path)), {
        href: "/learn/courses",
        note: `${courseEntries.length} courses`,
      }),
    )
  }
  learnNodes.push(entry("/partner-u", "Partner University"))

  // ── Partners (new card): expand by audience ────────────────────────────
  const partnerNodes: SitemapTreeNode[] = [
    entry("/partners", "Partner hub"),
    tree("audience-sellers", "Sellers", [
      entry("/become-a-seller", "Become a seller"),
      entry("/seller", "Seller program"),
      entry("/partners/directory", "Partner directory"),
    ], { note: "Sell on the marketplace" }),
    tree("audience-vets", "Veterinarians", [
      entry("/become-a-veterinary-partner", "Become a veterinary partner"),
      entry("/veterinary-partners", "Veterinary partners"),
      entry("/book/vet", "Book a vet visit"),
    ], { note: "Clinics & telemedicine" }),
    tree("audience-groomers", "Groomers", [
      entry("/become-a-grooming-partner", "Become a grooming partner"),
      entry("/services", "Grooming services"),
      entry("/book/appointment", "Book a grooming appointment"),
    ], { note: "Salons & mobile groomers" }),
    tree("audience-pharmacy", "Pharmacy", [
      entry("/become-a-pharmacy-partner", "Become a pharmacy partner"),
      entry("/partners", "Partner hub"),
      entry("/partners/directory", "Partner directory"),
    ], { note: "Pet pharmacy partners" }),
    entry("/advertise", "Advertise with us"),
    entry("/developers", "Developer platform"),
  ]

  // ── Support ─────────────────────────────────────────────────────────────
  const supportNodes: SitemapTreeNode[] = [
    entry("/help", "Find help"),
    entry("/docs", "Help center"),
    entry("/open-a-ticket", "Open a ticket"),
    entry("/start-a-return", "Start a return"),
    entry("/leave-feedback", "Leave feedback"),
    entry("/faq", "FAQ"),
  ]

  // ── Legal & policies: section trees → documents ────────────────────────
  const legalNodes: SitemapTreeNode[] = [entry("/legal", "Legal center")]
  legalNodes.push(...hierarchy(sections.policies, "/docs/legal"))

  // ── About ──────────────────────────────────────────────────────────────
  const aboutNodes: SitemapTreeNode[] = [
    entry("/about", "About us"),
    entry("/process", "Our process"),
    entry("/legal", "Legal center"),
  ]

  const cards: SitemapCard[] = [
    {
      key: "start",
      icon: "⌂",
      title: "Start here",
      meta: `The essentials · 3 links`,
      keywords: "start here home main sitemap essentials",
      nodes: [leaf("Home", "/"), leaf("XML sitemap", "/sitemap.xml"), leaf("Sitemap — this page", "/sitemap")],
    },
    {
      key: "shop",
      icon: "✳",
      title: "Shop",
      meta: `Products & animals · ${countNodes(shopNodes)} pages`,
      keywords: "shop shopping products animals dog cat bird reptile small animal fish aquatics gift cards marketplace brands collections",
      nodes: shopNodes,
    },
    {
      key: "care",
      icon: "♡",
      title: "Book care",
      meta: `Services & appointments · ${countNodes(careNodes)} links`,
      keywords: "care grooming appointment pricing services veterinary vet consultation locations book",
      nodes: careNodes,
    },
    {
      key: "learn",
      icon: "✦",
      title: "Learn",
      meta: `Guides & education · ${countNodes(learnNodes)} pages`,
      keywords: "learn education academy courses pet education pawzsly u guides articles partner university",
      nodes: learnNodes,
    },
    {
      key: "partners",
      icon: "↗",
      title: "Partners",
      meta: `Grow with Pawz · by audience`,
      keywords: "partners seller sellers veterinary vets groomers pharmacy advertise developers business marketplace",
      nodes: partnerNodes,
    },
    {
      key: "support",
      icon: "☏",
      title: "Support",
      meta: `Help when you need it · ${supportNodes.length} links`,
      keywords: "support help ticket return feedback how-to faq contact",
      nodes: supportNodes,
    },
    {
      key: "legal",
      icon: "§",
      title: "Legal & policies",
      meta: `One place for the rules · ${countNodes(legalNodes)} documents`,
      keywords: "legal terms policies privacy accessibility sustainability sellers",
      nodes: legalNodes,
    },
    {
      key: "about",
      icon: "◎",
      title: "About Pawz",
      meta: `Our story · ${aboutNodes.length} links`,
      keywords: "about corporate story process company",
      nodes: aboutNodes,
    },
  ]

  return <SitemapExplorer cards={cards} />
}
