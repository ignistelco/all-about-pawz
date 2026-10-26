// ---------------------------------------------------------------------------
// pawzsly-breed.test.mjs — automated evidence for Pawzsly's breed-library
// grounding core (lib/pawzly/breed-library-core), the pure decisions
// behind the 2026-10-25 fix for the get_breed_info tool that never
// fired (the triage-first chat pipeline suppressed the tool loop, so
// breed questions were answered from model memory):
//
//   node --test scripts/pawzsly-breed.test.mjs
//
//   Matcher: a catalogued breed is grounded only when the message
//     actually NAMES it (contiguous phrase after case/punctuation/
//     plural normalization) — longest name wins, no fuzzy picks, and
//     the returned candidate is the catalogue's own name + species.
//   Fact screen: lifespan/temperament/weight-style questions are
//     breed-fact questions; shopping sentences that merely name a
//     breed are not (they still get grounding injected, but no
//     deterministic answer substitution).
//   Formatter: the library entry as an answer carries the catalogue's
//     figures VERBATIM (the Irish Water Spaniel row: life span 12-14,
//     weight "Male: 55-68; Female: 45-58"), omits fields the record
//     doesn't carry, and keeps enrichment attribution.
// ---------------------------------------------------------------------------

import { test } from "node:test"
import assert from "node:assert/strict"

import {
  matchBreedInText,
  isBreedFactQuestion,
  formatBreedProfileAnswer,
} from "../src/lib/pawzly/breed-library-core.ts"

const CANDIDATES = [
  { name: "Labrador", species: "dog" },
  { name: "Labrador Retriever", species: "dog" },
  { name: "Irish Water Spaniel", species: "dog" },
  { name: "German Shepherd", species: "dog" },
  { name: "Scottish Fold", species: "cat" },
  { name: "Maine Coon", species: "cat" },
]

test("matcher: a named breed matches, with the catalogue's name + species", () => {
  const hit = matchBreedInText("Tell me about the Irish Water Spaniel", CANDIDATES)
  assert.deepEqual(hit, { name: "Irish Water Spaniel", species: "dog" })
})

test("matcher: case and punctuation are forgiven", () => {
  const hit = matchBreedInText("what is a maine coon?", CANDIDATES)
  assert.deepEqual(hit, { name: "Maine Coon", species: "cat" })
})

test("matcher: plurals match their singular catalogue name", () => {
  const hit = matchBreedInText("Are Scottish Folds good with kids?", CANDIDATES)
  assert.deepEqual(hit, { name: "Scottish Fold", species: "cat" })
  const hit2 = matchBreedInText("I love Irish Water Spaniels", CANDIDATES)
  assert.deepEqual(hit2, { name: "Irish Water Spaniel", species: "dog" })
})

test("matcher: the longest named breed wins", () => {
  const hit = matchBreedInText("How long does a Labrador Retriever live?", CANDIDATES)
  assert.deepEqual(hit, { name: "Labrador Retriever", species: "dog" })
})

test("matcher: no breed named → null (never a fuzzy pick)", () => {
  assert.equal(matchBreedInText("What should my dog eat?", CANDIDATES), null)
  assert.equal(matchBreedInText("Tell me about spaniels", CANDIDATES), null)
  assert.equal(matchBreedInText("", CANDIDATES), null)
})

test("fact screen: breed-fact questions are detected", () => {
  assert.equal(isBreedFactQuestion("Tell me about the Irish Water Spaniel"), true)
  assert.equal(isBreedFactQuestion("What is the lifespan of a Maine Coon?"), true)
  assert.equal(isBreedFactQuestion("How long do German Shepherds live?"), true)
  assert.equal(isBreedFactQuestion("How much do they weigh?"), true)
  assert.equal(isBreedFactQuestion("What is a Scottish Fold's temperament?"), true)
})

test("fact screen: shopping / passing mentions are not fact questions", () => {
  assert.equal(isBreedFactQuestion("Best food for my Labrador Retriever?"), false)
  assert.equal(isBreedFactQuestion("I need a leash for my German Shepherd"), false)
  assert.equal(isBreedFactQuestion(""), false)
})

const IWS_PROFILE = {
  name: "Irish Water Spaniel",
  species: "dog",
  temperament: "Alert, Inquisitive, Alive, Clownish, Active, Intelligent",
  lifeSpan: "12-14",
  weightImperial: "Male: 55-68; Female: 45-58",
  heightImperial: "Male: 22-24; Female: 21-23",
  group: "Sporting",
  origin: "Ireland",
  enrichment: null,
}

test("formatter: the library's figures appear verbatim", () => {
  const out = formatBreedProfileAnswer(IWS_PROFILE)
  assert.match(out, /Irish Water Spaniel/)
  assert.match(out, /Life span: 12-14 years\./)
  assert.match(out, /Typical weight: Male: 55-68; Female: 45-58 lb\./)
  assert.match(out, /Temperament: Alert, Inquisitive/)
})

test("formatter: fields the record doesn't carry are omitted, never invented", () => {
  const out = formatBreedProfileAnswer({
    ...IWS_PROFILE,
    lifeSpan: null,
    weightImperial: null,
    heightImperial: null,
    origin: null,
    temperament: null,
  })
  assert.doesNotMatch(out, /Life span:/)
  assert.doesNotMatch(out, /Typical weight:/)
  assert.doesNotMatch(out, /Origin:/)
  assert.match(out, /Irish Water Spaniel/)
})

test("formatter: enrichment care notes keep their source attribution", () => {
  const out = formatBreedProfileAnswer({
    ...IWS_PROFILE,
    temperament: null,
    enrichment: {
      temperament: "Alert, Playful",
      careNotes: "Needs regular ear checks after swimming.",
      source: "The Dog API",
    },
  })
  assert.match(out, /Temperament: Alert, Playful\./)
  assert.match(out, /ear checks after swimming\. \(care notes: The Dog API\)/)
})
