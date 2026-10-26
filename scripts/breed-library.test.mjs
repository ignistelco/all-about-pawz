// ---------------------------------------------------------------------------
// breed-library.test.mjs — evidence for the public Breed Library's PURE
// core (src/lib/pets/breed-library-core.ts): slug derivation over the
// real catalogue's hard names, the total + deterministic slug
// assignment (every row reachable, duplicates disambiguated), search/
// filter/facets, pagination, related breeds, and the SEO builders.
//
//   node --test scripts/breed-library.test.mjs
//
// Fixtures are shaped like public.breeds rows after shaping
// (BreedEntryData): the names, duplicates and diacritics below are the
// live catalogue's own (two "Caucasian Shepherd Dog" rows, two
// "Chausie" rows, "Braque d'Auvergne", "Alano Español", "Bắc Hà"…).
// ---------------------------------------------------------------------------

import { test } from "node:test"
import assert from "node:assert/strict"

import {
  assignBreedSlugs,
  breedBreadcrumbJsonLd,
  breedCardLine,
  breedDefinedTermJsonLd,
  breedDetailPath,
  breedGroupOptions,
  breedMetaDescription,
  breedPageTitle,
  filterBreedEntries,
  paginateEntries,
  parseBreedSpeciesSegment,
  relatedBreedEntries,
  slugifyBreedName,
  temperamentOptions,
  temperamentTerms,
  truncateText,
} from "../src/lib/pets/breed-library-core.ts"

let seq = 0
function row(partial) {
  seq += 1
  return {
    id: `row-${seq}`,
    externalId: String(seq),
    name: "Unnamed",
    species: "dog",
    temperament: null,
    lifeSpan: null,
    weightImperial: null,
    weightMetric: null,
    heightImperial: null,
    heightMetric: null,
    breedGroup: null,
    origin: null,
    description: null,
    energyLevel: null,
    sheddingLevel: null,
    affectionLevel: null,
    intelligence: null,
    imageUrl: null,
    history: null,
    bredFor: null,
    ...partial,
  }
}

// --- Slug derivation ---------------------------------------------------------

test("slugify: multiword, apostrophes, parentheses, ampersands, periods", () => {
  assert.equal(slugifyBreedName("Labrador Retriever"), "labrador-retriever")
  assert.equal(slugifyBreedName("Braque d'Auvergne"), "braque-dauvergne")
  assert.equal(slugifyBreedName("Cirneco dell'Etna"), "cirneco-delletna")
  assert.equal(slugifyBreedName("Segugio dell'Appennino"), "segugio-dellappennino")
  assert.equal(slugifyBreedName("Poodle (Miniature)"), "poodle-miniature")
  assert.equal(slugifyBreedName("Bull Terrier (Miniature)"), "bull-terrier-miniature")
  assert.equal(slugifyBreedName("English Toy Terrier (Black & Tan)"), "english-toy-terrier-black-tan")
  assert.equal(slugifyBreedName("St. Hubert Jura Hound"), "st-hubert-jura-hound")
})

test("slugify: diacritics fold to base letters", () => {
  assert.equal(slugifyBreedName("Alano Español"), "alano-espanol")
  assert.equal(slugifyBreedName("Anglo-Français de Petite Vénerie"), "anglo-francais-de-petite-venerie")
  assert.equal(slugifyBreedName("Bắc Hà"), "bac-ha")
  assert.equal(slugifyBreedName("Český fousek"), "cesky-fousek")
  assert.equal(slugifyBreedName("Bichon Frisé"), "bichon-frise")
  assert.equal(slugifyBreedName("Šarplaninac"), "sarplaninac")
})

// --- Slug assignment: total, stable, collision-proof ------------------------

test("assignment: same-name duplicates within a species get deterministic suffixes", () => {
  const rows = [
    row({ name: "Caucasian Shepherd Dog", externalId: "269" }),
    row({ name: "Caucasian Shepherd Dog", externalId: "70" }),
    row({ name: "Chausie", species: "cat", externalId: "chau" }),
    row({ name: "Chausie", species: "cat", externalId: "chas" }),
  ]
  const assigned = assignBreedSlugs(rows)
  const byExt = new Map(assigned.map((r) => [r.externalId, r.slug]))
  // External ids sort as strings: "269" before "70", "chas" before "chau".
  assert.equal(byExt.get("269"), "caucasian-shepherd-dog")
  assert.equal(byExt.get("70"), "caucasian-shepherd-dog-2")
  assert.equal(byExt.get("chas"), "chausie")
  assert.equal(byExt.get("chau"), "chausie-2")
  // Deterministic: a shuffled input yields the same mapping.
  const again = assignBreedSlugs([...rows].reverse())
  assert.deepEqual(
    new Map(again.map((r) => [r.externalId, r.slug])),
    byExt,
  )
})

