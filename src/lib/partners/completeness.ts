// ---------------------------------------------------------------------------
// partners/completeness — the Partner Directory listing bar (owner rule,
// 2026-10-22): the directory lists ONLY partners whose record carries
// complete contact data — a full email, a full website, a full phone
// number, and a full address. "Those are the only partners." A record
// missing any one of the four does not appear, however real it is; the
// rule is applied exactly as stated, never loosened to fill a page, and
// contact data is never invented to complete a record.
//
// This module is the ONE definition of "complete". Every directory source
// (seller shops, grooming locations, veterinary practices) normalizes its
// rows into a PartnerContact and passes through isPartnerContactComplete,
// so the bar cannot drift between tabs. missingContactFields exists so
// admin surfaces can tell a partner exactly what their record lacks.
// ---------------------------------------------------------------------------

export type PartnerContactAddress = {
  street?: string | null
  city?: string | null
  state?: string | null
  zip?: string | null
}

export type PartnerContact = {
  email?: string | null
  website?: string | null
  phone?: string | null
  address?: PartnerContactAddress | null
}

export type ContactField = "email" | "website" | "phone" | "address"

const present = (v: string | null | undefined): string =>
  typeof v === "string" ? v.trim() : ""

/** Full email: a plausible address on the record — local part, @, a
 *  domain with a dot. */
export function hasFullEmail(c: PartnerContact): boolean {
  const email = present(c.email)
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
}

/** Full website: a URL or a dotted domain on the record. */
export function hasFullWebsite(c: PartnerContact): boolean {
  const site = present(c.website)
  if (!site || /\s/.test(site)) return false
  if (/^https?:\/\//i.test(site)) return site.replace(/^https?:\/\//i, "").includes(".")
  return site.includes(".")
}

/** Full phone number: at least 10 digits once punctuation is stripped
 *  (a US number, with or without the leading 1). */
export function hasFullPhone(c: PartnerContact): boolean {
  const digits = present(c.phone).replace(/\D/g, "")
  return digits.length >= 10 && digits.length <= 15
}

/** Full address: street, city, state, and ZIP all present on the record. */
export function hasFullAddress(c: PartnerContact): boolean {
  const a = c.address
  if (!a) return false
  return (
    present(a.street).length > 0 &&
    present(a.city).length > 0 &&
    present(a.state).length > 0 &&
    present(a.zip).length >= 3
  )
}

const CHECKS: { field: ContactField; ok: (c: PartnerContact) => boolean }[] = [
  { field: "email", ok: hasFullEmail },
  { field: "website", ok: hasFullWebsite },
  { field: "phone", ok: hasFullPhone },
  { field: "address", ok: hasFullAddress },
]

/** The fields a record still lacks, in rule order. Empty = listable. */
export function missingContactFields(c: PartnerContact): ContactField[] {
  return CHECKS.filter(({ ok }) => !ok(c)).map(({ field }) => field)
}

/** THE directory rule: all four contact fields complete, or no listing. */
export function isPartnerContactComplete(c: PartnerContact): boolean {
  return missingContactFields(c).length === 0
}

/** Display form of a complete address: "6712 N University Dr, Tamarac, FL 33321". */
export function formatPartnerAddress(a: PartnerContactAddress): string {
  return `${present(a.street)}, ${present(a.city)}, ${present(a.state)} ${present(a.zip)}`
}
