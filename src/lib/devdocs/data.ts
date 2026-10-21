// Developer Portal data adapter (server-side).
//
// The Developer Portal is its own surface (own route, own chrome, own
// fonts): this module maps the compiled library's developer corpus onto
// the devportal URL structure and never leaks into the Help Center.
//
// URL mapping (the shared source of truth — the Help Center's legacy
// redirects import devdocsHref):
//   api/developer-guide  -> first 5 articles (number order) live under
//                           /developers/getting-started/, the rest under
//                           /developers/guides/
//   api/api-reference    -> /developers/api-reference/
//   legal/developers-partners -> /developers/legal/
//
// Ordering uses the corpus numbers internally, but NOTHING numeric is ever
// rendered: developers navigate by name, and cross-references are links.

import { libraryDocs, type LibraryDoc } from "@/lib/library/reading";
import { clean } from "@/components/help-center/text";
import { isGettingStarted, linkReferences } from "@/lib/library/references";
import { linkSitePages } from "@/lib/library/site-links";

export interface DevDoc {
  /** Canonical absolute path, e.g. /developers/api-reference/catalog. */
  href: string;
  /** Group label the article renders under (Getting Started, Guides…). */
  group: string;
  sectionLabel: string;
  slug: string;
  title: string;
  audience: string;
}

export interface DevDocBody extends DevDoc {
  body: string;
}

/** How many developer-guide articles open the "Getting Started" group. */
// GETTING_STARTED_COUNT is imported from the shared reference module so
// the URL rule lives in exactly one place.

const GETTING_STARTED = "Getting Started";
const GUIDES = "Guides";
const API_REFERENCE = "API Reference";
const LEGAL = "Legal";

function numberKey(number: string): number {
  const p = number.split(".").map((x) => parseInt(x, 10) || 0);
  return (p[0] ?? 0) * 10000 + (p[1] ?? 0) * 100 + (p[2] ?? 0);
}

function adapt(d: LibraryDoc, group: string): DevDocBody & { numberKey: number } {
  const href =
    group === GETTING_STARTED
      ? `/developers/getting-started/${d.slug}`
      : group === API_REFERENCE
        ? `/developers/api-reference/${d.slug}`
        : group === LEGAL
          ? `/developers/legal/${d.slug}`
          : `/developers/guides/${d.slug}`;

  return {
    href,
    group,
    sectionLabel: clean(d.sectionTitle),
    slug: d.slug,
    title: clean(d.title),
    audience: d.audience,
    body: linkSitePages(linkReferences(clean(d.body))),
    numberKey: numberKey(d.number),
  };
}

// Step 15: Legal is NOT part of the Developer Portal corpus anymore —
// the developers-partners legal terms live in the Legal Center at
// /legal/developers-partners; developer docs reference them by link.
const DEV_CORPUS = libraryDocs().filter(
  (d) =>
    d.audience === "developer" &&
    d.domain === "api" &&
    (d.sectionSlug === "developer-guide" || d.sectionSlug === "api-reference"),
);

// The developer-guide splits in corpus order: the opening run is Getting
// Started, the rest are deep Guides. The rule is shared with the
// cross-reference transformer (single source of truth).
const guideGroupFor = (slug: string): string =>
  isGettingStarted(slug) ? GETTING_STARTED : GUIDES;

const ALL = DEV_CORPUS.map((d) =>
  adapt(
    d,
    d.domain === "api" && d.sectionSlug === "api-reference"
      ? API_REFERENCE
      : guideGroupFor(d.slug),
  ),
).sort((a, b) => a.numberKey - b.numberKey || a.title.localeCompare(b.title));

type Light = DevDocBody & { numberKey: number };

const light = (d: Light): DevDocBody => ({ href: d.href, group: d.group, sectionLabel: d.sectionLabel, slug: d.slug, title: d.title, audience: d.audience, body: d.body });

/** Ordered light index for search, cards and the pager. */
export function devdocsAll(): DevDoc[] {
  return ALL.map(light);
}

/** The group labels in reading order. (Legal left the Developer Portal
 *  in Step 15 — it is not a group here anymore.) */
export const DEV_GROUPS = [GETTING_STARTED, GUIDES, API_REFERENCE] as const;

export function devdocsGroupArticles(group: string): DevDoc[] {
  return ALL.filter((d) => d.group === group).map(light);
}

/** Sidebar tree: groups with their article links. */
export function devdocsGroups(): { label: string; items: { label: string; href: string }[] }[] {
  return DEV_GROUPS.map((label) => ({
    label,
    items: ALL.filter((d) => d.group === label).map((d) => ({ label: d.title, href: d.href })),
  }));
}

/** Resolve one article (with body) by its URL segments. */
export function devdocsArticle(rawGroup: string, slug: string): DevDocBody | null {
  const wanted = rawGroup.replace(/-/g, " ").toLowerCase();
  const found = ALL.find(
    (d) => d.slug === slug && d.group.toLowerCase() === wanted,
  );
  return found ? light(found) : null;
}

/** Resolve a section landing by group label (case-insensitive, hyphen-safe). */
export function devdocsSection(raw: string): DevDoc[] | null {
  const wanted = raw.replace(/-/g, " ").toLowerCase();
  const group = DEV_GROUPS.find((g) => g.toLowerCase() === wanted);
  return group ? devdocsGroupArticles(group) : null;
}

/** Canonical href for a library doc, wherever the Help Center found it. */
export function devdocsHref(domain: string, sectionSlug: string, slug: string): string {
  if (slug) {
    const found = ALL.find((d) => d.slug === slug);
    if (found) return found.href;
  }
  // Section landings (and fallbacks) by section shape.
  if (sectionSlug === "api-reference") return "/developers/api-reference";
  if (sectionSlug === "developers-partners") return "/legal/developers-partners";
  if (sectionSlug === "developer-guide") return "/developers/guides";
  return "/developers";
}

/** Previous / next across the whole developer reading order. */
export function devdocsPrevNext(article: DevDocBody): { prev: DevDoc | null; next: DevDoc | null } {
  const i = ALL.findIndex((d) => d.slug === article.slug && d.group === article.group);
  if (i === -1) return { prev: null, next: null };
  const at = (j: number): DevDoc | null => (ALL[j] ? light(ALL[j]) : null);
  return { prev: at(i - 1), next: at(i + 1) };
}

/** Corpus stats for the portal home. */
export function devdocsStats() {
  return {
    gettingStarted: ALL.filter((d) => d.group === GETTING_STARTED).length,
    guides: ALL.filter((d) => d.group === GUIDES).length,
    apiReference: ALL.filter((d) => d.group === API_REFERENCE).length,
    legal: 0,
    total: ALL.length,
  };
}