test("assignment: cross-species name twins keep the base slug under their own segment", () => {
  const assigned = assignBreedSlugs([
    row({ name: "Munchkin", species: "cat", externalId: "c1" }),
    row({ name: "Munchkin", species: "dog", externalId: "d1" }),
  ])
  const paths = assigned.map((r) => r.path).sort()
  assert.deepEqual(paths, ["/learn/breeds/cat/munchkin", "/learn/breeds/dog/munchkin"])
})

test("assignment: a suffix can never steal another breed's natural slug", () => {
  const assigned = assignBreedSlugs([
    row({ name: "Foo", externalId: "1" }),
    row({ name: "Foo", externalId: "2" }),
    row({ name: "Foo 2", externalId: "3" }),
  ])
  const slugs = assigned.map((r) => r.slug)
  assert.equal(new Set(slugs).size, 3)
  assert.ok(slugs.includes("foo"))
  assert.ok(slugs.includes("foo-2"))
})

test("coverage: a full-catalogue-shaped fixture — every row reachable by its path", () => {
  // 631 dogs + 107 cats, names generated the way the APIs name breeds,
  // with the live catalogue's collisions and hard names mixed in.
  const rows = []
  for (let i = 0; i < 629; i++) rows.push(row({ name: `Dog Breed ${i + 1}`, species: "dog", externalId: `d${i}` }))
  rows.push(row({ name: "Caucasian Shepherd Dog", species: "dog", externalId: "269" }))
  rows.push(row({ name: "Caucasian Shepherd Dog", species: "dog", externalId: "70" }))
  for (let i = 0; i < 105; i++) rows.push(row({ name: `Cat Breed ${i + 1}`, species: "cat", externalId: `c${i}` }))
  rows.push(row({ name: "Chausie", species: "cat", externalId: "chau" }))
  rows.push(row({ name: "Chausie", species: "cat", externalId: "chas" }))
  rows.push(row({ name: "Braque d'Auvergne", species: "dog", externalId: "x1" }))
  rows.push(row({ name: "Alano Español", species: "dog", externalId: "x2" }))
  const total = rows.length
  assert.equal(total, 631 + 107 + 2) // generator rows + the 2 extra hard-name dogs

  const assigned = assignBreedSlugs(rows)
  assert.equal(assigned.length, total)
  const paths = new Set(assigned.map((r) => r.path))
  assert.equal(paths.size, total) // no two rows share a URL

  // Simulate the detail route's resolution: (species, slug) → the row.
  const byKey = new Map(assigned.map((r) => [`${r.species}:${r.slug}`, r]))
  for (const r of assigned) {
    const hit = byKey.get(`${r.species}:${r.slug}`)
    assert.equal(hit.id, r.id)
    assert.equal(r.path, breedDetailPath(r.species, r.slug))
  }
})

// --- Search / filter / facets -------------------------------------------------

const library = assignBreedSlugs([
  row({ name: "Labrador Retriever", species: "dog", breedGroup: "Sporting", temperament: "Intelligent, Friendly, Outgoing", lifeSpan: "10-12" }),
  row({ name: "Labrador Puppy Mix", species: "dog", breedGroup: "Mixed", temperament: "Friendly, Curious" }),
  row({ name: "Siamese", species: "cat", breedGroup: null, temperament: "Intelligent, Social, Vocal" }),
  row({ name: "German Shepherd", species: "dog", breedGroup: "Herding", temperament: "Intelligent, Loyal, Confident" }),
  row({ name: "Maine Coon", species: "cat", breedGroup: null, temperament: "Gentle, Friendly, Intelligent" }),
])

test("filter: name search is a case-insensitive substring", () => {
  const hits = filterBreedEntries(library, { q: "labrador" })
  assert.deepEqual(hits.map((h) => h.name).sort(), ["Labrador Puppy Mix", "Labrador Retriever"])
  assert.equal(filterBreedEntries(library, { q: "LABRADOR" }).length, 2)
  assert.equal(filterBreedEntries(library, { q: "nonexistent" }).length, 0)
})

test("filter: species, group and trait compose", () => {
  assert.equal(filterBreedEntries(library, { species: "cat" }).length, 2)
  assert.deepEqual(
    filterBreedEntries(library, { group: "Sporting" }).map((h) => h.name),
    ["Labrador Retriever"],
  )
  assert.deepEqual(
    filterBreedEntries(library, { trait: "Intelligent" }).map((h) => h.name).sort(),
    ["German Shepherd", "Labrador Retriever", "Maine Coon", "Siamese"],
  )
  assert.deepEqual(
    filterBreedEntries(library, { species: "dog", trait: "Intelligent" }).map((h) => h.name).sort(),
    ["German Shepherd", "Labrador Retriever"],
  )
  // A trait is a whole temperament term, never a substring of one.
  assert.equal(filterBreedEntries(library, { trait: "Intell" }).length, 0)
})

