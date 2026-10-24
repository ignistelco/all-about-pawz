import type { Metadata } from "next"
import { pgQuery } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { SELLER_TYPE_LABELS, loadSellerStorefront } from "@/lib/sellers/storefront"
import { SITE_URL } from "@/lib/site-url"
import {
  formatPartnerAddress,
  isPartnerContactComplete,
  type PartnerContact,
} from "@/lib/partners/completeness"
import {
  PartnerDirectoryView,
  type DirectoryCard,
  type DirectoryContact,
} from "@/components/site/market/PartnerDirectoryView"
import "./partner-directory.css"

// ---------------------------------------------------------------------------
// /partners/directory — the Partner Discovery page, converted from the
// uploaded partner_discovery.html ("Go Live & Discover"). Real data
// only — the reference's demo profiles were illustrative and none of
// them ship.
//
// THE LISTING RULE (owner, 2026-10-22): the directory lists ONLY
// partners whose record carries complete contact data — full email,
// full website, full phone number, full address
// (lib/partners/completeness is the one definition). A partner missing
// any of the four does not appear; the rule is never loosened to fill
// the page and contact data is never invented to complete a record.
// Every card below passed the rule and renders its contact block from
// the record itself. Sources:
//   SELLERS  — approved sellers with a public storefront (the same
//              public rule /seller/[slug] enforces), live pill while
//              the seller has an active Mux stream. A seller's address
//              is its linked location's address (locations.seller_id).
//   GROOMERS — the platform's grooming locations (locations rows).
//              Locations carry no website field today, so the rule
//              holds them until one is on the record.
//   VETS     — clinical.vet_referrals, the referral directory (the
//              customer telemedicine directory reads the same table).
//              Referral listings run on the CLAIM model (Sunny's
//              vet-acquisition ruling): a practice lists on the
//              contact facts the record itself carries (name, phone,
//              website, full address) — the table stores no email
//              column, so the email leg of the partner rule does not
//              apply here — and the card leads to the practice's
//              profile page, where the practice claims its listing
//              into onboarding (claimed_at stamps when the claim
//              completes). Contact with an unclaimed practice is the
//              printed phone/website from its own record.
// Every read is fail-soft: a failed read empties its kind, never the
// page.
// ---------------------------------------------------------------------------

/** The card contact block, built only from a COMPLETE record. (Email
 * is nullable on referral records — the claim model has no email leg;
 * an absent email stays an empty string and the view omits the mailto.) */
function cardContact(contact: PartnerContact): DirectoryContact {
  return {
    email: (contact.email ?? "").trim(),
    website: String(contact.website).trim(),
    phone: String(contact.phone).trim(),
    address: formatPartnerAddress(contact.address ?? {}),
  }
}

// BUILD-ZERO (owner doctrine, 2026-10-23): every card on this page is a
// database read (pgQuery against sellers, locations, vet_referrals) —
// a page whose render path reads the DB must not sit in the build's
// static-generation set: in a build environment without the production
// database the fail-soft reads would export an EMPTY directory and
// serve it as truth. Renders on demand; the listing rule is evaluated
// against live records on every request.
export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Partner Directory | All About Pawz",
  description:
    "Discover the All About Pawz community — independent seller shops, grooming locations, and veterinary partners. Search by name, service, specialty, or location.",
  alternates: { canonical: `${SITE_URL}/partners/directory` },
}

