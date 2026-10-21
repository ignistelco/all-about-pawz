// ---------------------------------------------------------------------------
// unified.ts — THE UNIFIED TAXONOMY (owner directive 2026-10-21).
//
// "Pet Education is the center name, then the Blog section. The Blog will
// be organized using the exact same 7 Top-Level Categories as the
// marketplace. Under those 7 Top-Level Categories will be the
// Sub-categories, and under those will be the associated pages/articles.
// The taxonomy is unified. There are no competing names, and no separate
// 'buying guides' silo."
//
// The 7 top-level categories (exact, in order):
//   1. Nutrition & Feeding        → Feeding & Watering, Treats
//   2. Grooming & Hygiene         → Grooming Essentials: Needed for Home Care
//   3. Wellness & Health          → Wellness
//   4. Gear, Apparel & Furniture  → Beds & Furniture, Apparel & Accessories,
//                                   Collars, Harnesses & Leashes
//   5. Travel & Outdoor           → Travel & Outdoor
//   6. Enrichment & Play          → Chew Toys
//   7. Animals                    → Dog, Cat, Fish & Aquatics, Bird,
//                                   Reptile, Small Animal (the live species
//                                   routes — owner: "Create a new category
//                                   called Animals")
//
// STANDALONE / LOCAL (Local Mid-South): not a top-level category (owner:
// national + city pages live outside the 7-category enumeration) — but its
// 6 grooming guides are real library pages, so they nest as a SUB-LEVEL
// under Grooming & Hygiene (2026-10-24 sidebar-completeness directive).
// The tree total returns to 240 = the full catalog.
//
// Every consumer — the Pet Education blog sidebar, the education home, the
// marketplace /shop sidebar and the /shop/<category> hub routes — derives
// from THIS module so the names can never compete.
// ---------------------------------------------------------------------------

import { GUIDES_DIRECTORY, PRODUCT_CATEGORIES } from '@/lib/pawzsly-u/taxonomy-data'
import type { CategoryNode } from '@/lib/seopages/types'

// ------------------------------ types --------------------------------------

export type UnifiedTreeNode = {
  name: string
  /** Real page URL; null = expand-only grouping row (no page of its own). */
  href: string | null
  /** Pages in this subtree (for the row's count chip). */
  count: number
  children?: UnifiedTreeNode[]
}

export type UnifiedCategoryDef = {
  /** Display name, exactly as the owner enumerated it. */
  name: string
  /** Route slug — /shop/<slug> hub + ?category= filter key. */
  slug: string
  /** Marketplace sidebar icon key (SIDEBAR_ICONS map in market-ui). */
  icon: string
}

// ------------------------- the 7 top-level cats ----------------------------

export const UNIFIED_CATEGORIES: UnifiedCategoryDef[] = [
  { name: 'Nutrition & Feeding', slug: 'nutrition-and-feeding', icon: 'food' },
  { name: 'Grooming & Hygiene', slug: 'grooming-and-hygiene', icon: 'grooming' },
  { name: 'Wellness & Health', slug: 'wellness-and-health', icon: 'health' },
  { name: 'Gear, Apparel & Furniture', slug: 'gear-apparel-and-furniture', icon: 'bedding' },
  { name: 'Travel & Outdoor', slug: 'travel-and-outdoor', icon: 'travel' },
  { name: 'Enrichment & Play', slug: 'enrichment-and-play', icon: 'training' },
  { name: 'Animals', slug: 'animals', icon: 'paw' },
]

export function isUnifiedCategorySlug(slug: string): boolean {
  return UNIFIED_CATEGORIES.some((c) => c.slug === slug)
}

// -------------------- blog tree (Pet Education → Blog) ---------------------
//
// Built from the two existing corpora so every article keeps its canonical
// URL (zero redirect surface):
//   • PRODUCT_CATEGORIES  — the product-category article pages
//     (feeds the sub-category rows; each root keeps its own overview page)
//   • GUIDES_DIRECTORY    — the editorial pillars; their subcategories nest
//     under the matching top-level category (owner: "everything else that
//     says grooming goes under it" — the Grooming topic, Grooming at home
//     AND Grooming Essentials all live under the ONE Grooming & Hygiene).
//   • The old "Buying Guides" pillar is NOT a silo: its How-to-Choose
//     articles distribute under their true sub-categories and the starter
//     checklists nest under Gear, Apparel & Furniture.

