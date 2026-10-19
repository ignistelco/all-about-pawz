// Help Center data adapter (server-side).
//
// Wraps the compiled document library (src/lib/library) with the Help
// Center's own model. The owner's reorganization (user-first, not
// taxonomy-first):
//
//   PUBLIC Help Center (/docs)
//     How-to guides: Shopping & Orders, Selling on Pawz, Brands &
//     Manufacturers, Franchise Owners, Groomer Services, Pawzsly U
//     Learning. Legal: General Terms, Buyer Terms, Seller Terms, Brand &
//     Franchise Terms, Vet & Pharmacy Terms, Groomer Terms, Regulatory.
//
//   Developer Platform (/developers)  -> its own surface, own adapter
//     (src/lib/devdocs). Nothing developer renders here.
//
//   Customer portal guides -> inside the customer portal's Support docs
//     (/customer/support/docs). Never exposed in the public center.
//
//   Admin guides -> inside the admin portal (/admin/docs/guides).
//
//   Staff Operations (/docs/staff): employee + internal slices only
//     (admin docs moved behind the admin portal).
//
// - Numbers order the corpus internally but NOTHING numeric is rendered;
//   cross-references were rewritten into named links (references.ts).
// - em dashes retire in every rendered string (clean()).
// - light indexes (no bodies) feed sidebars and prev/next; article pages
//   hand the client exactly one body.

import { libraryDocs, type LibraryDoc } from "@/lib/library/reading";
import { clean } from "@/components/help-center/text";
import { docHref, linkReferences } from "@/lib/library/references";
import { linkSitePages } from "@/lib/library/site-links";

export type HCMode = "public" | "developer" | "staff";

export interface HCDomainMeta {
  slug: string;
  title: string;
  blurb: string;
}

export interface HCSectionMeta {
  domainSlug: string;
  slug: string;
  title: string;
}

export interface HCArticleMeta {
  domainSlug: string;
  sectionSlug: string;
  sectionTitle: string;
  slug: string;
  title: string;
  audience: string;
}

export interface HCArticle extends HCArticleMeta {
  body: string;
}

// ---------------------------------------------------------------------------
// Domains: the Help Center carries help + legal (public) and operations
// (staff). The api domain belongs to the Developer Portal.
// ---------------------------------------------------------------------------

export const HC_DOMAINS: HCDomainMeta[] = [
  { slug: "help", title: "Help Guides", blurb: "How-to guides for shopping, bookings, selling and partnerships." },
  { slug: "legal", title: "Legal & Policies", blurb: "Binding, versioned policies by audience." },
  { slug: "operations", title: "Staff Operations", blurb: "Back-of-house guides for the All About Pawz team." },
];

export const HC_DOMAIN_BY_SLUG = new Map(HC_DOMAINS.map((d) => [d.slug, d]));

// ---------------------------------------------------------------------------
// User-first section names: the owner's reorganization. The internal
// taxonomy ("Public Website", "Everyone", "Customer Portal") is gone:
// categories say what a person is trying to do.
// ---------------------------------------------------------------------------

const SECTION_TITLES: Record<string, string> = {
  "help/public-website": "Shopping & Orders",
  "help/seller-center": "Selling on Pawz",
  "help/brand-manufacturer-franchise": "Brands & Manufacturers",
  "help/franchise-portal": "Franchise Owners",
  "help/groomer-services": "Groomer Services",
  "help/learning-portal": "Pawzsly U Learning",
  "help/employee-portal": "Employee Portal",
  "help/corporate-legal": "Corporate & Legal",
  "help/customer-portal": "Portal Guides",
  "help/admin-portal": "Admin Guides",
  "legal/everyone": "General Terms",
  "legal/buyers": "Buyer Terms",
  "legal/sellers": "Seller Terms",
  "legal/brands-franchises": "Brand & Franchise Terms",
  "legal/vet-pharmacy": "Vet & Pharmacy Terms",
  "legal/groomers": "Groomer Terms",
  "legal/regulatory": "Regulatory Compliance",
  "legal/internal": "Internal Policies",
  "legal/developers-partners": "Developer & Partner Terms",
};

