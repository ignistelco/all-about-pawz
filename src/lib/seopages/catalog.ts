import {
  GUIDES_DIRECTORY,
  PRODUCT_CATEGORIES,
  getProductCategoryPaths,
} from '@/lib/pawzsly-u/taxonomy-data';
import { WRITTEN_GUIDE_SLUGS } from './written-guide-slugs';
import { ARTICLE_BODIES, articleHeroImage } from './article-bodies';
import speciesCategoryImages from '@/lib/shop/category-images.json';
import type { CategoryNode } from './types';

// ---------------------------------------------------------------------------
// Pawzsly U unified catalog — the single library model for /pawzsly-u.
//
// Every article in the library resolves from the taxonomy data layer:
//   - 111 editorial guides in GUIDES_DIRECTORY (5 topic pillars), and
//   - 129 product-category pages in the PRODUCT_CATEGORIES tree.
// 240 articles total. Canonical article URLs live under /pawzsly-u
// (guides at /pawzsly-u/<slug>, category pages at /pawzsly-u/<tree path>).
//
// Education Center IA (owner ruling 2026-10-19): the sidebar groups are
// Enroll in Pawzsly U / Pet Education Center / Pet-Care Blog. The display
// topic "Wellness" relabels the Health & Wellness pillar, and "Buying
// Guides" merges the editorial pillar WITH the supplies/product-category
// pages ("supplies are renamed buying guides"). The raw pillar names in
// taxonomy-data.ts are untouched — the mapping lives here only.
// ---------------------------------------------------------------------------

export const PAWZSLY_U_ROOT = '/pet-education';

export interface CatalogEntry {
  title: string;
  href: string;
  /** Sidebar topic: a guide pillar display name, or "Buying Guides" for category pages. */
  group: string;
  kind: 'Guide' | 'Supplies';
  /**
   * True when the topic carries a full written article body (SHOP_SEO_COPY
   * guide entries) that the article page renders as its content, as opposed
   * to resolver-generated copy. Always false for Supplies entries.
   */
  hasWrittenBody: boolean;
  /** Supporting thumbnail (static local art) — the blog card renders it above
   *  the label/title. Article bodies use their hero image; category pages use
   *  the shop category/department imagery. Never remote. */
  image: string;
}

export interface CatalogTopic {
  name: string;
  count: number;
}

export interface CatalogCategory {
  name: string;
  slug: string;
  /** Article href for the category overview page. */
  href: string;
  /** Number of pages in this category subtree (including the overview). */
  count: number;
}

function countSubtree(node: CategoryNode): number {
  return 1 + (node.children ?? []).reduce((sum, child) => sum + countSubtree(child), 0);
}

function categoryNameByPath(): Map<string, { name: string; rootName: string }> {
  const map = new Map<string, { name: string; rootName: string }>();
  const walk = (node: CategoryNode, parentPath: string, rootName: string) => {
    const path = `${parentPath}/${node.slug}`;
    map.set(path, { name: node.name, rootName });
    node.children?.forEach((child) => walk(child, path, rootName));
  };
  PRODUCT_CATEGORIES.forEach((cat) => walk(cat, '', cat.name));
  return map;
}

/** Display-topic mapping: the Education Center sidebar's topic names. */
const TOPIC_DISPLAY: Record<string, string> = {
  'Health & Wellness': 'Wellness',
};

// ---------------------------------------------------------------------------
// Card thumbnails — static local art only (owner directive 2026-10-24: the
// blog cards get supporting photos; the design stays text-first/minimal, the
// image is a small thumbnail). Sources:
//   • ARTICLE_BODIES hero images (the article's own artwork)
//   • /Shop/categories — the species family imagery (incl. per-leaf photos,
//     resolved through the shop category-images map by category NAME)
//   • /Shop/departments + /Shop/heroes — the dog/cat department & breed art
//   • /images — the topical editorial photography
// ---------------------------------------------------------------------------