/** Product-category root by slug (the sub-category rows). */
function categoryRoot(slug: string): CategoryNode | undefined {
  return PRODUCT_CATEGORIES.find((c) => c.slug === slug)
}

/** A product-category root → tree node with its leaf article children
 *  (recursive — Fish & Aquatics nests its single Aquatics child with the
 *  12 leaves under it). */
function categoryNode(slug: string, extraChildren: UnifiedTreeNode[] = []): UnifiedTreeNode | null {
  const root = categoryRoot(slug)
  if (!root) return null
  const buildChild = (leaf: CategoryNode): UnifiedTreeNode => ({
    name: leaf.name,
    href: `/pet-education/${root.slug}/${leaf.slug}`,
    count: 1,
    children: (leaf.children ?? []).length
      ? (leaf.children ?? []).map((grandchild) => ({
          name: grandchild.name,
          href: `/pet-education/${root.slug}/${leaf.slug}/${grandchild.slug}`,
          count: 1,
        }))
      : undefined,
  })
  const children: UnifiedTreeNode[] = (root.children ?? []).map(buildChild)
  children.push(...extraChildren)
  return {
    name: root.name,
    href: `/pet-education/${root.slug}`,
    count: 0, // computed bottom-up below
    children,
  }
}

/** A pillar's subcategory → expand-only grouping row of article links. */
function pillarSubNode(pillar: string, subName: string): UnifiedTreeNode | null {
  const pillar_ = GUIDES_DIRECTORY.find((p) => p.pillar === pillar)
  const sub = pillar_?.subcategories.find((s) => s.name === subName)
  if (!sub) return null
  return {
    name: sub.name.replace(/\s*\(\d+\)\s*$/, ''),
    href: null,
    count: sub.items.length,
    children: sub.items.map((item) => ({
      name: item.name,
      href: `/pet-education/${item.slug}`,
      count: 1,
    })),
  }
}

/** The Local Mid-South guides as a sub-level row (2026-10-24: the 6 local
 *  pages return to navigation under Grooming & Hygiene — their topic — so
 *  the sidebar total matches the 240-entry catalog; still NOT a top-level
 *  category). */
function localMidSouthNode(): UnifiedTreeNode | null {
  const node = pillarSubNode('Local Mid-South', 'Local Cities & Counties (6)')
  if (!node) return null
  return { ...node, name: 'Local Mid-South' }
}

/** A single guide article as a leaf node. */
function guideNode(slug: string): UnifiedTreeNode | null {
  for (const p of GUIDES_DIRECTORY) {
    for (const s of p.subcategories) {
      const item = s.items.find((i) => i.slug === slug)
      if (item) return { name: item.name, href: `/pet-education/${item.slug}`, count: 1 }
    }
  }
  return null
}

function nodes(list: (UnifiedTreeNode | null)[]): UnifiedTreeNode[] {
  return list.filter((n): n is UnifiedTreeNode => n !== null)
}

// ------------------------- count pass -------------------------------
// Every node's count = pages in its subtree (its own page when it has one,
// plus every descendant page). Computed once, bottom-up.

function assignCounts(list: UnifiedTreeNode[]): void {
  for (const n of list) {
    if (n.children?.length) assignCounts(n.children)
    const self = n.href && !n.href.startsWith('/pet-education?category=') ? 1 : 0
    n.count = self + (n.children ?? []).reduce((sum, c) => sum + c.count, 0)
  }
}

/** The full blog tree: the 7 top-level categories → sub-categories →
 *  pages/articles. Every article in the library nests under exactly one
 *  category (Local Mid-South nests as a sub-level under Grooming & Hygiene
 *  so the tree totals the same 240 pages as the catalog). */
