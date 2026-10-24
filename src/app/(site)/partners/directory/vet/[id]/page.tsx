import type { Metadata } from "next"
import Link from "next/link"
import { cookies } from "next/headers"
import { pgQuery } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { SITE_URL } from "@/lib/site-url"
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/pawz-auth"
import { SearchHome } from "@/components/site/shop/search-home"
import ClaimPanel from "./ClaimPanel"

// /partners/directory/vet/[id] — a referral practice's public profile
// (clinical.vet_referrals, the Overture-loaded referral directory).
//
// The listing rule is the directory's claim model (Sunny's
// vet-acquisition ruling): the profile renders while the record
// carries the contact facts on its face — name, phone, website, full
// address. The practice's path in is the claim panel: claim the
// listing into veterinarian onboarding (POST /api/directory/claim);
// claimed_at stamps when that application completes. Anything not
// listed serves the search home per the no-404 doctrine.
export const dynamic = "force-dynamic"

type Profile = {
  id: string
  practice_name: string
  address_street: string
  address_city: string
  address_state: string
  address_zip: string
  phone: string
  website: string
  specialties_text: string | null
  hours_summary: string | null
  is_emergency: boolean
  is_24hr: boolean
  claimed_at: string | null
}

async function loadProfile(id: string): Promise<Profile | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const rows = await pgQuery<Profile>(
    `SELECT id::text AS id, practice_name, address_street, address_city,
            address_state, address_zip, phone, website,
            specialties::text AS specialties_text, hours_summary,
            is_emergency, is_24hr, claimed_at::text AS claimed_at
       FROM clinical.vet_referrals
      WHERE tenant_id = $1 AND id = $2::uuid AND is_active = true
        AND COALESCE(TRIM(practice_name), '') <> ''
        AND phone IS NOT NULL AND length(phone) >= 10
        AND COALESCE(TRIM(website), '') <> ''
        AND COALESCE(TRIM(address_street), '') <> ''
        AND COALESCE(TRIM(address_city), '') <> ''
        AND COALESCE(TRIM(address_state), '') <> ''
        AND COALESCE(TRIM(address_zip), '') <> ''
      LIMIT 1`,
    [TENANT_ID(), id],
  ).catch(() => [] as Profile[])
  return rows[0] ?? null
}

function specialtiesOf(raw: string | null): string[] {
  const text = (raw ?? "").trim()
  if (!text) return []
  try {
    const parsed: unknown = JSON.parse(text)
    if (Array.isArray(parsed)) return parsed.map((x) => String(x)).filter(Boolean)
  } catch {
    /* not JSON — fall through to a comma split */
  }
  return text.split(",").map((x) => x.trim()).filter(Boolean)
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  const p = await loadProfile(id)
  if (!p) return { title: "Partner Directory | All About Pawz" }
  return {
    title: `${p.practice_name} — Veterinary Practice | All About Pawz`,
    description: `${p.practice_name}, a veterinary practice in ${p.address_city}, ${p.address_state}, listed in the All About Pawz referral directory.`,
    alternates: { canonical: `${SITE_URL}/partners/directory/vet/${id}` },
  }
}

export default async function VetProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = await loadProfile(id)
  if (!p) return <SearchHome query="veterinary practice" />

  const store = await cookies()
  const payload = verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value)
  const signedIn = Boolean(payload)
  const specialties = specialtiesOf(p.specialties_text)
  const website = /^https?:\/\//i.test(p.website) ? p.website : `https://${p.website}`

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <Link href="/partners/directory" className="text-sm text-muted-foreground underline">
        ← Partner directory
      </Link>
      <h1 className="mt-4 text-3xl font-bold">{p.practice_name}</h1>
      <p className="mt-1 text-muted-foreground">
        Veterinary practice · {p.address_city}, {p.address_state}
        {p.is_emergency ? " · Emergency care" : ""}
        {p.is_24hr ? " · Open 24 hours" : ""}
        {p.claimed_at ? " · Claimed" : ""}
      </p>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Visit</h2>
        <p className="mt-2 text-muted-foreground">
          {p.address_street}
          <br />
          {p.address_city}, {p.address_state} {p.address_zip}
        </p>
        <p className="mt-2">
          <a className="underline" href={`tel:${p.phone.replace(/[^+\d]/g, "")}`}>
            {p.phone}
          </a>
          {" · "}
          <a className="underline" href={website} target="_blank" rel="noreferrer">
            {p.website.replace(/^https?:\/\//i, "").replace(/\/$/, "")}
          </a>
        </p>
        {p.hours_summary && <p className="mt-2 text-muted-foreground">{p.hours_summary}</p>}
      </section>

      {specialties.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold">Specialties</h2>
          <p className="mt-2 text-muted-foreground">{specialties.join(" · ")}</p>
        </section>
      )}

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Need a vet now?</h2>
        <p className="mt-2 text-muted-foreground">
          Book a virtual visit with a licensed All About Pawz veterinarian, or
          call this practice directly at the number above for in-person care.
        </p>
        <Link href="/book/vet" className="mt-3 inline-block rounded-md border px-4 py-2 text-sm font-semibold">
          Book a vet visit ↗
        </Link>
      </section>

      <section className="mt-8">
        <ClaimPanel
          referralId={p.id}
          practiceName={p.practice_name}
          claimed={Boolean(p.claimed_at)}
          signedIn={signedIn}
        />
      </section>
    </main>
  )
}