async function sellerCards(): Promise<DirectoryCard[]> {
  const tenant = TENANT_ID()
  const [sellers, liveRows, houseRating, houseCover] = await Promise.all([
    pgQuery<{
      id: string
      display_name: string
      slug: string
      seller_type: string | null
      email: string | null
      phone: string | null
      website: string | null
      street: string | null
      city: string | null
      state: string | null
      zip: string | null
    }>(
      `SELECT s.id::text AS id, s.display_name, s.slug, s.seller_type,
              s.email, s.phone, s.website,
              la.street, la.city, la.state, la.zip
         FROM public.sellers s
         LEFT JOIN LATERAL (
           SELECT COALESCE(NULLIF(TRIM(address_line1), ''), NULLIF(TRIM(address), '')) AS street,
                  city, state,
                  COALESCE(NULLIF(TRIM(zip), ''), NULLIF(TRIM(postal_code), '')) AS zip
             FROM public.locations
            WHERE seller_id = s.id
            ORDER BY created_at ASC
            LIMIT 1
         ) la ON true
        WHERE s.tenant_id = $1 AND s.status = 'approved' AND COALESCE(s.slug, '') <> ''
        ORDER BY (s.seller_type = 'first_party') DESC, s.display_name ASC`,
      [tenant],
    ),
    pgQuery<{ seller_id: string }>(
      `SELECT DISTINCT seller_id::text AS seller_id
         FROM public.seller_live_streams
        WHERE tenant_id = $1 AND status = 'active' AND mux_playback_id IS NOT NULL`,
      [tenant],
    ),
    // The house shop's rating — reviews on its own product line
    // (commerce_products, the product_reviews id space).
    pgQuery<{ avg: number | null; n: number }>(
      `SELECT avg(rr.rating) AS avg, count(*)::int AS n
         FROM public.product_reviews rr
         JOIN public.commerce_products cp ON cp.id::text = rr."productId"
        WHERE rr.visible = true AND cp.tenant_id = $1 AND cp.visible = true AND cp.is_hidden = false`,
      [tenant],
    ),
    pgQuery<{ url: string }>(
      `SELECT m.url
         FROM public.commerce_catalog_items ci
         JOIN public.commerce_product_media m ON m.catalog_item_id = ci.id
        WHERE ci.tenant_id = $1 AND ci.active = true
          AND ci.metadata->>'slug' IS NOT NULL AND ci.metadata->>'slug' <> ''
        ORDER BY ci.is_best_seller DESC, m.is_primary DESC, m.sort_order ASC
        LIMIT 1`,
      [tenant],
    ),
  ])
  const liveSet = new Set(liveRows.map((r) => r.seller_id))
  const hr = houseRating[0]

  const cards: DirectoryCard[] = []
  for (const s of sellers) {
    // The listing rule: complete contact data on the record, or the
    // seller does not appear in the directory.
    const contact: PartnerContact = {
      email: s.email,
      website: s.website,
      phone: s.phone,
      address: { street: s.street, city: s.city, state: s.state, zip: s.zip },
    }
    if (!isPartnerContactComplete(contact)) continue
    const isHouse = s.seller_type === "first_party"
    const storefront = await loadSellerStorefront(s.slug)
    const brands = storefront?.storefront?.brands ?? []
    const cover = isHouse
      ? (houseCover[0]?.url ?? storefront?.storefront?.products[0]?.image ?? null)
      : (storefront?.storefront?.products[0]?.image ?? null)
    cards.push({
      id: `seller-${s.slug}`,
      kind: "seller",
      name: String(s.display_name ?? s.slug),
      sub: isHouse
        ? "The house shop · Memphis, TN"
        : `${s.seller_type ? (SELLER_TYPE_LABELS[s.seller_type] ?? "Marketplace seller") : "Marketplace seller"} · Seller shop`,
      city: isHouse ? "Memphis TN" : "",
      desc: isHouse
        ? "The All About Pawz house shop — the platform catalog sold by the Pawz team itself, plus the salon's own signature product line."
        : `${s.seller_type ? (SELLER_TYPE_LABELS[s.seller_type] ?? "Marketplace seller") : "Marketplace seller"} selling on All About Pawz. Browse the shop for its full product range, live sales, and reviews.`,
      tags: brands.slice(0, 3).map((b) => b.name),
      pill: isHouse ? "The house shop" : "Seller shop",
      live: liveSet.has(s.id),
      rating: isHouse && hr?.avg != null && Number(hr.n) > 0 ? Math.round(Number(hr.avg) * 10) / 10 : null,
      ratingCount: isHouse ? Number(hr?.n ?? 0) : 0,
      footNote: liveSet.has(s.id) ? "Live now" : "Shop open",
      cta: "View shop ↗",
      href: `/seller/${s.slug}`,
      coverImage: cover,
      verified: true,
      contact: cardContact(contact),
    })
  }
  return cards
}

