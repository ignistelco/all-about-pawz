import type { Metadata } from "next"
import Link from "next/link"
import { DesignChrome } from "@/components/site/design-chrome"
import { BreedCard } from "@/components/learn/breed-library-ui"
import { loadBreedEntries } from "@/lib/pets/breed-library"
import {
  breedGroupOptions,
  filterBreedEntries,
  paginateEntries,
  parseBreedSpeciesSegment,
  temperamentOptions,
  type BreedLibrarySpecies,
} from "@/lib/pets/breed-library-core"
import { SITE_URL } from "@/lib/site-url"

// ---------------------------------------------------------------------------
// /learn/breeds — the public Breed Library index (Pet Education).
// Server-rendered and crawlable: the whole catalogue (738 profiles)
// loads once (cached in the data service), filters run in memory, and
// every breed card is a real <a href> in the served HTML. Filter state
// is query-string only — never a route — matching the shop's doctrine.
// ---------------------------------------------------------------------------

export const revalidate = 86400

const PER_PAGE = 48

export const metadata: Metadata = {
  title: "Breed Library — Dog & Cat Breed Profiles | All About Pawz",
  description:
    "Search the All About Pawz Breed Library: temperament, life span, size, origin and care facts for hundreds of dog and cat breeds.",
  alternates: { canonical: `${SITE_URL}/learn/breeds` },
  openGraph: {
    title: "Breed Library — Dog & Cat Breed Profiles | All About Pawz",
    description:
      "Search the All About Pawz Breed Library: temperament, life span, size, origin and care facts for hundreds of dog and cat breeds.",
    url: `${SITE_URL}/learn/breeds`,
    type: "website",
  },
}

type SearchParams = { q?: string; species?: string; group?: string; trait?: string; page?: string }

function pageHref(params: SearchParams, page: number): string {
  const sp = new URLSearchParams()
  if (params.q) sp.set("q", params.q)
  if (params.species) sp.set("species", params.species)
  if (params.group) sp.set("group", params.group)
  if (params.trait) sp.set("trait", params.trait)
  if (page > 1) sp.set("page", String(page))
  const qs = sp.toString()
  return qs ? `/learn/breeds?${qs}` : "/learn/breeds"
}

