// ============================================================================
// Pawzsly knowledge corpus generator (owner design, 2026-10-23).
//
// Reads "the books" out of Supabase — the platform's own published content
// stores — organizes them by SUBJECT DOMAIN, then by ANIMAL, and writes the
// organized corpus INTO the application at src/content/corpus/, where
// Pawzsly reads it back through src/lib/knowledge/corpus.ts (deterministic
// keyword retrieval — no embeddings, no per-call spend; the pgvector store
// in src/lib/rag/ stays the semantic fallback for if/when the owner funds
// the embedding pass).
//
// Sources (published/active rows only — the same rows the live surfaces
// serve):
//   • public.doc_articles          → Document Center (domain from
//                                    doc_sections → doc_domains: api / legal /
//                                    help / operations)
//   • public.seller_doc_articles   → Seller Document Center (domain from
//                                    seller_doc_domains, 18 subjects)
//   • public.faqs                  → Help FAQs (domain: help)
//   • public.policies              → platform policies (domain: legal)
//   • clinical.vet_knowledge_base  → veterinary knowledge (domain:
//                                    veterinary, section = category,
//                                    animals = the row's species[])
//   • lms.lessons                  → published lessons (domain: learning,
//                                    section = course title)
//
// Organization vocabulary comes from the data itself — the domain slugs
// above and the species vocabulary the data carries (canine / feline /
// equine). A document with no animal scope lands in the "general" bucket.
// Animal tagging beyond a source's own species field is conservative: the
// document's own title (or its course title) must name the animal with a
// whole-word match. Nothing is classified from body text.
//
// Output layout (one JSON file per document per animal placement):
//   src/content/corpus/<domain>/<animal>/<slug>.json
//   src/content/corpus/manifest.json   — the index the API parses
//   src/content/corpus/README.md       — what this folder is
//
// Run modes:
//   bun scripts/corpus/generate-corpus.ts
//       Live mode: queries Supabase over the app's own pg env
//       (SUPABASE_TX_POOLER || SUPABASE_SESSION_POOLER ||
//        SUPABASE_DIRECT_CONNECTION — same names as src/lib/pg.ts).
//   bun scripts/corpus/generate-corpus.ts --snapshot <dir>
//       Offline mode: reads row snapshots (the exact JSON arrays the
//       source queries return) from <dir>: doc_articles.json,
//       seller_doc_articles.json, faqs.json, policies.json,
//       vet_knowledge_base.json, lessons.json. Identical organization
//       and emission; only the transport differs. Used where direct pg
//       is unreachable and rows were exported through the Management API.
//
// Re-running is safe: the output folder is rebuilt from scratch each run,
// and every document carries the sha256 of its body so drift is visible
// in git.
// ============================================================================

import { createHash } from "node:crypto"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const CORPUS_DIR = join(HERE, "..", "..", "src", "content", "corpus")

// ------------------------------- source SQL --------------------------------
// Single source of truth for both run modes (snapshot exports run these
// exact queries through the Management API).

const SQL = {
  docArticles: `
    SELECT a.id, a.number, a.title, a.slug, a.audience_slug, a.content_type,
           a.body, a.keywords,
           s.title AS section_title, s.slug AS section_slug,
           d.slug AS domain_slug, d.title AS domain_title
      FROM public.doc_articles a
      JOIN public.doc_sections s ON s.id = a.section_id
      JOIN public.doc_domains d ON d.id = s.domain_id
     WHERE a.status = 'published'
     ORDER BY d.slug, s.slug, a.number`,
  sellerDocArticles: `
    SELECT a.id, a.title, a.slug, a.body,
           d.slug AS domain_slug, d.name AS domain_title
      FROM public.seller_doc_articles a
      JOIN public.seller_doc_domains d ON d.id = a.domain_id
     WHERE a.status = 'published'
     ORDER BY d.sort_order, a.sort_order`,
  faqs: `
    SELECT id, question, answer, slug
      FROM public.faqs
     WHERE is_published
     ORDER BY display_order`,
  policies: `
    SELECT id, title, body FROM public.policies`,
  vetKnowledgeBase: `
    SELECT id, title, content, category, species, source
      FROM clinical.vet_knowledge_base
     WHERE is_active`,
  lessons: `
    SELECT l.id, l.title, l.slug, l.description, l.content_body, l.lesson_type,
           c.title AS course_title, c.slug AS course_slug,
           m.title AS module_title, m.code AS module_code
      FROM lms.lessons l
      JOIN lms.courses c ON c.id = l.course_id
      LEFT JOIN lms.modules m ON m.id = l.module_id
     WHERE l.is_published
     ORDER BY c.title, l.sort_order`,
} as const