/** Completed self-serve LEADS grooming partners — the door's packet IS
 *  a directory record (business name, services + rates, service area,
 *  location, phone, website, account email), gated by the same
 *  completeness rule as every other source. Contact with a leads
 *  partner is lead-only: the card carries no raw email/phone block —
 *  its action is the lead form on the partner's directory profile,
 *  and the lead reaches the partner by email. */
async function groomerPartnerCards(): Promise<DirectoryCard[]> {
  const rows = await pgQuery<{
    id: string
    business_name: string
    email: string | null
    phone: string | null
    website: string | null
    mobile: boolean
    services: unknown
    service_area: unknown
    location: unknown
  }>(
    `SELECT id::text AS id, business_name, email, phone, website, mobile,
            services, service_area, location
       FROM public.groomer_self_serve_profiles
      WHERE tenant_id = $1 AND model = 'leads' AND completion_ticket_ref IS NOT NULL
      ORDER BY business_name ASC`,
    [TENANT_ID()],
  ).catch(() => [])
  const cards: DirectoryCard[] = []
  for (const r of rows) {
    const loc = (r.location ?? {}) as { line1?: string; city?: string; state?: string; postalCode?: string }
    const area = (r.service_area ?? {}) as { zips?: string[]; cities?: string[] }
    const services = (Array.isArray(r.services) ? r.services : []) as { name: string; priceDollars?: number | null }[]
    const contact: PartnerContact = {
      email: r.email,
      website: r.website,
      phone: r.phone,
      address: { street: loc.line1, city: loc.city, state: loc.state, zip: loc.postalCode },
    }
    if (!isPartnerContactComplete(contact)) continue
    const zips = (area.zips ?? []).filter(Boolean)
    const cityLabel = [loc.city, loc.state].filter(Boolean).join(", ")
    const serviceNames = services.map((s) => s.name).filter(Boolean)
    cards.push({
      id: `groomer-partner-${r.id}`,
      kind: "groomer" as const,
      name: String(r.business_name),
      sub: `Grooming partner${cityLabel ? ` · ${cityLabel}` : ""}`,
      city: `${[loc.city, loc.state].filter(Boolean).join(" ")}${zips.length ? ` · serves ${zips.join(" ")}` : ""}`,
      desc: `Independent grooming partner — ${serviceNames.length ? serviceNames.join(", ") : "grooming services"}${r.mobile ? " · mobile grooming available" : ""}. Send a request and the groomer replies by email.`,
      tags: [...serviceNames.slice(0, 3), ...(r.mobile ? ["Mobile grooming"] : [])],
      pill: "Grooming partner",
      live: false,
      rating: null,
      ratingCount: 0,
      footNote: "Lead partner — replies by email",
      cta: "Request this groomer ↗",
      href: `/partners/directory/groomer/${r.id}`,
      coverImage: null,
      verified: true,
      contact: null,
    })
  }
  return cards
}

async function groomerCards(): Promise<DirectoryCard[]> {
  const rows = await pgQuery<{
    name: string
    city: string | null
    state: string | null
    type: string | null
    location_type: string | null
    email: string | null
    phone: string | null
    street: string | null
    zip: string | null
  }>(
    `SELECT name, city, state, type, location_type, email, phone,
            COALESCE(NULLIF(TRIM(address_line1), ''), NULLIF(TRIM(address), '')) AS street,
            COALESCE(NULLIF(TRIM(zip), ''), NULLIF(TRIM(postal_code), '')) AS zip
       FROM public.locations
      WHERE tenant_id = $1
      ORDER BY name ASC`,
    [TENANT_ID()],
  )
  const cards: DirectoryCard[] = []
  rows.forEach((r, i) => {
    // The listing rule: locations carry no website field today, so
    // every location is held until its record is complete.
    const contact: PartnerContact = {
      email: r.email,
      website: null,
      phone: r.phone,
      address: { street: r.street, city: r.city, state: r.state, zip: r.zip },
    }
    if (!isPartnerContactComplete(contact)) return
    const cityLabel = [r.city, r.state].filter(Boolean).join(", ")
    const typeLabel = r.type ?? "Grooming location"
    cards.push({
      id: `groomer-${i}-${r.name}`,
      kind: "groomer" as const,
      name: String(r.name),
      sub: `Grooming${cityLabel ? ` · ${cityLabel}` : ""}`,
      city: [r.city, r.state].filter(Boolean).join(" "),
      desc: "An All About Pawz grooming location — baths, haircuts, and coat care from the Pawz grooming team. Book ahead for the services your pet needs.",
      tags: ["Grooming", typeLabel],
      pill: typeLabel,
      live: false,
      rating: null,
      ratingCount: 0,
      footNote: "All About Pawz location",
      cta: "Book a groom ↗",
      href: "/book",
      coverImage: null,
      verified: true,
      contact: cardContact(contact),
    })
  })
  return cards
}