export function sectionTitle(domainSlug: string, sectionSlug: string, fallback: string): string {
  return SECTION_TITLES[`${domainSlug}/${sectionSlug}`] ?? clean(fallback);
}

/** Sidebar group labels per center: which domains appear, under what label. */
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
const STAFF_AUDIENCES = new Set(["employee", "internal"]);
const DEV_AUDIENCES = new Set(["developer"]);
const ADMIN_AUDIENCES = new Set(["admin"]);

/** Sections that moved inside their audience's portal (never public). */
const CUSTOMER_PORTAL_SECTIONS = new Set(["help/customer-portal"]);
const ADMIN_PORTAL_SECTIONS = new Set(["help/admin-portal"]);

/**
 * Which center an article renders in. Admin-audience docs map to "staff"
 * so they can never leak public: their pages redirect behind the admin
 * portal, and no center listing includes them.
 */
export function articleMode(audience: string): HCMode {
  if (DEV_AUDIENCES.has(audience)) return "developer";
  if (STAFF_AUDIENCES.has(audience) || ADMIN_AUDIENCES.has(audience)) return "staff";
  return "public";
}

function inCenter(audience: string, mode: HCMode): boolean {
  if (mode === "developer") return DEV_AUDIENCES.has(audience);
  if (mode === "staff") return STAFF_AUDIENCES.has(audience); // admin excluded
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
  sectionSlug: d.sectionSlug,
  sectionTitle: sectionTitle(d.domain, d.sectionSlug, d.sectionTitle),
  slug: d.slug,
  title: clean(d.title),
  audience: d.audience,
  body: linkSitePages(linkReferences(clean(d.body))),
}));

const BY_DOMAIN_SLUG_ARTICLE = new Map(ALL.map((a) => [`${a.domainSlug}/${a.slug}`, a]));

function numberSortKey(number: string): number {
  const p = number.split(".").map((x) => parseInt(x, 10) || 0);
  return (p[0] ?? 0) * 10000 + (p[1] ?? 0) * 100 + (p[2] ?? 0);
}

// Internal ordering keys, never rendered. Slugs are unique across the
// corpus (the library's own resolver keys on slug alone).
const SORT_KEYS = new Map(libraryDocs().map((d) => [d.slug, numberSortKey(d.number)] as const));

const byOrder = (a: { slug: string }, b: { slug: string }) =>
  (SORT_KEYS.get(a.slug) ?? 0) - (SORT_KEYS.get(b.slug) ?? 0) || a.slug.localeCompare(b.slug);

