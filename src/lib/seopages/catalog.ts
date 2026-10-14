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
// ---------------------------------------------------------------------------

export const PAWZSLY_U_ROOT = '/pawzsly-u';

export interface CatalogEntry {
  title: string;
  href: string;
  /** Pill / sidebar group: a guide pillar name, or "Supplies" for category pages. */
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

export function getCatalogEntries(): CatalogEntry[] {
  const entries: CatalogEntry[] = [];

  GUIDES_DIRECTORY.forEach((pillar) => {
    pillar.subcategories.forEach((sub) => {
      sub.items.forEach((item) => {
        entries.push({
          title: item.name,
          href: `${PAWZSLY_U_ROOT}/${item.slug}`,
          group: pillar.pillar,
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
      group: 'Supplies',
      kind: 'Supplies',
      hasWrittenBody: false,
    });
  });

  return entries;
}

export function getCatalogTopics(): CatalogTopic[] {
  const topics: CatalogTopic[] = GUIDES_DIRECTORY.map((pillar) => ({
    name: pillar.pillar,
    count: pillar.subcategories.reduce((sum, sub) => sum + sub.items.length, 0),
  }));
  topics.push({
    name: 'Supplies',
    count: getProductCategoryPaths().length,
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

export function getCatalogTotal(): number {
  return getCatalogEntries().length;
}