type SourceKey = keyof typeof SQL

const SNAPSHOT_FILES: Record<SourceKey, string> = {
  docArticles: "doc_articles.json",
  sellerDocArticles: "seller_doc_articles.json",
  faqs: "faqs.json",
  policies: "policies.json",
  vetKnowledgeBase: "vet_knowledge_base.json",
  lessons: "lessons.json",
}

// ------------------------------ text helpers -------------------------------

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex")

const wordCount = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0)

/** Paragraph-aware splitter — mirrors chunkText in src/lib/rag/ingest.ts
 *  (same 1200/150 shape) so corpus passages and pgvector chunks stay
 *  interchangeable. */
export function chunkText(text: string): string[] {
  const CHUNK_SIZE = 1200
  const CHUNK_OVERLAP = 150
  const clean = text.replace(/\r\n/g, "\n").trim()
  if (!clean) return []
  const paras = clean.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
  const chunks: string[] = []
  let cur = ""
  const push = (s: string) => {
    const t = s.trim()
    if (t) chunks.push(t)
  }
  for (const para of paras) {
    if (para.length > CHUNK_SIZE) {
      if (cur) { push(cur); cur = "" }
      let i = 0
      while (i < para.length) {
        push(para.slice(i, i + CHUNK_SIZE))
        i += CHUNK_SIZE - CHUNK_OVERLAP
      }
      continue
    }
    if (cur && cur.length + para.length + 2 > CHUNK_SIZE) { push(cur); cur = para }
    else cur = cur ? `${cur}\n\n${para}` : para
  }
  if (cur) push(cur)
  return chunks
}

/** Strip markdown dressing for the searchable/readable body copy the corpus
 *  serves: headings keep their text, links keep their label, emphasis and
 *  code fences go. The corpus is grounding text for a model, not a render
 *  target — plain prose is the honest form. */