function meta(a: HCArticle): HCArticleMeta {
  const { body: _body, ...m } = a;
  return m;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Search index for the public Help Center header: public + staff slices
 * only. Developer (own portal), customer-portal and admin docs never
 * surface here.
 */
export function hcUnionIndex(): HCArticleMeta[] {
  return ALL.filter(
    (a) =>
      !DEV_AUDIENCES.has(a.audience) &&
      !CUSTOMER_PORTAL_SECTIONS.has(`${a.domainSlug}/${a.sectionSlug}`) &&
      !ADMIN_PORTAL_SECTIONS.has(`${a.domainSlug}/${a.sectionSlug}`) &&
      !ADMIN_AUDIENCES.has(a.audience),
  )
    .map(meta)
    .sort(byOrder);
}

/** Sections visible in one center, in corpus order. */
export function hcCenterSections(mode: HCMode): HCSectionMeta[] {
  const sections = new Map<string, HCSectionMeta & { order: number }>();
  for (const a of ALL) {
    if (!CENTER_DOMAINS[mode].has(a.domainSlug) || !inCenter(a.audience, mode)) continue;
    if (CUSTOMER_PORTAL_SECTIONS.has(`${a.domainSlug}/${a.sectionSlug}`)) continue;
    if (ADMIN_PORTAL_SECTIONS.has(`${a.domainSlug}/${a.sectionSlug}`)) continue;
    const key = `${a.domainSlug}/${a.sectionSlug}`;
    const order = SORT_KEYS.get(a.slug) ?? 0;
    const existing = sections.get(key);
    if (!existing || order < existing.order) {
      sections.set(key, {
        domainSlug: a.domainSlug,
        slug: a.sectionSlug,
        title: a.sectionTitle,
        order,
      });
    }
  }
  const domainOrder = (slug: string) => HC_DOMAINS.findIndex((d) => d.slug === slug);
  return [...sections.values()]
    .sort((x, y) => domainOrder(x.domainSlug) - domainOrder(y.domainSlug) || x.order - y.order)
    .map(({ order: _order, ...s }) => s);
}

/** Light article index for one center (sidebar leaves, search scope). */
export function hcCenterArticles(mode: HCMode): HCArticleMeta[] {
  return ALL.filter((a) => {
    if (!CENTER_DOMAINS[mode].has(a.domainSlug) || !inCenter(a.audience, mode)) return false;
    if (CUSTOMER_PORTAL_SECTIONS.has(`${a.domainSlug}/${a.sectionSlug}`)) return false;
    if (ADMIN_PORTAL_SECTIONS.has(`${a.domainSlug}/${a.sectionSlug}`)) return false;
    return true;
  })
    .map(meta)
    .sort(byOrder);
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
      slug: sectionSlug,
      title: first.sectionTitle,
    },
    articles: arts.map(meta).sort(byOrder),
  };
}

/**
 * Prev/next for an article: neighbors inside its center's slice of the same
 * domain, in corpus order. Cross-domain hops stay a deliberate click away.
 */
export function hcPrevNext(article: HCArticleMeta): { prev: HCArticleMeta | null; next: HCArticleMeta | null } {
  const mode = articleMode(article.audience);
  const list = ALL.filter((a) => a.domainSlug === article.domainSlug && inCenter(a.audience, mode))
    .map(meta)
    .sort(byOrder);
  const i = list.findIndex((a) => a.slug === article.slug);
  if (i === -1) return { prev: null, next: null };
  return { prev: list[i - 1] ?? null, next: list[i + 1] ?? null };
}

/** The section an article really belongs to (URL section segments are cosmetic). */
export function hcSectionOf(article: HCArticleMeta): HCSectionMeta {
  return {
    domainSlug: article.domainSlug,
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
  // Mixed sections (public + staff scoped docs, e.g. Pawzsly U Learning)
  // render in the public center; the staff center filters to its own docs
  // inside the same section.
  return "public";
}

// ---------------------------------------------------------------------------
// Portal doc slices (customer + admin guides render inside their portals)
// ---------------------------------------------------------------------------

export interface HCArticleBody extends HCArticleMeta {
  body: string;
}

/** Customer portal guides: rendered by /customer/support/docs. */
export function hcCustomerPortalDocs(): HCArticleBody[] {
  return ALL.filter(
    (a) => a.domainSlug === "help" && a.sectionSlug === "customer-portal",
  ).sort(byOrder) as HCArticleBody[];
}

/** Admin guides: rendered by /admin/docs/guides. */
export function hcAdminDocs(): HCArticleBody[] {
  return ALL.filter(
    (a) =>
      (a.domainSlug === "help" && a.sectionSlug === "admin-portal") ||
      (a.domainSlug === "legal" && a.sectionSlug === "regulatory" && a.audience === "admin"),
  ).sort(byOrder) as HCArticleBody[];
}

/** Resolve one portal guide by slug (customer or admin slice). */
export function hcPortalDoc(slug: string): HCArticleBody | null {
  return (
    hcCustomerPortalDocs().find((a) => a.slug === slug) ??
    hcAdminDocs().find((a) => a.slug === slug) ??
    null
  );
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
