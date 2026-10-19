// Help Center text rules (client + server safe).
//
// The Help Center's typographic voice retires the em dash: every adapted
// string renders with colons instead. clean() runs once per string in the
// server data adapter (titles, section titles, bodies), so every surface
// (sidebar, TOC, breadcrumbs, prev/next, article prose) speaks the same way.

const EM_DASH = /\u2014/g;

/** Replace em dashes with colons, keeping sane spacing and line endings. */
export function clean(text: string): string {
  if (!text || !EM_DASH.test(text)) return text ?? "";
  return text
    .replace(/\s*\u2014\s*/g, ": ")
    .replace(/:\s*$/gm, "")
    .trimEnd();
}

/** Article URL for the Help Center (section segment is cosmetic). */
export function hcArticleHref(a: {
  domainSlug: string;
  sectionSlug: string;
  slug: string;
}): string {
  return `/docs/${a.domainSlug}/${a.sectionSlug}/${a.slug}`;
}

/** Section URL. Center-scoped when a portal center renders it
 *  (e.g. /docs/staff/legal/regulatory): mixed sections keep one URL per
 *  audience slice, while their canonical URL serves the public slice. */
export function hcSectionHref(
  domainSlug: string,
  sectionSlug: string,
  center?: "developers" | "staff",
): string {
  return center ? `/docs/${center}/${domainSlug}/${sectionSlug}` : `/docs/${domainSlug}/${sectionSlug}`;
}

/** Domain landing URL. */
export function hcDomainHref(domainSlug: string): string {
  return `/docs/${domainSlug}`;
}

/** Audience display labels (the center's taxonomy). */
export const AUDIENCE_LABELS: Record<string, string> = {
  everyone: "Everyone",
  buyer: "Buyer",
  seller: "Seller",
  brand: "Brand Partner",
  manufacturer: "Manufacturer",
  franchise: "Franchisee",
  vet: "Veterinarian",
  pharmacy: "Pharmacy",
  groomer: "Groomer & Pet Services",
  employee: "Employee",
  admin: "Admin",
  developer: "Developer & Partner",
  internal: "Internal",
};

export function audienceLabel(audience: string): string {
  return AUDIENCE_LABELS[audience] ?? audience;
}
