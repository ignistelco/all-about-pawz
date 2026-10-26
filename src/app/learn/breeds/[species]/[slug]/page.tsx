import type { Metadata } from "next"
import Link from "next/link"
import { DesignChrome } from "@/components/site/design-chrome"
import { SearchHome, queryFromSegments } from "@/components/site/shop/search-home"
import { BreedCard, TraitMeter } from "@/components/learn/breed-library-ui"
import { AskPawzslyBreedButton } from "@/components/learn/ask-pawzsly-breed-button"
import { getBreedEntry, loadBreedEntries } from "@/lib/pets/breed-library"
import {
  breedBreadcrumbJsonLd,
  breedDefinedTermJsonLd,
  breedMetaDescription,
  breedPageTitle,
  relatedBreedEntries,
  temperamentTerms,
  type BreedEntry,
} from "@/lib/pets/breed-library-core"
import { SITE_URL } from "@/lib/site-url"

// ---------------------------------------------------------------------------
// /learn/breeds/[species]/[slug] — one breed's dictionary entry.
// ISR like the other education surfaces (render on first visit, cache
// a day; no build-time prerender of the 738-entry catalogue).
//
// An unknown species or slug is NOT a 404 (owner doctrine): the address
// serves the shop search home for the path's own words, in place.
// ---------------------------------------------------------------------------

export const dynamicParams = true
export const revalidate = 86400

export async function generateStaticParams() {
  return []
}

type PageProps = { params: Promise<{ species: string; slug: string }> }

function searchTerms(species: string, slug: string): string {
  return queryFromSegments(["breeds", species, slug])
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { species, slug } = await params
  const entry = await getBreedEntry(species, slug)
  if (!entry) {
    return {
      title: `Search: ${searchTerms(species, slug)} | All About Pawz`,
      robots: { index: false, follow: true },
    }
  }
  const title = breedPageTitle(entry)
  const description = breedMetaDescription(entry)
  const canonical = `${SITE_URL}${entry.path}`
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url: canonical,
      type: "article",
      ...(entry.imageUrl ? { images: [{ url: entry.imageUrl, alt: `${entry.name} — breed photo` }] } : {}),
    },
  }
}

/** A catalogued measurement with its unit, unless the catalogue text
 *  already carries one. Values render as catalogued — never converted
 *  or rounded here. */
function withUnit(raw: string, unit: string): string {
  return raw.toLowerCase().includes(unit.toLowerCase()) ? raw : `${raw} ${unit}`
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-b border-[#eceef0] py-3">
      <dt className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#6c726b]">{label}</dt>
      <dd className="mt-1 text-[15px] font-semibold text-[#17191c]">{value}</dd>
    </div>
  )
}