test("facets: groups as catalogued with counts; traits need two carriers", () => {
  assert.deepEqual(breedGroupOptions(library), [
    { group: "Herding", count: 1 },
    { group: "Mixed", count: 1 },
    { group: "Sporting", count: 1 },
  ])
  const traits = temperamentOptions(library)
  assert.deepEqual(traits[0], { trait: "Intelligent", count: 4 })
  assert.ok(traits.some((t) => t.trait === "Friendly" && t.count === 3))
  assert.ok(!traits.some((t) => t.trait === "Vocal")) // single carrier — not offered
  assert.deepEqual(
    temperamentTerms(library.find((r) => r.name === "Labrador Retriever")),
    ["Intelligent", "Friendly", "Outgoing"],
  )
})

test("pagination: clamps out-of-range pages and slices stably", () => {
  const many = Array.from({ length: 100 }, (_, i) => row({ name: `Breed ${i}` }))
  const p1 = paginateEntries(many, 1, 48)
  assert.equal(p1.items.length, 48)
  assert.equal(p1.totalPages, 3)
  const p9 = paginateEntries(many, 99, 48)
  assert.equal(p9.page, 3)
  assert.equal(p9.items.length, 4)
  assert.equal(paginateEntries([], 5, 48).page, 1)
})

// --- Related ------------------------------------------------------------------

test("related: same species + same group, self excluded; no group → no rail", () => {
  const herd = assignBreedSlugs([
    row({ name: "Border Collie", breedGroup: "Herding" }),
    row({ name: "Australian Shepherd", breedGroup: "Herding" }),
    row({ name: "German Shepherd", breedGroup: "Herding" }),
    row({ name: "Siamese", species: "cat", breedGroup: null }),
  ])
  const bc = herd.find((r) => r.name === "Border Collie")
  assert.deepEqual(
    relatedBreedEntries(herd, bc).map((r) => r.name),
    ["Australian Shepherd", "German Shepherd"],
  )
  const siamese = herd.find((r) => r.name === "Siamese")
  assert.deepEqual(relatedBreedEntries(herd, siamese), [])
})

// --- SEO builders ---------------------------------------------------------------

test("metadata: title follows the site pattern; description truncates cleanly", () => {
  const lab = library.find((r) => r.name === "Labrador Retriever")
  assert.equal(
    breedPageTitle(lab),
    "Labrador Retriever — Breed Profile, Temperament, Care | All About Pawz",
  )
  const long = row({
    name: "Wordy",
    description: "A very good breed ".repeat(30).trim(),
  })
  const desc = breedMetaDescription(long)
  assert.ok(desc.length <= 160)
  assert.ok(desc.endsWith("…"))
  assert.ok(!desc.slice(0, -1).endsWith(" "))
  const bare = row({ name: "Bare Bones", species: "cat", lifeSpan: "12-15", origin: "Egypt" })
  assert.ok(breedMetaDescription(bare).startsWith("Bare Bones breed profile"))
  assert.ok(breedMetaDescription(bare).includes("12-15"))
  assert.equal(truncateText("short", 160), "short")
})

test("card line: first temperament terms, else the group, else the species", () => {
  const lab = library.find((r) => r.name === "Labrador Retriever")
  assert.equal(breedCardLine(lab), "Intelligent, Friendly, Outgoing")
  assert.equal(breedCardLine(row({ name: "X", breedGroup: "Toy" })), "Toy group")
  assert.equal(breedCardLine(row({ name: "Y", species: "cat" })), "Cat breed")
})

test("species segment parsing accepts the route vocabulary only", () => {
  assert.equal(parseBreedSpeciesSegment("dog"), "dog")
  assert.equal(parseBreedSpeciesSegment("cat"), "cat")
  assert.equal(parseBreedSpeciesSegment("DOGS"), "dog")
  assert.equal(parseBreedSpeciesSegment("fish"), null)
  assert.equal(parseBreedSpeciesSegment(""), null)
  assert.equal(parseBreedSpeciesSegment(undefined), null)
})

test("JSON-LD: DefinedTerm + BreadcrumbList carry the canonical path", () => {
  const lab = library.find((r) => r.name === "Labrador Retriever")
  const urls = { site: "https://www.aapawz.com", index: "https://www.aapawz.com/learn/breeds" }
  const term = breedDefinedTermJsonLd({ ...lab, imageUrl: "https://img.example/lab.jpg" }, urls)
  assert.equal(term["@type"], "DefinedTerm")
  assert.equal(term.url, "https://www.aapawz.com/learn/breeds/dog/labrador-retriever")
  assert.equal(term.image, "https://img.example/lab.jpg")
  assert.equal(term.inDefinedTermSet.name, "All About Pawz Breed Library")

  const crumbs = breedBreadcrumbJsonLd(lab, { ...urls, speciesIndex: "https://www.aapawz.com/learn/breeds?species=dog" })
  assert.equal(crumbs["@type"], "BreadcrumbList")
  assert.equal(crumbs.itemListElement.length, 5)
  assert.equal(crumbs.itemListElement[4].name, "Labrador Retriever")
  assert.equal(crumbs.itemListElement[3].name, "Dog Breeds")
})