export function getUnifiedBlogTree(): UnifiedTreeNode[] {
  const tree: UnifiedTreeNode[] = [
    {
      name: 'Nutrition & Feeding',
      href: '/pet-education?category=nutrition-and-feeding',
      count: 0,
      children: nodes([
        categoryNode('feeding-and-watering', nodes([
          guideNode('slow-feeder-guide'),
          guideNode('water-fountain-guide'),
        ])),
        categoryNode('treats'),
        pillarSubNode('Nutrition', 'Diet Finder by Life Stage (4)'),
        pillarSubNode('Nutrition', 'Diet Finder by Breed Size (4)'),
        pillarSubNode('Nutrition', 'Core Nutrition Comparisons (6)'),
        pillarSubNode('Nutrition', 'Breed-Specific Nutrition (10)'),
        pillarSubNode('Nutrition', 'Treats & Rewards (3)'),
      ]),
    },
    {
      name: 'Grooming & Hygiene',
      href: '/pet-education?category=grooming-and-hygiene',
      count: 0,
      children: nodes([
        categoryNode('grooming-essentials', nodes([
          guideNode('brush-guide-by-coat-type'),
          guideNode('shampoo-guide-by-skin-type'),
          guideNode('clippers-vs-grinder'),
        ])),
        categoryNode('grooming-at-home'),
        pillarSubNode('Grooming', 'First-timer series (5)'),
        pillarSubNode('Grooming', 'Dog Breed Grooming (30)'),
        pillarSubNode('Grooming', 'Cat Breed Grooming (10)'),
        pillarSubNode('Grooming', 'Coat-Type Guides (5)'),
        pillarSubNode('Grooming', 'Deep Grooming Articles (8)'),
        localMidSouthNode(),
      ]),
    },
    {
      name: 'Wellness & Health',
      href: '/pet-education?category=wellness-and-health',
      count: 0,
      children: nodes([
        categoryNode('wellness'),
        pillarSubNode('Health & Wellness', 'Vaccination & Prevention (4)'),
        pillarSubNode('Health & Wellness', 'Mid-South Care Protocols (4)'),
      ]),
    },
    {
      name: 'Gear, Apparel & Furniture',
      href: '/pet-education?category=gear-apparel-and-furniture',
      count: 0,
      children: nodes([
        categoryNode('beds-and-furniture', nodes([
          guideNode('bed-buying-by-sleep-style'),
          guideNode('crate-sizing-guide'),
        ])),
        categoryNode('apparel-and-accessories'),
        categoryNode('collars-harnesses-and-leashes', nodes([
          guideNode('harness-fitting-guide'),
          guideNode('collar-buying-guide'),
        ])),
        pillarSubNode('Buying Guides', 'Starter Checklists (3)'),
      ]),
    },
    {
      name: 'Travel & Outdoor',
      href: '/pet-education?category=travel-and-outdoor',
      count: 0,
      children: nodes([categoryNode('travel-and-outdoor')]),
    },
    {
      name: 'Enrichment & Play',
      href: '/pet-education?category=enrichment-and-play',
      count: 0,
      children: nodes([categoryNode('chew-toys')]),
    },
    {
      name: 'Animals',
      href: '/pet-education?category=animals',
      count: 0,
      children: nodes([
        categoryNode('fish-and-aquatics'),
        categoryNode('bird'),
        categoryNode('reptile'),
        categoryNode('small-animal'),
      ]),
    },
  ]
  assignCounts(tree)
  return tree
}

// ---------------------- marketplace node mapping ----------------------------
//
// The /shop/<category>/<sub> hub routes scope the LIVE catalog by UNIONING
// the mapped live taxonomy nodes (dog/cat are the rich taxonomies; species-
// specific aisles stay under Animals per the owner's enumerated taxonomy).

export type MarketNodeRef = {
  /** Live animal node slug (small-animal, not the route alias small-pet). */
  animal: string
  /** Live group (department) slug under that animal. */
  group: string
  /** Live subcategory slug under that group (monolithic animals). */
  sub?: string
}