const FALLBACK_IMAGE = '/images/golden_portrait.jpg';

/** Root category → representative static image. */
const ROOT_IMAGE: Record<string, string> = {
  'feeding-and-watering': '/Shop/departments/dog-bowls-feeding.jpeg',
  'grooming-essentials': '/Shop/departments/dog-grooming-bathing.jpeg',
  'grooming-at-home': '/images/grooming_woman_pet.jpg',
  'beds-and-furniture': '/Shop/departments/dog-beds-bedding.jpeg',
  treats: '/Shop/departments/dog-treats-chews.jpeg',
  'apparel-and-accessories': '/Shop/departments/dog-apparel-accessories.jpeg',
  'chew-toys': '/Shop/departments/dog-toys.jpeg',
  'collars-harnesses-and-leashes': '/Shop/departments/dog-collars-harnesses-leashes.jpeg',
  'travel-and-outdoor': '/Shop/departments/dog-outdoor-travel-gear.jpeg',
  wellness: '/Shop/departments/dog-health-wellness.jpeg',
  'fish-and-aquatics': '/Shop/categories/fish.jpg',
  bird: '/Shop/categories/bird.jpg',
  reptile: '/Shop/categories/reptile.jpg',
  'small-animal': '/Shop/categories/small-animal.jpg',
};

/** Blog species roots → the LIVE taxonomy path the shop imagery is keyed by
 *  (category-images.json, written by scripts/import-shop-images.mjs). */
const SPECIES_LIVE_ROOT: Record<string, string> = {
  'fish-and-aquatics': 'fish/aquatics',
  bird: 'bird/bird',
  reptile: 'reptile/reptile',
  'small-animal': 'small-animal/small-animal',
};

const SPECIES_IMAGES = speciesCategoryImages as Record<string, string>;

/** Category NAME → the live leaf slug the per-leaf photos are named by
 *  ("Filters & Pumps" → "filters-pumps": &, "and" and punctuation drop). */
function nameSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/\band\b/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Category-page thumbnail: per-leaf species photo when the shop imagery has
 *  one, else the species/department root image, else the calm golden. */
