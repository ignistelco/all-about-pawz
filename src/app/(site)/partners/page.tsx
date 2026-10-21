import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRight, Building2, Pill, ShieldOff, Stethoscope, Scissors, Store } from "lucide-react"
import { SITE_URL } from "@/lib/site-url"
import { pgQuery } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"

export const metadata: Metadata = {
  title: "Partner With Us | All About Pawz",
  description:
    "Veterinarians, grooming salons and franchises, pharmacies, sellers and brands — every way to partner with All About Pawz starts here. Every application lands with our partnerships team as a tracked lead.",
  alternates: { canonical: `${SITE_URL}/partners` },
}

const DOORS = [
  {
    icon: Stethoscope,
    title: "Veterinary Partners",
    body: "Get vet leads by zip code, or join the vet portal to answer pet parents on Pawzsly and run telemedicine sessions.",
    href: "/onboarding?type=veterinarian",
    cta: "Apply as a veterinarian",
  },
  {
    icon: Scissors,
    title: "Grooming Partners & Franchises",
    body: "Independent groomers and salon owners: take bookings through All About Pawz, or open a franchise location on the platform.",
    href: "/onboarding?type=groomer",
    cta: "Apply as a groomer or franchise",
  },
  {
    icon: Pill,
    title: "Pharmacy Partners",
    body: "Licensed pharmacies: fill prescriptions for our customers and telemedicine patients, with a full audit trail.",
    href: "/onboarding?type=pharmacy",
    cta: "Apply as a pharmacy",
  },
  {
    icon: Building2,
    title: "Sellers & Brands",
    body: "Sell on the All About Pawz marketplace. Brand authorization is verified before listings go live.",
    href: "/seller",
    cta: "Start selling",
  },
]

type PublicShop = { displayName: string; slug: string; sellerType: string | null }

/** The seller-shop directory: every APPROVED seller with a public
 *  storefront slug — the same public rule /seller/[slug] enforces.
 *  Fail-soft: a failed read renders the hub without the directory. */
async function loadPublicShops(): Promise<PublicShop[]> {
  try {
    const rows = await pgQuery<{ display_name: string; slug: string; seller_type: string | null }>(
      `SELECT display_name, slug, seller_type
         FROM public.sellers
        WHERE tenant_id = $1 AND status = 'approved' AND COALESCE(slug, '') <> ''
        ORDER BY (seller_type = 'first_party') DESC, display_name ASC`,
      [TENANT_ID()],
    )
    return rows.map((r) => ({
      displayName: String(r.display_name ?? r.slug),
      slug: String(r.slug),
      sellerType: r.seller_type ? String(r.seller_type) : null,
    }))
  } catch {
    return []
  }
}

export default async function PartnersHubPage() {
  const shops = await loadPublicShops()
  return (
    <main className="bg-stone-50">
      <section className="mx-auto w-full max-w-[1100px] px-5 pb-6 pt-14">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-800">Partner programs</p>
        <h1 className="mt-3 text-4xl font-black text-stone-950 sm:text-5xl">Partner with All About Pawz</h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-stone-700">
          Four doors in — pick the one that fits your business. Every application is
          reviewed by our partnerships team and tracked from the moment you submit it.
        </p>
      </section>

      <section className="mx-auto w-full max-w-[1100px] px-5 pb-12">
        <div className="grid gap-5 md:grid-cols-2">
          {DOORS.map((d) => (
            <article key={d.href} className="flex flex-col rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
              <d.icon className="h-8 w-8 text-emerald-800" />
              <h2 className="mt-4 text-xl font-extrabold text-stone-950">{d.title}</h2>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-stone-700">{d.body}</p>
              <Link
                href={d.href}
                className="mt-5 inline-flex items-center gap-2 font-bold text-emerald-800 hover:text-emerald-950"
              >
                {d.cta} <ArrowRight className="h-4 w-4" />
              </Link>
              {d.href === "/onboarding?type=groomer" ? (
                <Link
                  href="/onboarding?type=franchise"
                  className="mt-2 inline-flex items-center gap-2 text-sm font-semibold text-emerald-800 hover:text-emerald-950"
                >
                  Opening a franchise instead? Apply as a franchise <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              ) : null}
            </article>
          ))}
        </div>

        {shops.length > 0 && (
          <section className="mt-10 flex flex-col items-start gap-3 rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:p-7">
            <Store className="h-8 w-8 shrink-0 text-emerald-800" />
            <div className="flex-1">
              <h2 className="text-lg font-extrabold text-stone-950">Find a partner</h2>
              <p className="mt-1 text-sm leading-relaxed text-stone-700">
                Seller shops, grooming locations, and veterinary partners live in the
                Partner Directory — search the community and route straight to each
                partner&apos;s own page.
              </p>
            </div>
            <Link
              href="/partners/directory"
              className="inline-flex items-center gap-2 font-bold text-emerald-800 hover:text-emerald-950"
            >
              Open the Partner Directory <ArrowRight className="h-4 w-4" />
            </Link>
          </section>
        )}

        <div className="mt-8 flex flex-col items-start gap-3 rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:p-7">
          <ShieldOff className="h-8 w-8 shrink-0 text-stone-500" />
          <div className="flex-1">
            <h2 className="text-lg font-extrabold text-stone-950">Manufacturers: brand opt-out</h2>
            <p className="mt-1 text-sm leading-relaxed text-stone-700">
              If you manufacture a brand sold on our marketplace and want it removed, file a
              brand opt-out claim. Claims are recorded, verified, and answered by our team.
            </p>
          </div>
          <Link
            href="/brand-opt-out"
            className="inline-flex items-center gap-2 font-bold text-emerald-800 hover:text-emerald-950"
          >
            File a brand opt-out <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>
    </main>
  )
}