export const MARKET_NODE_MAP: Record<string, MarketNodeRef[]> = {
  // 1. Nutrition & Feeding
  'feeding-and-watering': [
    { animal: 'dog', group: 'dog-bowls-feeding' },
    { animal: 'dog', group: 'bowls-feeding' },
    { animal: 'dog', group: 'dog-bowls-and-feeding-supplies' },
    { animal: 'cat', group: 'bowls-feeders' },
    { animal: 'cat', group: 'cat-bowls-and-feeders' },
    { animal: 'cat', group: 'bowls-feeding' },
  ],
  treats: [
    { animal: 'dog', group: 'dog-treats' },
    { animal: 'dog', group: 'dog-treats-and-chews' },
    { animal: 'dog', group: 'treats' },
    { animal: 'cat', group: 'cat-treats' },
  ],
  // 2. Grooming & Hygiene — ONE grooming hierarchy: every dog/cat grooming
  //    node nests under it (owner: "everything else that says grooming goes
  //    under it").
  'grooming-essentials': [
    { animal: 'dog', group: 'grooming' },
    { animal: 'dog', group: 'dog-grooming-supplies' },
    { animal: 'cat', group: 'grooming' },
    { animal: 'cat', group: 'cat-grooming-bathing' },
  ],
  // 3. Wellness & Health
  wellness: [
    { animal: 'dog', group: 'dog-health-wellness' },
    { animal: 'dog', group: 'flea-tick' },
    { animal: 'dog', group: 'flea-tick-solutions-for-dogs' },
    { animal: 'cat', group: 'cat-health-wellness' },
    { animal: 'cat', group: 'flea-tick-solutions-for-cats' },
    { animal: 'cat', group: 'flea-tick' },
  ],
  // 4. Gear, Apparel & Furniture
  'beds-and-furniture': [
    { animal: 'dog', group: 'dog-beds' },
    { animal: 'dog', group: 'beds-bedding' },
    { animal: 'dog', group: 'dog-beds-and-bedding' },
    { animal: 'cat', group: 'cat-beds' },
    { animal: 'cat', group: 'cat-beds-and-bedding' },
    { animal: 'cat', group: 'beds-bedding' },
    { animal: 'cat', group: 'cat-steps-ramps' },
  ],
  'apparel-and-accessories': [
    { animal: 'dog', group: 'dog-clothes-accessories' },
    { animal: 'cat', group: 'cat-clothing-accessories' },
  ],
  'collars-harnesses-and-leashes': [
    { animal: 'dog', group: 'collars-harnesses-leashes' },
    { animal: 'dog', group: 'dog-collars-leashes-and-harnesses' },
    { animal: 'cat', group: 'cat-collars-leashes-harnesses' },
  ],
  // 5. Travel & Outdoor
  'travel-and-outdoor': [
    { animal: 'dog', group: 'dog-outdoor-travel-gear' },
    { animal: 'dog', group: 'travel-crates' },
    { animal: 'cat', group: 'carriers-travel' },
  ],
  // 6. Enrichment & Play
  'chew-toys': [
    { animal: 'dog', group: 'dog-toys' },
    { animal: 'dog', group: 'toys' },
    { animal: 'cat', group: 'cat-toys' },
    { animal: 'cat', group: 'toys' },
  ],
}

/** The unified sub-category slugs per top-level category (route shape:
 *  /shop/<category>/<sub>). Animals has no cross-animal subs — its children
 *  are the live species routes. */
export const UNIFIED_SUB_SLUGS: Record<string, string[]> = {
  'nutrition-and-feeding': ['feeding-and-watering', 'treats'],
  'grooming-and-hygiene': ['grooming-essentials'],
  'wellness-and-health': ['wellness'],
  'gear-apparel-and-furniture': [
    'beds-and-furniture',
    'apparel-and-accessories',
    'collars-harnesses-and-leashes',
  ],
  'travel-and-outdoor': ['travel-and-outdoor'],
  'enrichment-and-play': ['chew-toys'],
  animals: [],
}

/** Display names for the sub rows (owner's exact sub-category names). */
export const UNIFIED_SUB_NAMES: Record<string, string> = {
  'feeding-and-watering': 'Feeding & Watering',
  treats: 'Treats',
  'grooming-essentials': 'Grooming Essentials: Needed for Home Care',
  wellness: 'Wellness',
  'beds-and-furniture': 'Beds & Furniture',
  'apparel-and-accessories': 'Apparel & Accessories',
  'collars-harnesses-and-leashes': 'Collars, Harnesses & Leashes',
  'travel-and-outdoor': 'Travel & Outdoor',
  'chew-toys': 'Chew Toys',
}

/** The live species rows under Animals (route slugs → display). */
export const ANIMALS_CATEGORY_CHILDREN: { label: string; href: string; liveSlug: string }[] = [
  { label: 'Dog', href: '/shop/dog', liveSlug: 'dog' },
  { label: 'Cat', href: '/shop/cat', liveSlug: 'cat' },
  { label: 'Fish & Aquatics', href: '/shop/fish', liveSlug: 'fish' },
  { label: 'Bird', href: '/shop/bird', liveSlug: 'bird' },
  { label: 'Reptile', href: '/shop/reptile', liveSlug: 'reptile' },
  { label: 'Small Animal', href: '/shop/small-pet', liveSlug: 'small-animal' },
]