export default async function BreedDetailPage({ params }: PageProps) {
  const { species, slug } = await params
  const entry = await getBreedEntry(species, slug)
  if (!entry) {
    return (
      <DesignChrome>
        <SearchHome query={searchTerms(species, slug)} />
      </DesignChrome>
    )
  }

  const speciesWord = entry.species === "cat" ? "cat" : "dog"
  const speciesPlural = entry.species === "cat" ? "Cats" : "Dogs"
  const speciesIndex = `${SITE_URL}/learn/breeds?species=${entry.species}`
  const all = await loadBreedEntries()
  const related = relatedBreedEntries(all, entry, 8)
  const terms = temperamentTerms(entry)

  const facts: { label: string; value: string }[] = []
  if (entry.lifeSpan) facts.push({ label: "Life span", value: withUnit(entry.lifeSpan, "years") })
  if (entry.weightImperial || entry.weightMetric) {
    facts.push({
      label: "Weight",
      value: [
        entry.weightImperial ? withUnit(entry.weightImperial, "lb") : null,
        entry.weightMetric ? withUnit(entry.weightMetric, "kg") : null,
      ]
        .filter(Boolean)
        .join(" · "),
    })
  }
  if (entry.heightImperial || entry.heightMetric) {
    facts.push({
      label: "Height",
      value: [
        entry.heightImperial ? withUnit(entry.heightImperial, "in") : null,
        entry.heightMetric ? withUnit(entry.heightMetric, "cm") : null,
      ]
        .filter(Boolean)
        .join(" · "),
    })
  }
  if (entry.breedGroup) facts.push({ label: "Breed group", value: entry.breedGroup })
  if (entry.origin) facts.push({ label: "Origin", value: entry.origin })
  if (entry.bredFor) facts.push({ label: "Bred for", value: entry.bredFor })

  const traits: { label: string; value: number }[] = []
  if (entry.affectionLevel != null) traits.push({ label: "Affection level", value: entry.affectionLevel })
  if (entry.intelligence != null) traits.push({ label: "Intelligence", value: entry.intelligence })
  if (entry.energyLevel != null) traits.push({ label: "Energy level", value: entry.energyLevel })
  if (entry.sheddingLevel != null) traits.push({ label: "Shedding level", value: entry.sheddingLevel })

  const definedTerm = breedDefinedTermJsonLd(entry, { site: SITE_URL, index: `${SITE_URL}/learn/breeds` })
  const breadcrumbs = breedBreadcrumbJsonLd(entry, {
    site: SITE_URL,
    index: `${SITE_URL}/learn/breeds`,
    speciesIndex,
  })

  return (
    <DesignChrome>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(definedTerm) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbs) }} />
      <article className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-8">
        <nav className="flex flex-wrap items-center gap-2 border-b border-[#eceef0] py-3 text-xs text-[#6c726b]" aria-label="Breadcrumb">
          <Link href="/learn" className="font-semibold text-[#17191c] hover:text-[#087b72]">Learn</Link>
          <span aria-hidden="true">/</span>
          <Link href="/learn/breeds" className="font-semibold text-[#17191c] hover:text-[#087b72]">Breed Library</Link>
          <span aria-hidden="true">/</span>
          <Link href={`/learn/breeds?species=${entry.species}`} className="font-semibold text-[#17191c] hover:text-[#087b72]">
            {speciesPlural}
          </Link>
          <span aria-hidden="true">/</span>
          <span className="truncate text-[#17191c]">{entry.name}</span>
        </nav>

        <header className="grid grid-cols-1 gap-8 pt-8 lg:grid-cols-[1.2fr_1fr]">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#087b72]">
              Breed Library — {speciesWord} breed{entry.breedGroup ? ` · ${entry.breedGroup}` : ""}
            </p>
            <h1 className="mt-3 font-serif text-4xl leading-tight text-[#17191c] sm:text-5xl">{entry.name}</h1>
            {entry.temperament && (
              <p className="mt-4 text-[16px] font-semibold leading-relaxed text-[#17191c]">{entry.temperament}</p>
            )}
            {entry.description && (
              <p className="mt-4 text-[15px] leading-[1.85] text-[#6c726b]">{entry.description}</p>
            )}
            <div className="mt-8">
              <AskPawzslyBreedButton breedName={entry.name} />
            </div>
          </div>
          {entry.imageUrl && (
            <figure>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={entry.imageUrl}
                alt={`${entry.name} — ${speciesWord} breed`}
                className="aspect-[4/3] w-full rounded-2xl object-cover"
              />
            </figure>
          )}
        </header>

        <div className="mt-12 grid grid-cols-1 gap-10 lg:grid-cols-2">
          <section aria-label={`${entry.name} facts`}>
            <h2 className="font-serif text-2xl text-[#17191c]">The facts</h2>
            <dl className="mt-2">
              {facts.map((f) => (
                <Fact key={f.label} label={f.label} value={f.value} />
              ))}
            </dl>
            {terms.length > 0 && (
              <div className="mt-6">
                <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#6c726b]">Temperament</h3>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {terms.map((t) => (
                    <li key={t}>
                      <Link
                        href={`/learn/breeds?species=${entry.species}&trait=${encodeURIComponent(t)}`}
                        className="inline-block rounded-full border border-[#eceef0] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#17191c] transition-colors hover:border-[#087b72] hover:text-[#087b72]"
                      >
                        {t}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {traits.length > 0 && (
            <section aria-label={`${entry.name} traits`} className="h-fit rounded-2xl border border-[#eceef0] bg-white p-6">
              <h2 className="font-serif text-2xl text-[#17191c]">Traits</h2>
              <div className="mt-2 divide-y divide-[#eceef0]">
                {traits.map((t) => (
                  <TraitMeter key={t.label} label={t.label} value={t.value} />
                ))}
              </div>
              <p className="mt-3 text-xs leading-relaxed text-[#6c726b]">Rated 1–5 in the breed catalogue.</p>
            </section>
          )}
        </div>

        {entry.history && (
          <section aria-label={`${entry.name} history`} className="mt-12 max-w-3xl">
            <h2 className="font-serif text-2xl text-[#17191c]">History</h2>
            <p className="mt-3 whitespace-pre-line text-[15px] leading-[1.85] text-[#6c726b]">{entry.history}</p>
          </section>
        )}

        <section aria-label="Next steps" className="mt-14 rounded-2xl bg-[#eef2ed] p-6 sm:p-8">
          <h2 className="font-serif text-2xl text-[#17191c]">Living with a {entry.name}</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#6c726b]">
            Shop the {speciesWord} aisle, book grooming and veterinary care, or ask Pawzsly what this breed needs day to day.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              href={`/shop/${entry.species}`}
              className="inline-flex items-center justify-center rounded-full bg-[#126e68] px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-[#087b72]"
            >
              Shop for {speciesPlural.toLowerCase()}
            </Link>
            <Link
              href="/book/appointment"
              className="inline-flex items-center justify-center rounded-full border border-[#126e68] bg-white px-6 py-3 text-sm font-bold text-[#126e68] transition-colors hover:bg-[#126e68] hover:text-white"
            >
              Book grooming
            </Link>
            <Link
              href="/book/vet"
              className="inline-flex items-center justify-center rounded-full border border-[#126e68] bg-white px-6 py-3 text-sm font-bold text-[#126e68] transition-colors hover:bg-[#126e68] hover:text-white"
            >
              Talk to a vet
            </Link>
          </div>
        </section>

        {related.length > 0 && (
          <section aria-label="Related breeds" className="mt-14">
            <h2 className="font-serif text-2xl text-[#17191c]">
              More {entry.breedGroup} breeds
            </h2>
            <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {related.map((r: BreedEntry) => (
                <BreedCard key={r.id} entry={r} />
              ))}
            </div>
          </section>
        )}

        <p className="mt-12 border-t border-[#eceef0] pt-4 text-xs leading-relaxed text-[#6c726b]">
          Breed facts from the All About Pawz breed catalogue, compiled from The Dog API and The Cat API.
          Figures are breed-typical ranges as catalogued, not a promise about any individual animal.
        </p>
      </article>
    </DesignChrome>
  )
}
