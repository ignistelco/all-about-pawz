import type { Metadata } from "next"
import Link from "next/link"
import { pgQuery } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { SITE_URL } from "@/lib/site-url"
import { isPartnerContactComplete } from "@/lib/partners/completeness"
import { SearchHome } from "@/components/site/shop/search-home"
import LeadForm from "./LeadForm"

// /partners/directory/groomer/[id] — a self-serve LEADS grooming
// partner's public directory profile: their services + rates and
// service area, with the lead form as the only contact path (the
// partner's email/phone are never printed — lead-only contact).
// The listing rule is the directory's own: the profile renders only
// while the partner's record is complete; anything else serves the
// search home per the no-404 doctrine.
export const dynamic = "force-dynamic"

type Profile = {
  id: string
  business_name: string
  email: string | null
  phone: string | null
  website: string | null
  mobile: boolean
  services: unknown
  service_area: unknown
  location: unknown
}

async function loadProfile(id: string): Promise<Profile | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const rows = await pgQuery<Profile>(
    `SELECT id::text AS id, business_name, email, phone, website, mobile,
            services, service_area, location
       FROM public.groomer_self_serve_profiles
      WHERE tenant_id = $1 AND id = $2::uuid AND model = 'leads'
        AND completion_ticket_ref IS NOT NULL
      LIMIT 1`,
    [TENANT_ID(), id],
  ).catch(() => [] as Profile[])
  const p = rows[0]
  if (!p) return null
  const loc = (p.location ?? {}) as { line1?: string; city?: string; state?: string; postalCode?: string }
  const complete = isPartnerContactComplete({
    email: p.email,
    website: p.website,
    phone: p.phone,
    address: { street: loc.line1, city: loc.city, state: loc.state, zip: loc.postalCode },
  })
  return complete ? p : null
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  const p = await loadProfile(id)
  if (!p) return { title: "Partner Directory | All About Pawz" }
  return {
    title: `${p.business_name} — Grooming Partner | All About Pawz`,
    description: `Request grooming from ${p.business_name} through the All About Pawz partner directory.`,
    alternates: { canonical: `${SITE_URL}/partners/directory/groomer/${id}` },
  }
}

export default async function GroomerProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = await loadProfile(id)
  if (!p) return <SearchHome query="grooming partner" />

  const loc = (p.location ?? {}) as { line1?: string; city?: string; state?: string; postalCode?: string }
  const area = (p.service_area ?? {}) as { zips?: string[]; cities?: string[]; radiusMiles?: number | null }
  const services = (Array.isArray(p.services) ? p.services : []) as {
    name: string
    priceDollars?: number | null
    durationMinutes?: number | null
  }[]
  const cityLabel = [loc.city, loc.state].filter(Boolean).join(", ")

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <Link href="/partners/directory" className="text-sm text-muted-foreground underline">
        ← Partner directory
      </Link>
      <h1 className="mt-4 text-3xl font-bold">{p.business_name}</h1>
      <p className="mt-1 text-muted-foreground">
        Grooming partner{cityLabel ? ` · ${cityLabel}` : ""}{p.mobile ? " · Mobile grooming" : ""}
      </p>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Services & rates</h2>
        <ul className="mt-3 divide-y rounded-xl border">
          {services.map((s, i) => (
            <li key={i} className="flex items-center justify-between px-4 py-3">
              <span>{s.name}</span>
              <span className="text-muted-foreground">
                {s.priceDollars != null ? `$${Number(s.priceDollars).toFixed(0)}` : ""}
                {s.durationMinutes ? ` · ${s.durationMinutes} min` : ""}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Service area</h2>
        <p className="mt-2 text-muted-foreground">
          {[
            (area.cities ?? []).join(", "),
            (area.zips ?? []).length ? `ZIPs ${(area.zips ?? []).join(", ")}` : "",
            area.radiusMiles ? `within ${area.radiusMiles} miles` : "",
          ]
            .filter(Boolean)
            .join(" · ") || cityLabel}
        </p>
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Request this groomer</h2>
        <div className="mt-3">
          <LeadForm profileId={p.id} businessName={p.business_name} services={services.map((s) => s.name)} />
        </div>
      </section>
    </main>
  )
}