function categoryImageFor(path: string, name: string): string {
  const root = path.replace(/^\//, '').split('/')[0];
  const liveRoot = SPECIES_LIVE_ROOT[root];
  if (liveRoot) {
    const leaf = SPECIES_IMAGES[`${liveRoot}/${nameSlug(name)}`];
    return leaf ?? ROOT_IMAGE[root] ?? FALLBACK_IMAGE;
  }
  return ROOT_IMAGE[root] ?? FALLBACK_IMAGE;
}

/** Guide-page thumbnail: the article's own hero when it has a body, else a
 *  topical image for its pillar (breed portraits where the shop has them). */
const BREED_HERO: Record<string, string> = {
  'golden-retriever-grooming': '/images/golden_portrait.jpg',
  'labrador-retriever-grooming': '/images/golden_portrait.jpg',
  'poodle-grooming': '/Shop/heroes/poodle.jpeg',
  'siberian-husky-grooming': '/Shop/heroes/husky.jpeg',
  'german-shepherd-grooming': '/Shop/heroes/german-shepherd.jpeg',
  'beagle-grooming': '/Shop/heroes/beagle.jpeg',
  'french-bulldog-grooming': '/Shop/heroes/french-bulldog.jpeg',
  'pomeranian-grooming': '/Shop/heroes/pomeranian.jpeg',
  'shih-tzu-grooming': '/Shop/heroes/shih-tzu.jpeg',
  'border-collie-grooming': '/Shop/heroes/border-collie.jpeg',
  'cocker-spaniel-grooming': '/Shop/heroes/cocker-spaniel.jpeg',
};

const PILLAR_IMAGE: Record<string, string> = {
  Grooming: '/images/dog_groomer.jpg',
  Nutrition: '/images/health_woman_cat.jpg',
  'Health & Wellness': '/images/vet_cat_checkup.jpg',
  'Buying Guides': '/images/golden_portrait.jpg',
  'Local Mid-South': '/images/grooming_woman_pet.jpg',
};

function guideImage(pillar: string, subName: string, slug: string): string {
  const body = ARTICLE_BODIES[slug];
  if (body) return articleHeroImage(slug, body);
  const breed = BREED_HERO[slug];
  if (breed) return breed;
  // Cat topics borrow the cat-room photography (no cat breed portraits ship
  // in the hero set yet).
  if (subName.startsWith('Cat Breed') || slug.startsWith('hairless-cat') || slug.includes('kitten')) {
    return '/images/cat_groomer.jpg';
  }
  if (pillar === 'Nutrition' && slug.includes('treat')) {
    return '/Shop/departments/dog-treats-chews.jpeg';
  }
  return PILLAR_IMAGE[pillar] ?? FALLBACK_IMAGE;
}

function displayTopic(pillar: string): string {
  return TOPIC_DISPLAY[pillar] ?? pillar;
}

export function getCatalogEntries(): CatalogEntry[] {
  const entries: CatalogEntry[] = [];

  GUIDES_DIRECTORY.forEach((pillar) => {
    pillar.subcategories.forEach((sub) => {
      sub.items.forEach((item) => {
        entries.push({
          title: item.name,
          href: `${PAWZSLY_U_ROOT}/${item.slug}`,
          group: displayTopic(pillar.pillar),
          kind: 'Guide',
          hasWrittenBody: WRITTEN_GUIDE_SLUGS.has(item.slug),
          image: guideImage(pillar.pillar, sub.name, item.slug),
        });
      });
    });
  });

  const names = categoryNameByPath();
  getProductCategoryPaths().forEach((path) => {
    const info = names.get(path);
    entries.push({
      title: info ? `${info.name} — Buying & Care Guide` : path,
      href: `${PAWZSLY_U_ROOT}${path}`,
      group: 'Buying Guides',
      kind: 'Supplies',
      hasWrittenBody: false,
      image: categoryImageFor(path, info?.name ?? path),
    });
  });

  return entries;
}

export function getCatalogTopics(): CatalogTopic[] {
  const suppliesCount = getProductCategoryPaths().length;
  const topics: CatalogTopic[] = GUIDES_DIRECTORY.map((pillar) => {
    const name = displayTopic(pillar.pillar);
    const count = pillar.subcategories.reduce((sum, sub) => sum + sub.items.length, 0);
    // "Supplies are renamed buying guides": the product-category pages
    // merge into the editorial Buying Guides topic under Pet-Care Blog.
    if (name === 'Buying Guides') return { name, count: count + suppliesCount };
    return { name, count };
  });
  return topics;
}

export function getCatalogCategories(): CatalogCategory[] {
  return PRODUCT_CATEGORIES.map((cat) => ({
    name: cat.name,
    slug: cat.slug,
    href: `${PAWZSLY_U_ROOT}/${cat.slug}`,
    count: countSubtree(cat),
  }));
}

export interface CatalogCategoryNode {
  name: string;
  slug: string;
  href: string;
  count: number;
  children: CatalogCategoryNode[];
}

/** The full product-category tree with hrefs — the Pet-Care Blog sidebar
 * sections (each root category expands into its buying-guide leaves). */
export function getCatalogCategoryTree(): CatalogCategoryNode[] {
  const build = (node: CategoryNode, parentPath: string): CatalogCategoryNode => {
    const path = `${parentPath}/${node.slug}`;
    return {
      name: node.name,
      slug: node.slug,
      href: `${PAWZSLY_U_ROOT}${path}`,
      count: countSubtree(node),
      children: (node.children ?? []).map((child) => build(child, path)),
    };
  };
  return PRODUCT_CATEGORIES.map((cat) => build(cat, ''));
}

export function getCatalogTotal(): number {
  return getCatalogEntries().length;
}
