export const dynamic = "force-dynamic"

import Link from "next/link"
import type { Metadata } from "next"
import { ChevronRight } from "lucide-react"
import { PageHeader } from "@/components/site/site-chrome"
import { getResource } from "@/lib/site-data"
import { SITE_URL } from "@/lib/site-url"

// /policies — the policies' OWN home (owner ruling 2026-10-13): policies are
// NOT cataloged in the Help Center; this index lists every published policy
// from the `policies` table and routes onward to /policies/[slug]. Looking
// for guides or how-to help instead? The Help Center is one click away.

type Policy = { id: string; title: string; body?: string; order?: number }

export const metadata: Metadata = {
  title: "Policies | All About Pawz",
  description:
    "Every All About Pawz policy in one place — cancellations, late arrivals, matted coats, vaccinations, refunds, shipping, privacy, and terms.",
  alternates: { canonical: `${SITE_URL}/policies` },
}

// Same slug rule as /policies/[slug] (slug is derived from the title).
const policySlug = (title: string): string =>
  title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")

function excerpt(body?: string): string {
  const first = (body || "").split(/\n+/).map((s) => s.trim()).filter(Boolean)[0] || ""
  return first.length > 160 ? `${first.slice(0, 157)}…` : first
}

export default async function PoliciesIndexPage() {
  const policies = ((await getResource<Policy>("policies")) || [])
    .slice()
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.title.localeCompare(b.title))

  return (
    <>
      <PageHeader n="11" label="POLICIES" />

      {/* Full bleed, white (owner ruling 2026-10-13): edge-to-edge sections,
          no boxed max-width container, nothing wider than the viewport. */}
      <section className="bg-white px-8 py-14 lg:px-12 lg:py-16">
        <p className="eyebrow">HOUSE RULES</p>
        <h1 className="mt-3 font-display text-[42px] leading-[1.08] text-ink lg:text-[54px]">Policies.</h1>
        <p className="mt-5 max-w-2xl text-[13.5px] leading-[1.85] text-ink-soft">
          Every All About Pawz policy in one place — appointments, orders, privacy, and your visit.
          Tap a policy to read the full text.
        </p>
        <p className="mt-4 text-[13px] leading-relaxed text-ink-soft">
          Looking for guides or how-to help instead?{" "}
          <Link href="/docs" className="font-semibold text-ink underline decoration-gold-deep decoration-2 underline-offset-4 hover:text-gold-deep">
            Visit the Help Center
          </Link>
          .
        </p>
      </section>

      <section className="border-t border-gold/20 bg-white px-8 py-12 lg:px-12">
        {policies.length === 0 ? (
          <p className="text-[13.5px] leading-relaxed text-ink-soft">No policies have been published yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {policies.map((p) => (
              <Link
                key={p.id}
                href={`/policies/${policySlug(p.title)}`}
                className="group flex flex-col border border-gold/25 bg-white px-6 py-6 transition-colors hover:border-gold-deep hover:bg-cream/40"
              >
                <p className="text-[15px] font-bold capitalize leading-snug text-ink">{p.title.toLowerCase()}</p>
                {excerpt(p.body) && (
                  <p className="mt-2 line-clamp-3 text-[12px] leading-[1.7] text-ink-soft">{excerpt(p.body)}</p>
                )}
                <span className="mt-4 inline-flex items-center gap-1 text-[11px] font-bold tracking-[0.14em] text-gold-deep">
                  READ THE POLICY
                  <ChevronRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Policies route onward to the Help Center (owner ruling). */}
      <section className="border-t border-gold/20 bg-white px-8 py-12 lg:px-12">
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <p className="eyebrow">HELP CENTER</p>
            <p className="mt-2 max-w-xl text-[12.5px] leading-relaxed text-ink-soft">
              Need help, not a policy? The Help Center has guides, our accessibility information, and how to contact us.
            </p>
          </div>
          <Link href="/docs" className="btn-ghost shrink-0">OPEN HELP CENTER</Link>
        </div>
      </section>
    </>
  )
}
