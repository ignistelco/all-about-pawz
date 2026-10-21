import type { Metadata } from "next"
import { pgQuery } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { SELLER_TYPE_LABELS, loadSellerStorefront } from "@/lib/sellers/storefront"
import { SITE_URL } from "@/lib/site-url"
import {
  PartnerDirectoryView,
  type DirectoryCard,
} from "@/components/site/market/PartnerDirectoryView"
import "./partner-directory.css"

// ---------------------------------------------------------------------------
// /partners/directory — the Partner Discovery page, converted from the
// uploaded partner_discovery.html ("Go Live & Discover"). Real data
// only — the reference's demo profiles were illustrative and none of
// them ship:
//   SELLERS  — approved sellers with a public storefront (the same
//              public rule /seller/[slug] enforces), live pill while
//              the seller has an active Mux stream.
//   GROOMERS — the platform's grooming locations (locations rows).
//   VETS     — no public veterinary directory source exists yet
//              (partners are onboarding through /veterinary-partners);
//              the view carries an honest join/book card on the vet
//              tab rather than invented clinics.
// Every read is fail-soft: a failed read empties its kind, never the
// page.
// ---------------------------------------------------------------------------

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Partner Directory | All About Pawz",
  description:
    "Discover the All About Pawz community — independent seller shops, grooming locations, and veterinary partners. Search by name, service, specialty, or location.",
  alternates: { canonical: `${SITE_URL}/partners/directory` },
}

async function sellerCards(): Promise<DirectoryCard[]> {
  try {
    const tenant = TENANT_ID()
    const [sellers, liveRows, houseRating, houseCover] = await Promise.all([
      pgQuery<{ id: string; display_name: string; slug: string; seller_type: string | null }>(
        `SELECT id::text AS id, display_name, slug, seller_type
           FROM public.sellers
          WHERE tenant_id = $1 AND status = 'approved' AND COALESCE(slug, '') <> ''
          ORDER BY (seller_type = 'first_party') DESC, display_name ASC`,
        [tenant],
      ),
      pgQuery<{ seller_id: string }>(
        `SELECT DISTINCT seller_id::text AS seller_id
           FROM public.seller_live_streams
          WHERE tenant_id = $1 AND status = 'active' AND mux_playback_id IS NOT NULL`,
        [tenant],
      ).catch(() => [] as { seller_id: string }[]),
      // The house shop's rating — reviews on its own product line
      // (commerce_products, the product_reviews id space).
      pgQuery<{ avg: number | null; n: number }>(
        `SELECT avg(rr.rating) AS avg, count(*)::int AS n
           FROM public.product_reviews rr
           JOIN public.commerce_products cp ON cp.id::text = rr."productId"
          WHERE rr.visible = true AND cp.tenant_id = $1 AND cp.visible = true AND cp.is_hidden = false`,
        [tenant],
      ).catch(() => [] as { avg: number | null; n: number }[]),
      pgQuery<{ url: string }>(
        `SELECT m.url
           FROM public.commerce_catalog_items ci
           JOIN public.commerce_product_media m ON m.catalog_item_id = ci.id
          WHERE ci.tenant_id = $1 AND ci.active = true
            AND ci.metadata->>'slug' IS NOT NULL AND ci.metadata->>'slug' <> ''
          ORDER BY ci.is_best_seller DESC, m.is_primary DESC, m.sort_order ASC
          LIMIT 1`,
        [tenant],
      ).catch(() => [] as { url: string }[]),
    ])
    const liveSet = new Set(liveRows.map((r) => r.seller_id))
    const hr = houseRating[0]

    const cards: DirectoryCard[] = []
    for (const s of sellers) {
      const isHouse = s.seller_type === "first_party"
      const storefront = await loadSellerStorefront(s.slug).catch(() => null)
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
      })
    }
    return cards
  } catch {
    return []
  }
}

async function groomerCards(): Promise<DirectoryCard[]> {
  try {
    const rows = await pgQuery<{
      name: string
      city: string | null
      state: string | null
      type: string | null
      location_type: string | null
    }>(
      `SELECT name, city, state, type, location_type
         FROM public.locations
        WHERE tenant_id = $1
        ORDER BY name ASC`,
      [TENANT_ID()],
    )
    return rows.map((r, i) => {
      const cityLabel = [r.city, r.state].filter(Boolean).join(", ")
      const typeLabel = r.type ?? "Grooming location"
      return {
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
      }
    })
  } catch {
    return []
  }
}

export default async function PartnerDirectoryPage() {
  const [sellers, groomers] = await Promise.all([sellerCards(), groomerCards()])
  const cards = [
    ...sellers.filter((c) => c.live),
    ...sellers.filter((c) => !c.live),
    ...groomers,
  ]
  return <PartnerDirectoryView cards={cards} />
}
