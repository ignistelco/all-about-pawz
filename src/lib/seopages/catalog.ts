import {
  GUIDES_DIRECTORY,
  PRODUCT_CATEGORIES,
  getProductCategoryPaths,
} from './taxonomy-data';
import { WRITTEN_GUIDE_SLUGS } from './written-guide-slugs';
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

export const PAWZSLY_U_ROOT = '/pawzsly-u';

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