function toPlainText(md: string): string {
  return md
    .replace(/\r\n/g, "\n")
    .replace(/```[a-z]*\n?/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(\*|_)(.*?)\1/g, "$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*[-*+]\s+/gm, "• ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

// --------------------------- animal vocabulary -----------------------------
// The species vocabulary the platform's own data carries (vet knowledge
// base species[]: canine/feline; course titles add equine). A document is
// tagged only when its source row carries species, or its own title (or
// course title) names the animal with a whole-word match.

const SPECIES_ALIASES: Record<string, string> = {
  canine: "canine", dog: "canine", dogs: "canine",
  puppy: "canine", puppies: "canine",
  feline: "feline", cat: "feline", cats: "feline",
  kitten: "feline", kittens: "feline",
  equine: "equine", horse: "equine", horses: "equine",
}

const TITLE_SPECIES_PATTERNS: { animal: string; re: RegExp }[] = [
  { animal: "canine", re: /\b(dog|dogs|canine|puppy|puppies)\b/i },
  { animal: "feline", re: /\b(cat|cats|feline|felines|kitten|kittens)\b/i },
  { animal: "equine", re: /\b(horse|horses|equine)\b/i },
]

function animalsFromTitle(title: string): string[] {
  const found = new Set<string>()
  for (const { animal, re } of TITLE_SPECIES_PATTERNS) {
    if (re.test(title)) found.add(animal)
  }
  return [...found].sort()
}

function animalsFromSpeciesField(species: unknown): string[] {
  if (!Array.isArray(species)) return []
  const found = new Set<string>()
  for (const s of species) {
    const mapped = SPECIES_ALIASES[String(s).toLowerCase().trim()]
    if (mapped) found.add(mapped)
  }
  return [...found].sort()
}

// ------------------------------ doc assembly -------------------------------

interface CorpusDoc {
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
  body: string
  passages: string[]
  wordCount: number
  sha256: string
}

function keywordsOf(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String).map((s) => s.trim()).filter(Boolean)
  if (typeof raw === "string") {
    const t = raw.trim()
    if (!t) return []
    try {
      const parsed = JSON.parse(t)
      if (Array.isArray(parsed)) return parsed.map(String).map((s) => s.trim()).filter(Boolean)
    } catch { /* not JSON — fall through to comma split */ }
    return t.split(",").map((s) => s.trim()).filter(Boolean)
  }
  return []
}

function makeDoc(partial: Omit<CorpusDoc, "passages" | "wordCount" | "sha256">): CorpusDoc | null {
  const body = toPlainText(partial.body || "")
  if (!body) return null
  const passages = chunkText(body)
  if (!passages.length) return null
  return {
    ...partial,
    body,
    passages,
    wordCount: wordCount(body),
    sha256: sha256(body),
  }
}

function buildDocs(rows: Record<SourceKey, any[]>): { docs: CorpusDoc[]; skipped: Record<string, number> } {
  const docs: CorpusDoc[] = []
  const skipped: Record<string, number> = {}
  const push = (source: string, doc: CorpusDoc | null) => {
    if (doc) docs.push(doc)
    else skipped[source] = (skipped[source] ?? 0) + 1
  }

  for (const r of rows.docArticles) {
    push("document_center", makeDoc({
      id: `doc:${r.id}`,
      slug: r.slug,
      title: r.title,
      source: "document_center",
      domain: r.domain_slug,
      domainTitle: r.domain_title,
      section: r.section_title ?? null,
      audience: r.audience_slug ?? null,
      animals: animalsFromTitle(r.title),
      keywords: keywordsOf(r.keywords),
      body: r.body ?? "",
    }))
  }

  for (const r of rows.sellerDocArticles) {
    push("seller_docs", makeDoc({
      id: `seller-doc:${r.id}`,
      slug: r.slug,
      title: r.title,
      source: "seller_docs",
      domain: r.domain_slug,
      domainTitle: r.domain_title,
      section: null,
      audience: "seller",
      animals: animalsFromTitle(r.title),
      keywords: [],
      body: r.body ?? "",
    }))
  }

  for (const r of rows.faqs) {
    const body = `${r.question}\n\n${r.answer ?? ""}`
    push("faq", makeDoc({
      id: `faq:${r.id}`,
      slug: r.slug || `faq-${String(r.id).slice(0, 8)}`,
      title: r.question,
      source: "faq",
      domain: "help",
      domainTitle: "Help Centers",
      section: "Frequently Asked Questions",
      audience: "everyone",
      animals: animalsFromTitle(r.question),
      keywords: [],
      body,
    }))
  }

  for (const r of rows.policies) {
    push("policy", makeDoc({
      id: `policy:${r.id}`,
      slug: `policy-${String(r.id).slice(0, 8)}`,
      title: r.title,
      source: "policy",
      domain: "legal",
      domainTitle: "Legal Policies",
      section: "Platform Policies",
      audience: "everyone",
      animals: animalsFromTitle(r.title),
      keywords: [],
      body: r.body ?? "",
    }))
  }

  for (const r of rows.vetKnowledgeBase) {
    const animals = [...new Set([
      ...animalsFromSpeciesField(r.species),
      ...animalsFromTitle(r.title),
    ])].sort()
    push("vet_knowledge", makeDoc({
      id: `vet:${r.id}`,
      slug: `vet-${String(r.id).slice(0, 8)}`,
      title: r.title,
      source: "vet_knowledge",
      domain: "veterinary",
      domainTitle: "Veterinary Knowledge",
      section: r.category ?? null,
      audience: "vet",
      animals,
      keywords: r.category ? [r.category] : [],
      body: `${r.title}\n\n${r.content ?? ""}`,
    }))
  }

  for (const r of rows.lessons) {
    const parts = [r.description, r.content_body]
      .map((p: unknown) => (typeof p === "string" ? p.trim() : ""))
      .filter(Boolean)
    const animals = [...new Set([
      ...animalsFromTitle(r.title),
      ...animalsFromTitle(r.course_title ?? ""),
    ])].sort()
    push("lesson", makeDoc({
      id: `lesson:${r.id}`,
      slug: r.slug || `lesson-${String(r.id).slice(0, 8)}`,
      title: r.title,
      source: "lesson",
      domain: "learning",
      domainTitle: "Learning Center",
      section: r.course_title ?? null,
      audience: "learner",
      animals,
      keywords: [r.module_code, r.module_title].filter(Boolean).map(String),
      body: parts.join("\n\n"),
    }))
  }

  return { docs, skipped }
}

// ------------------------------- emission ----------------------------------

const slugifyFile = (s: string) => s.replace(/[^a-z0-9-]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "doc"

async function emit(docs: CorpusDoc[]): Promise<object> {
  await rm(CORPUS_DIR, { recursive: true, force: true })
  await mkdir(CORPUS_DIR, { recursive: true })

  const usedPaths = new Set<string>()
  const manifestDocs: any[] = []
  const byDomain: Record<string, { documents: number; words: number; animals: Record<string, number> }> = {}
  const byAnimal: Record<string, number> = {}
  const bySource: Record<string, number> = {}
  let totalWords = 0
  let totalPassages = 0

  const sorted = [...docs].sort((a, b) =>
    a.domain.localeCompare(b.domain) ||
    a.title.localeCompare(b.title) ||
    a.id.localeCompare(b.id),
  )

  for (const doc of sorted) {
    const placements = doc.animals.length ? doc.animals : ["general"]
    const paths: string[] = []
    for (const animal of placements) {
      let rel = `${doc.domain}/${animal}/${slugifyFile(doc.slug)}.json`
      if (usedPaths.has(rel)) {
        const suffix = slugifyFile(doc.id.split(":")[1]?.slice(0, 8) ?? "x")
        rel = `${doc.domain}/${animal}/${slugifyFile(doc.slug)}--${suffix}.json`
      }
      usedPaths.add(rel)
      paths.push(rel)
      const fileBody = {
        id: doc.id,
        slug: doc.slug,
        title: doc.title,
        source: doc.source,
        domain: doc.domain,
        domainTitle: doc.domainTitle,
        section: doc.section,
        audience: doc.audience,
        animals: doc.animals,
        keywords: doc.keywords,
        body: doc.body,
        passages: doc.passages,
        wordCount: doc.wordCount,
        sha256: doc.sha256,
      }
      const abs = join(CORPUS_DIR, rel)
      await mkdir(dirname(abs), { recursive: true })
      await writeFile(abs, JSON.stringify(fileBody, null, 2) + "\n", "utf8")
    }

    manifestDocs.push({
      id: doc.id,
      slug: doc.slug,
      title: doc.title,
      source: doc.source,
      domain: doc.domain,
      domainTitle: doc.domainTitle,
      section: doc.section,
      audience: doc.audience,
      animals: doc.animals,
      keywords: doc.keywords,
      paths,
      wordCount: doc.wordCount,
      passages: doc.passages.length,
    })

    totalWords += doc.wordCount
    totalPassages += doc.passages.length
    bySource[doc.source] = (bySource[doc.source] ?? 0) + 1
    const d = (byDomain[doc.domain] ??= { documents: 0, words: 0, animals: {} })
    d.documents++
    d.words += doc.wordCount
    for (const animal of placements) {
      d.animals[animal] = (d.animals[animal] ?? 0) + 1
      byAnimal[animal] = (byAnimal[animal] ?? 0) + 1
    }
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    version: 1,
    generator: "scripts/corpus/generate-corpus.ts",
    totals: {
      documents: manifestDocs.length,
      words: totalWords,
      passages: totalPassages,
      files: usedPaths.size,
    },
    byDomain,
    byAnimal,
    bySource,
    documents: manifestDocs,
  }
  await writeFile(join(CORPUS_DIR, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8")

  const readme = `# Pawzsly Knowledge Corpus

Generated by \`scripts/corpus/generate-corpus.ts\` from the platform's own
published Supabase content stores (Document Center, Seller Document Center,
Help FAQs, platform policies, the veterinary knowledge base, and published
LMS lessons). Do not edit by hand — regenerate:

    bun scripts/corpus/generate-corpus.ts            # live pg
    bun scripts/corpus/generate-corpus.ts --snapshot <dir>   # offline rows

Layout: \`<domain>/<animal>/<slug>.json\` — subject domain first (the
source store's own domain slug), then animal (canine / feline / equine /
general). \`manifest.json\` is the index: every document, its placements,
word and passage counts, and per-domain / per-animal totals.

Pawzsly reads this corpus through \`src/lib/knowledge/corpus.ts\`
(exposed at \`GET /api/knowledge/search\`) as its first grounding source;
the pgvector store in \`src/lib/rag/\` remains the fallback.
`
  await writeFile(join(CORPUS_DIR, "README.md"), readme, "utf8")
  return manifest
}

// ------------------------------- transports --------------------------------

async function fetchLive(): Promise<Record<SourceKey, any[]>> {
  const cs =
    process.env.SUPABASE_TX_POOLER ||
    process.env.SUPABASE_SESSION_POOLER ||
    process.env.SUPABASE_DIRECT_CONNECTION ||
    ""
  if (!cs) {
    throw new Error(
      "No pg connection env (SUPABASE_TX_POOLER / SUPABASE_SESSION_POOLER / SUPABASE_DIRECT_CONNECTION). " +
      "Use --snapshot <dir> with exported rows instead.",
    )
  }
  const { Pool } = await import("pg")
  const pool = new Pool({ connectionString: cs.replace(/:5432(?=\/)/, ":6543"), max: 2 })
  try {
    const out = {} as Record<SourceKey, any[]>
    for (const key of Object.keys(SQL) as SourceKey[]) {
      const res = await pool.query(SQL[key])
      out[key] = res.rows
    }
    return out
  } finally {
    await pool.end()
  }
}

async function fetchSnapshot(dir: string): Promise<Record<SourceKey, any[]>> {
  const out = {} as Record<SourceKey, any[]>
  for (const key of Object.keys(SQL) as SourceKey[]) {
    const raw = await readFile(join(dir, SNAPSHOT_FILES[key]), "utf8")
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) throw new Error(`${SNAPSHOT_FILES[key]} is not a JSON array of rows`)
    out[key] = parsed
  }
  return out
}

// ---------------------------------- main -----------------------------------

async function main() {
  const args = process.argv.slice(2)
  const snapIdx = args.indexOf("--snapshot")
  const rows = snapIdx >= 0
    ? await fetchSnapshot(args[snapIdx + 1])
    : await fetchLive()

  const counts = Object.fromEntries(
    Object.entries(rows).map(([k, v]) => [k, v.length]),
  )
  console.log("[corpus] source rows:", counts)

  const { docs, skipped } = buildDocs(rows)
  const manifest: any = await emit(docs)
  console.log("[corpus] skipped (empty body):", skipped)
  console.log("[corpus] totals:", manifest.totals)
  console.log("[corpus] byDomain:", JSON.stringify(manifest.byDomain, null, 2))
  console.log("[corpus] byAnimal:", manifest.byAnimal)
  console.log(`[corpus] wrote ${CORPUS_DIR}`)
}

main().catch((e) => {
  console.error("[corpus] FAILED:", e)
  process.exit(1)
})
