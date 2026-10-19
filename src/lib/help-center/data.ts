// Help Center data adapter (server-side).
//
// Wraps the compiled document library (src/lib/library) with the Help
// Center's own model:
//   - THREE centers, one per audience family (owner ruling: separate what
//     is public from what lives behind a portal):
//       public    -> Help Guides + Legal & Policies (buyer/seller/brand/
//                    manufacturer/franchise/vet/pharmacy/groomer/everyone)
//       developer -> Developer Platform (api domain + legal for developers)
//       staff     -> Staff Operations (operations + employee/admin/internal
//                    scoped help and legal)
//   - em dashes are retired in every rendered string: titles and bodies
//     pass through clean() (colon replacement) at adaptation time, so the
//     whole surface (sidebar, TOC, breadcrumbs, prev/next) renders one voice.
//   - light indexes (no bodies) feed the sidebar trees, the mega menu, the
//     header search, and prev/next; article pages hand the client exactly
//     one body. No page ships the 5.5MB legal bundle to the browser.

import { libraryDocs, type LibraryDoc } from "@/lib/library/reading";
import { clean } from "@/components/help-center/text";

export type HCMode = "public" | "developer" | "staff";

export interface HCDomainMeta {
  slug: string;
  number: string;
  title: string;
  blurb: string;
}

export interface HCSectionMeta {
  domainSlug: string;
  number: string;
  slug: string;
  title: string;
}

export interface HCArticleMeta {
  domainSlug: string;
  sectionNumber: string;
  sectionSlug: string;
  sectionTitle: string;
  number: string;
  slug: string;
  title: string;
  audience: string;
}

export interface HCArticle extends HCArticleMeta {
  body: string;
}

// ---------------------------------------------------------------------------
// Renamed surfaces (owner ruling: the Help Center domains get audience-
// honest names instead of the internal taxonomy titles)
// ---------------------------------------------------------------------------

export const HC_DOMAINS: HCDomainMeta[] = [
  { slug: "api", number: "1", title: "Developer Platform", blurb: "Public APIs, guides and legal terms for integrators building on Pawz Shop." },
  { slug: "legal", number: "2", title: "Legal & Policies", blurb: "Binding, versioned policies by audience: terms, privacy, safety and regulatory instruments." },
  { slug: "help", number: "3", title: "Help Guides", blurb: "Operational help for every public audience: the shop, portals and bookings." },
  { slug: "operations", number: "4", title: "Staff Operations", blurb: "Back-of-house guides for employees: POS, CRM, accounting, settings, CMS and AI operations." },
];

export const HC_DOMAIN_BY_SLUG = new Map(HC_DOMAINS.map((d) => [d.slug, d]));

// Sidebar group labels per center: which domains appear, under what label.
export const HC_CENTER_GROUPS: Record<HCMode, { domainSlug: string; label: string }[]> = {
  public: [
    { domainSlug: "help", label: "Help Guides" },
    { domainSlug: "legal", label: "Legal & Policies" },
  ],
  developer: [
    { domainSlug: "api", label: "Developer Platform" },
    { domainSlug: "legal", label: "Legal for Developers" },
  ],
  staff: [
    { domainSlug: "operations", label: "Staff Operations" },
    { domainSlug: "legal", label: "Staff Policies" },
    { domainSlug: "help", label: "Staff Help" },
  ],
};

const PUBLIC_AUDIENCES = new Set([
  "everyone", "buyer", "seller", "brand", "manufacturer", "franchise", "vet", "pharmacy", "groomer",
]);
const STAFF_AUDIENCES = new Set(["employee", "admin", "internal"]);
const DEV_AUDIENCES = new Set(["developer"]);

/** Which center an article renders in (its audience decides the chrome). */
export function articleMode(audience: string): HCMode {
  if (DEV_AUDIENCES.has(audience)) return "developer";
  if (STAFF_AUDIENCES.has(audience)) return "staff";
  return "public";
}

function inCenter(audience: string, mode: HCMode): boolean {
  if (mode === "developer") return DEV_AUDIENCES.has(audience);
  if (mode === "staff") return STAFF_AUDIENCES.has(audience);
  return PUBLIC_AUDIENCES.has(audience);
}

const CENTER_DOMAINS: Record<HCMode, Set<string>> = {
  public: new Set(["help", "legal"]),
  developer: new Set(["api", "legal"]),
  staff: new Set(["operations", "help", "legal"]),
};

// ---------------------------------------------------------------------------
// Compiled corpus -> Help Center shapes (built once per import)
// ---------------------------------------------------------------------------

const ALL: HCArticle[] = libraryDocs().map((d: LibraryDoc) => ({
  domainSlug: d.domain,
  sectionNumber: d.sectionNumber,
  sectionSlug: d.sectionSlug,
  sectionTitle: clean(d.sectionTitle),
  number: d.number,
  slug: d.slug,
  title: clean(d.title),
  audience: d.audience,
  body: clean(d.body),
}));