async function vetCards(): Promise<DirectoryCard[]> {
  // clinical.vet_referrals — the referral directory. The SQL prefilter
  // IS the listing rule for this source (claim model, see header):
  // name, phone, website, and a full address on the record itself.
  const rows = await pgQuery<{
    id: string
    practice_name: string
    address_street: string
    address_city: string
    address_state: string
    address_zip: string
    phone: string
    website: string
    specialties_text: string | null
    is_emergency: boolean
    is_24hr: boolean
    claimed_at: string | null
  }>(
    `SELECT id::text AS id, practice_name, address_street, address_city,
            address_state, address_zip, phone, website,
            specialties::text AS specialties_text, is_emergency, is_24hr,
            claimed_at::text AS claimed_at
       FROM clinical.vet_referrals
      WHERE tenant_id = $1 AND is_active = true
        AND COALESCE(TRIM(practice_name), '') <> ''
        AND phone IS NOT NULL AND length(phone) >= 10
        AND COALESCE(TRIM(website), '') <> ''
        AND COALESCE(TRIM(address_street), '') <> ''
        AND COALESCE(TRIM(address_city), '') <> ''
        AND COALESCE(TRIM(address_state), '') <> ''
        AND COALESCE(TRIM(address_zip), '') <> ''
      ORDER BY data_score DESC NULLS LAST, practice_name ASC
      LIMIT 500`,
    [TENANT_ID()],
  )
  const cards: DirectoryCard[] = []
  for (const r of rows) {
    const contact: PartnerContact = {
      email: null, // referral records carry no email — claim model, see header.
      website: r.website,
      phone: r.phone,
      address: {
        street: r.address_street,
        city: r.address_city,
        state: r.address_state,
        zip: r.address_zip,
      },
    }
    const specialties: string[] = (() => {
      const raw = (r.specialties_text ?? "").trim()
      if (!raw) return []
      try {
        const parsed: unknown = JSON.parse(raw)
        if (Array.isArray(parsed)) return parsed.map((x) => String(x)).filter(Boolean)
      } catch {
        /* not JSON — fall through to a comma split */
      }
      return raw.split(",").map((x) => x.trim()).filter(Boolean)
    })()
    const urgent = r.is_emergency || r.is_24hr
    cards.push({
      id: `vet-${r.id}`,
      kind: "vet" as const,
      name: String(r.practice_name),
      sub: `Veterinary practice · ${r.address_city}, ${r.address_state}`,
      city: `${r.address_city} ${r.address_state}`,
      desc: urgent
        ? "Veterinary practice listed in the All About Pawz referral directory, with emergency or 24-hour care."
        : "Veterinary practice listed in the All About Pawz referral directory.",
      tags: [...specialties.slice(0, 3), ...(r.is_24hr ? ["24 hr"] : [])],
      pill: urgent ? "Emergency care" : "Veterinary practice",
      live: false,
      rating: null,
      ratingCount: 0,
      footNote: r.claimed_at ? "Referral directory · Claimed" : "Referral directory",
      cta: r.claimed_at ? "View practice" : "View & claim this listing",
      href: `/partners/directory/vet/${r.id}`,
      coverImage: null,
      verified: Boolean(r.claimed_at),
      contact: cardContact(contact),
    })
  }
  return cards
}

export default async function PartnerDirectoryPage() {
  const [sellers, groomers, groomerPartners, vets] = await Promise.all([
    sellerCards(),
    groomerCards(),
    groomerPartnerCards(),
    vetCards(),
  ])
  const cards = [
    ...sellers.filter((c) => c.live),
    ...sellers.filter((c) => !c.live),
    ...groomers,
    ...groomerPartners,
    ...vets,
  ]
  return <PartnerDirectoryView cards={cards} />
}
