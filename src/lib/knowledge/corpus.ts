// ---------------------------------------------------------------------------
// Pawzsly knowledge corpus reader (owner design, 2026-10-23).
//
// The corpus lives INSIDE the application at src/content/corpus/ — the
// platform's own published books (Document Center, Seller Document Center,
// Help FAQs, platform policies, the veterinary knowledge base, published
// LMS lessons), organized by subject domain, then by animal, generated
// from Supabase by scripts/corpus/generate-corpus.ts.
//
// Retrieval here is DETERMINISTIC: the manifest indexes every document,
// candidate documents are scored by title/section/keyword match, and their
// pre-chunked passages are scored by query-term overlap — the same
// scoring shape as the tele-triage KB retrieval (scoreKbDocs in
// src/lib/telemedicine/triage-rules.ts: title ×3, category ×2, content
// ×1, threshold 2). No embeddings, no per-call spend. Honest by
// construction: a query that clears no threshold returns nothing, and
// callers fall back (Pawzsly grounding falls back to the pgvector store
// in src/lib/rag/, which fails open to an ungrounded answer).
// ---------------------------------------------------------------------------

import { readFileSync } from "node:fs"
import { join } from "node:path"

export interface CorpusManifestDoc {
  id: string
  slug: string
  title: string
  source: string
  domain: string
  domainTitle: string
  section: string | null
  audience: string | null
  animals: string[]
  keywords: string[]
  paths: string[]
  wordCount: number
  passages: number
}

export interface CorpusManifest {
  generatedAt: string
  version: number
  totals: { documents: number; words: number; passages: number; files: number }
  byDomain: Record<string, { documents: number; words: number; animals: Record<string, number> }>
  byAnimal: Record<string, number>
  bySource: Record<string, number>
  documents: CorpusManifestDoc[]
}

export interface CorpusDocFile extends CorpusManifestDoc {
  body: string
  passagesText: string[]
}

export interface CorpusPassage {
  title: string
  source: string
  domain: string
  domainTitle: string
  section: string | null
  animals: string[]
  text: string
  score: number
}

// ------------------------------ file loading -------------------------------

const CORPUS_REL = join("src", "content", "corpus")

function corpusDir(): string {
  // Standalone output traces the corpus under the app root; dev runs from
  // the repo root. Both resolve through process.cwd().
  return join(process.cwd(), CORPUS_REL)
}

let manifestCache: CorpusManifest | null = null

export function loadCorpusManifest(): CorpusManifest | null {
  if (manifestCache) return manifestCache
  try {
    const raw = readFileSync(join(corpusDir(), "manifest.json"), "utf8")
    manifestCache = JSON.parse(raw) as CorpusManifest
    return manifestCache
  } catch {
    return null
  }
}

const docCache = new Map<string, CorpusDocFile | null>()
const DOC_CACHE_MAX = 300

function loadDocFile(relPath: string): CorpusDocFile | null {
  const hit = docCache.get(relPath)
  if (hit !== undefined) return hit
  let doc: CorpusDocFile | null = null
  try {
    const raw = readFileSync(join(corpusDir(), relPath), "utf8")
    const parsed = JSON.parse(raw)
    doc = { ...parsed, passagesText: Array.isArray(parsed.passages) ? parsed.passages : [] }
  } catch {
    doc = null
  }
  if (docCache.size >= DOC_CACHE_MAX) docCache.clear()
  docCache.set(relPath, doc)
  return doc
}

// ------------------------------- tokenizing --------------------------------

const STOPWORDS = new Set([
  "the", "and", "for", "are", "but", "not", "you", "your", "with", "this",
  "that", "from", "have", "has", "can", "how", "what", "when", "where",
  "which", "who", "why", "does", "did", "will", "would", "should", "could",
  "about", "into", "than", "then", "them", "they", "their", "there",
  "here", "our", "out", "any", "all", "one", "two", "get", "got",
])

export function corpusTerms(text: string): string[] {
  const seen = new Set<string>()
  for (const w of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (w.length >= 3 && !STOPWORDS.has(w)) seen.add(w)
  }
  return [...seen]
}

// --------------------------------- search ----------------------------------

export interface CorpusSearchOptions {
  domain?: string | null
  animal?: string | null
  limit?: number
}

/** Does this document sit in the requested animal bucket? A document with
 *  no animal scope lives in "general"; a tagged document sits in each of
 *  its animals' buckets. */
function inAnimalBucket(doc: CorpusManifestDoc, animal: string): boolean {
  if (animal === "general") return doc.animals.length === 0
  return doc.animals.includes(animal)
}

const DOC_CANDIDATE_CAP = 14
const DOC_SCORE_THRESHOLD = 2

export function searchCorpus(query: string, opts: CorpusSearchOptions = {}): CorpusPassage[] {
  const manifest = loadCorpusManifest()
  if (!manifest) return []
  const terms = corpusTerms(query)
  if (!terms.length) return []
  const limit = Math.max(1, Math.min(opts.limit ?? 6, 20))
  const domain = opts.domain?.trim().toLowerCase() || null
  const animal = opts.animal?.trim().toLowerCase() || null

  // Pass 1 — score documents by title / section / keywords (mirrors
  // scoreKbDocs weights: title ×3, category/section ×2, keyword ×2).
  const scored: { doc: CorpusManifestDoc; score: number }[] = []
  for (const doc of manifest.documents) {
    if (domain && doc.domain !== domain) continue
    if (animal && !inAnimalBucket(doc, animal)) continue
    const title = doc.title.toLowerCase()
    const section = (doc.section ?? "").toLowerCase()
    const keywords = doc.keywords.join(" ").toLowerCase()
    let score = 0
    for (const t of terms) {
      if (title.includes(t)) score += 3
      if (section.includes(t)) score += 2
      if (keywords.includes(t)) score += 2
    }
    if (score >= DOC_SCORE_THRESHOLD) scored.push({ doc, score })
  }
  scored.sort((a, b) => b.score - a.score)

  // Pass 2 — score the pre-chunked passages of the best documents by
  // distinct query-term overlap (content ×1 per term, plus one per repeat
  // occurrence up to a small cap so a passage that returns to the subject
  // outranks one that name-checks it once).
  const passages: CorpusPassage[] = []
  for (const { doc, score: docScore } of scored.slice(0, DOC_CANDIDATE_CAP)) {
    const file = loadDocFile(doc.paths[0])
    if (!file) continue
    for (const text of file.passagesText) {
      const lower = text.toLowerCase()
      let pScore = 0
      for (const t of terms) {
        if (lower.includes(t)) {
          pScore += 1
          const occurrences = lower.split(t).length - 1
          pScore += Math.min(occurrences - 1, 2) * 0.25
        }
      }
      if (pScore < 1) continue
      passages.push({
        title: doc.title,
        source: doc.source,
        domain: doc.domain,
        domainTitle: doc.domainTitle,
        section: doc.section,
        animals: doc.animals,
        text,
        score: Math.round((docScore + pScore) * 100) / 100,
      })
    }
  }
  passages.sort((a, b) => b.score - a.score)
  return passages.slice(0, limit)
}

/** Manifest summary for the API's index view (no query). */
export function corpusSummary(): Omit<CorpusManifest, "documents"> | null {
  const m = loadCorpusManifest()
  if (!m) return null
  const { documents: _documents, ...summary } = m
  return summary
}