const BY_DOMAIN_SLUG_ARTICLE = new Map(ALL.map((a) => [`${a.domainSlug}/${a.slug}`, a]));

function numberSortKey(number: string): number {
  const p = number.split(".").map((x) => parseInt(x, 10) || 0);
  return (p[0] ?? 0) * 10000 + (p[1] ?? 0) * 100 + (p[2] ?? 0);
}

const byNumber = (a: HCArticleMeta, b: HCArticleMeta) =>
  numberSortKey(a.number) - numberSortKey(b.number) || a.number.localeCompare(b.number, undefined, { numeric: true });

function meta(a: HCArticle): HCArticleMeta {
  const { body: _body, ...m } = a;
  return m;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Union light index: every article, no bodies (header search + sitemap). */
export function hcUnionIndex(): HCArticleMeta[] {
  return ALL.map(meta).sort(byNumber);
}

/** Sections visible in one center, in number order. */
export function hcCenterSections(mode: HCMode): HCSectionMeta[] {
  const sections = new Map<string, HCSectionMeta>();
  for (const a of ALL) {
    if (!CENTER_DOMAINS[mode].has(a.domainSlug) || !inCenter(a.audience, mode)) continue;
    const key = `${a.domainSlug}/${a.sectionSlug}`;
    if (!sections.has(key)) {
      sections.set(key, {
        domainSlug: a.domainSlug,
        number: a.sectionNumber,
        slug: a.sectionSlug,
        title: a.sectionTitle,
      });
    }
  }
  return [...sections.values()].sort(
    (x, y) => x.domainSlug.localeCompare(y.domainSlug) || numberSortKey(x.number) - numberSortKey(y.number),
  );
}

/** Light article index for one center (sidebar leaves, search scope). */
export function hcCenterArticles(mode: HCMode): HCArticleMeta[] {
  return ALL.filter((a) => CENTER_DOMAINS[mode].has(a.domainSlug) && inCenter(a.audience, mode))
    .map(meta)
    .sort(byNumber);
}

/** Resolve one article (with its cleaned body) by domain + slug. */
export function hcArticle(domainSlug: string, slug: string): HCArticle | null {
  return BY_DOMAIN_SLUG_ARTICLE.get(`${domainSlug}/${slug}`) ?? null;
}

/** Section metadata + ordered article metas for one section. */
export function hcSection(
  domainSlug: string,
  sectionSlug: string,
): { section: HCSectionMeta; articles: HCArticleMeta[] } | null {
  const arts = ALL.filter((a) => a.domainSlug === domainSlug && a.sectionSlug === sectionSlug);
  if (!arts.length) return null;
  const first = arts[0];
  return {
    section: {
      domainSlug,
      number: first.sectionNumber,
      slug: first.sectionSlug,
      title: first.sectionTitle,
    },
    articles: arts.map(meta).sort(byNumber),
  };
}

/**
 * Prev/next for an article: neighbors inside its center's slice of the same
 * domain, in number order. Cross-domain hops stay a deliberate click away.
 */
export function hcPrevNext(article: HCArticleMeta): { prev: HCArticleMeta | null; next: HCArticleMeta | null } {
  const mode = articleMode(article.audience);
  const list = ALL.filter(
    (a) => a.domainSlug === article.domainSlug && inCenter(a.audience, mode),
  )
    .map(meta)
    .sort(byNumber);
  const i = list.findIndex((a) => a.slug === article.slug);
  if (i === -1) return { prev: null, next: null };
  return { prev: list[i - 1] ?? null, next: list[i + 1] ?? null };
}

/** The section an article really belongs to (URL section segments are cosmetic). */
export function hcSectionOf(article: HCArticleMeta): HCSectionMeta {
  return {
    domainSlug: article.domainSlug,
    number: article.sectionNumber,
    slug: article.sectionSlug,
    title: article.sectionTitle,
  };
}

/** Center mode for a whole section: the mode its articles' audience implies. */
export function hcSectionMode(domainSlug: string, sectionSlug: string): HCMode | null {
  const arts = ALL.filter((a) => a.domainSlug === domainSlug && a.sectionSlug === sectionSlug);
  if (!arts.length) return null;
  const modes = new Set(arts.map((a) => articleMode(a.audience)));
  if (modes.size === 1) return [...modes][0];
  // Mixed sections (public + staff scoped docs, e.g. Regulatory, Learning
  // Portal) render in the public center; the staff center filters to its
  // own docs inside the same section.
  return "public";
}

/** Everything a page needs to render one center view. */
export interface HCViewData {
  mode: HCMode;
  domains: HCDomainMeta[];
  sections: HCSectionMeta[];
  articles: HCArticleMeta[];
}

export function hcViewData(mode: HCMode): HCViewData {
  return {
    mode,
    domains: HC_DOMAINS,
    sections: hcCenterSections(mode),
    articles: hcCenterArticles(mode),
  };
}
