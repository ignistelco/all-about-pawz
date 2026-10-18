import Link from "next/link"
import type { Metadata } from "next"
import { ChevronRight } from "lucide-react"
import { PageHeader } from "@/components/site/site-chrome"
import { LEGAL_DOCUMENTS } from "@/lib/legal-documents"
import { libraryPolicies, type LibraryDoc } from "@/lib/library/reading"
import { SITE_URL } from "@/lib/site-url"

// /policies — the policies' OWN home (owner ruling 2026-10-13): policies are
// NOT cataloged in the Help Center; this index lists every published policy
// and routes onward to /policies/[slug]. The list is compiled from the
// document library bundle (src/lib/library) — reading is code, never a
// runtime database fetch, so there is no loading state (owner ruling
// 2026-10-18). Looking for guides or how-to help instead? The Help Center
// is one click away.

export const metadata: Metadata = {
  title: "Policies | All About Pawz",
  description:
    "Every All About Pawz policy in one place — the master Terms of Use, the Telemedicine Terms of Service, the Selling Terms of Service, privacy, cancellations, refunds, shipping, and the policy set for every audience.",
  alternates: { canonical: `${SITE_URL}/policies` },
}

/** The three instruments the owner requires kept visibly distinct. */
const INSTRUMENT_TAGS: Record<string, string> = {
  "terms-of-use": "MASTER AGREEMENT — FOR ALL USERS",
  "telemedicine-terms-of-service": "TELEMEDICINE SERVICE",
  "selling-terms-of-service": "SELLER AGREEMENT",
}

/** First readable paragraph of a document body, caption lines skipped. */
function excerpt(body: string): string {
  const lines = body.split("\n").map((s) => s.trim())
  const first = lines.find(
    (s) =>
      s &&
      !s.startsWith("#") &&
      !s.startsWith("**Effective Date:**") &&
      !s.startsWith("**Version:**") &&
      !s.startsWith("**Applies to:**") &&
      s !== "---",
  )
  const clean = (first || "").replace(/\*\*/g, "").replace(/`/g, "")
  return clean.length > 160 ? `${clean.slice(0, 157)}…` : clean
}

interface PolicyCard {
  slug: string
  title: string
  excerpt: string
  tag?: string
}

interface PolicyGroup {
  key: string
  heading: string
  cards: PolicyCard[]
}

function buildGroups(): PolicyGroup[] {
  const groups = new Map<string, PolicyGroup>()
  for (const doc of libraryPolicies()) {
    const key = doc.sectionNumber
    const g = groups.get(key) ?? { key, heading: doc.sectionTitle, cards: [] }
    g.cards.push({
      slug: doc.slug,
      title: doc.title,
      excerpt: excerpt(doc.body),
      tag: INSTRUMENT_TAGS[doc.slug],
    })
    groups.set(key, g)
  }
  // Salon and service house rules that live only in the code registry.
  const librarySlugs = new Set(libraryPolicies().map((d: LibraryDoc) => d.slug))
  const registryOnly = LEGAL_DOCUMENTS.filter((d) => !librarySlugs.has(d.slug))
  if (registryOnly.length) {
    groups.set("salon", {
      key: "salon",
      heading: "Salon & Services",
      cards: registryOnly.map((d) => ({
        slug: d.slug,
        title: d.title,
        excerpt: d.description,
      })),
    })
  }
  return [...groups.values()]
}

export default function PoliciesIndexPage() {
  const groups = buildGroups()
  const total = groups.reduce((n, g) => n + g.cards.length, 0)

  return (
    <>
      <PageHeader n="11" label="POLICIES" />

      {/* Full bleed, white (owner ruling 2026-10-13): edge-to-edge sections,
          no boxed max-width container, nothing wider than the viewport. */}
      <section className="bg-white px-8 py-14 lg:px-12 lg:py-16">
        <p className="eyebrow">HOUSE RULES</p>
        <h1 className="mt-3 font-display text-[42px] leading-[1.08] text-ink lg:text-[54px]">Policies.</h1>
        <p className="mt-5 max-w-2xl text-[13.5px] leading-[1.85] text-ink-soft">
          Every All About Pawz policy in one place — the agreements and policies for all users,
          buyers, sellers, and every service, each a separate instrument. Tap a policy to read the full text.
        </p>
        <p className="mt-4 text-[13px] leading-relaxed text-ink-soft">
          Looking for guides or how-to help instead?{" "}
          <Link href="/docs" className="font-semibold text-ink underline decoration-gold-deep decoration-2 underline-offset-4 hover:text-gold-deep">
            Visit the Help Center
          </Link>
          .
        </p>
      </section>

      {groups.map((group) => (
        <section key={group.key} className="border-t border-gold/20 bg-white px-8 py-12 lg:px-12">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-[26px] leading-tight text-ink">{group.heading}</h2>
            <p className="text-[11px] font-bold tracking-[0.14em] text-ink-soft">
              {group.cards.length} {group.cards.length === 1 ? "POLICY" : "POLICIES"}
            </p>
          </div>
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {group.cards.map((p) => (
              <Link
                key={p.slug}
                href={`/policies/${p.slug}`}
                className="group flex flex-col border border-gold/25 bg-white px-6 py-6 transition-colors hover:border-gold-deep hover:bg-cream/40"
              >
                {p.tag && (
                  <p className="mb-2 text-[10px] font-bold tracking-[0.16em] text-gold-deep">{p.tag}</p>
                )}
                <p className="text-[15px] font-bold leading-snug text-ink">{p.title}</p>
                {p.excerpt && (
                  <p className="mt-2 line-clamp-3 text-[12px] leading-[1.7] text-ink-soft">{p.excerpt}</p>
                )}
                <span className="mt-4 inline-flex items-center gap-1 text-[11px] font-bold tracking-[0.14em] text-gold-deep">
                  READ THE POLICY
                  <ChevronRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            ))}
          </div>
        </section>
      ))}

      {total === 0 && (
        <section className="border-t border-gold/20 bg-white px-8 py-12 lg:px-12">
          <p className="text-[13.5px] leading-relaxed text-ink-soft">No policies have been published yet.</p>
        </section>
      )}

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