export default async function BreedLibraryIndexPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>
}) {
  const params = await searchParams
  const entries = await loadBreedEntries()
  const species: BreedLibrarySpecies | null = parseBreedSpeciesSegment(params.species)
  const q = (params.q || "").trim()

  // Facets are computed over the species slice, so the group/trait
  // selects only ever offer values that exist for what's being browsed.
  const speciesSlice = species ? entries.filter((e) => e.species === species) : entries
  const groups = breedGroupOptions(speciesSlice)
  const traits = temperamentOptions(speciesSlice)
  const group = groups.some((g) => g.group === params.group) ? (params.group as string) : null
  const trait = traits.some((t) => t.trait === params.trait) ? (params.trait as string) : null

  const filtered = filterBreedEntries(entries, { q, species, group, trait }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )
  const paged = paginateEntries(filtered, Number(params.page) || 1, PER_PAGE)
  const hasFilters = Boolean(q || species || group || trait)
  const dogCount = entries.filter((e) => e.species === "dog").length
  const catCount = entries.length - dogCount

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
      { "@type": "ListItem", position: 2, name: "Learn", item: `${SITE_URL}/learn` },
      { "@type": "ListItem", position: 3, name: "Breed Library", item: `${SITE_URL}/learn/breeds` },
    ],
  }

  const tabClass = (active: boolean) =>
    `rounded-full border px-4 py-2 text-[13px] font-bold transition-colors ${
      active
        ? "border-[#126e68] bg-[#126e68] text-white"
        : "border-[#eceef0] bg-white text-[#17191c] hover:border-[#087b72] hover:text-[#087b72]"
    }`

  return (
    <DesignChrome>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }} />
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-8">
        <nav className="flex items-center gap-2 border-b border-[#eceef0] py-3 text-xs text-[#6c726b]" aria-label="Breadcrumb">
          <Link href="/learn" className="font-semibold text-[#17191c] hover:text-[#087b72]">Learn</Link>
          <span aria-hidden="true">/</span>
          <span className="text-[#17191c]">Breed Library</span>
        </nav>

        <header className="max-w-2xl pt-8">
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#087b72]">Pet Education — Breed Library</p>
          <h1 className="mt-3 font-serif text-4xl leading-tight text-[#17191c]">Every breed, in one dictionary.</h1>
          <p className="mt-4 text-[15px] leading-[1.8] text-[#6c726b]">
            {entries.length} breed profiles — {dogCount} dogs and {catCount} cats — with the temperament,
            life span, size, origin and care facts for each. Search by name, narrow by group or temperament,
            and open a breed for its full dictionary entry.
          </p>
        </header>

        <div className="mt-8 flex flex-wrap items-center gap-2">
          <Link href="/learn/breeds" className={tabClass(!species)}>All breeds · {entries.length}</Link>
          <Link href="/learn/breeds?species=dog" className={tabClass(species === "dog")}>Dogs · {dogCount}</Link>
          <Link href="/learn/breeds?species=cat" className={tabClass(species === "cat")}>Cats · {catCount}</Link>
        </div>

        <form method="get" action="/learn/breeds" className="mt-6 grid grid-cols-1 gap-3 rounded-2xl border border-[#eceef0] bg-[#eef2ed] p-4 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_auto]">
          <label className="flex flex-col gap-1 text-[11px] font-bold uppercase tracking-[0.14em] text-[#6c726b]">
            Search by name
            <input
              type="search"
              name="q"
              defaultValue={q}
              placeholder="Labrador, Siamese, Poodle…"
              className="rounded-full border border-[#d8dcd8] bg-white px-4 py-2.5 text-sm font-normal normal-case tracking-normal text-[#17191c]"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] font-bold uppercase tracking-[0.14em] text-[#6c726b]">
            Species
            <select
              name="species"
              defaultValue={species || ""}
              className="rounded-full border border-[#d8dcd8] bg-white px-4 py-2.5 text-sm font-normal normal-case tracking-normal text-[#17191c]"
            >
              <option value="">Dogs &amp; cats</option>
              <option value="dog">Dogs</option>
              <option value="cat">Cats</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11px] font-bold uppercase tracking-[0.14em] text-[#6c726b]">
            Breed group
            <select
              name="group"
              defaultValue={group || ""}
              className="rounded-full border border-[#d8dcd8] bg-white px-4 py-2.5 text-sm font-normal normal-case tracking-normal text-[#17191c]"
            >
              <option value="">Any group</option>
              {groups.map((g) => (
                <option key={g.group} value={g.group}>{g.group} ({g.count})</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11px] font-bold uppercase tracking-[0.14em] text-[#6c726b]">
            Temperament
            <select
              name="trait"
              defaultValue={trait || ""}
              className="rounded-full border border-[#d8dcd8] bg-white px-4 py-2.5 text-sm font-normal normal-case tracking-normal text-[#17191c]"
            >
              <option value="">Any temperament</option>
              {traits.map((t) => (
                <option key={t.trait} value={t.trait}>{t.trait} ({t.count})</option>
              ))}
            </select>
          </label>
          <div className="flex items-end gap-2">
            <button
              type="submit"
              className="rounded-full bg-[#126e68] px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#087b72]"
            >
              Search
            </button>
            {hasFilters && (
              <Link href="/learn/breeds" className="px-2 py-2.5 text-sm font-bold text-[#087b72] hover:text-[#126e68]">
                Clear
              </Link>
            )}
          </div>
        </form>

        <p className="mt-8 text-[13px] font-semibold text-[#6c726b]" role="status">
          {filtered.length === entries.length
            ? `${filtered.length} breeds`
            : `${filtered.length} of ${entries.length} breeds match`}
          {paged.totalPages > 1 ? ` — page ${paged.page} of ${paged.totalPages}` : ""}
        </p>

        {paged.items.length > 0 ? (
          <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {paged.items.map((entry) => (
              <BreedCard key={entry.id} entry={entry} />
            ))}
          </div>
        ) : (
          <div className="mt-4 rounded-2xl border border-[#eceef0] bg-white p-8 text-center">
            <p className="font-serif text-xl text-[#17191c]">No breeds match that combination.</p>
            <p className="mt-2 text-sm text-[#6c726b]">
              Try a shorter name search, or <Link href="/learn/breeds" className="font-bold text-[#087b72]">browse the whole library</Link>.
            </p>
          </div>
        )}

        {paged.totalPages > 1 && (
          <nav className="mt-10 flex flex-wrap items-center justify-center gap-2" aria-label="Breed library pages">
            {paged.page > 1 && (
              <Link href={pageHref(params, paged.page - 1)} className={tabClass(false)}>← Previous</Link>
            )}
            {Array.from({ length: paged.totalPages }, (_, i) => i + 1)
              .filter((p) => p === 1 || p === paged.totalPages || Math.abs(p - paged.page) <= 2)
              .reduce<(number | "…")[]>((acc, p, i, arr) => {
                if (i > 0 && p - (arr[i - 1] as number) > 1) acc.push("…")
                acc.push(p)
                return acc
              }, [])
              .map((p, i) =>
                p === "…" ? (
                  <span key={`gap-${i}`} className="px-1 text-[#6c726b]">…</span>
                ) : (
                  <Link key={p} href={pageHref(params, p)} className={tabClass(p === paged.page)} aria-current={p === paged.page ? "page" : undefined}>
                    {p}
                  </Link>
                ),
              )}
            {paged.page < paged.totalPages && (
              <Link href={pageHref(params, paged.page + 1)} className={tabClass(false)}>Next →</Link>
            )}
          </nav>
        )}
      </div>
    </DesignChrome>
  )
}
