import { pgQuery } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { embedText } from "./embed"
import { searchCorpus } from "@/lib/knowledge/corpus"

// ---------------------------------------------------------------------------
// Pawzsly retrieval grounding (owner direction, 2026-10-22; corpus layer
// added 2026-10-23): before the model answers, retrieve the closest
// passages from the platform's own knowledge and hand them to the model
// as verified facts, extending its context instead of stacking more
// calls. Two layers, in order:
//
//   1. THE IN-APP CORPUS (src/content/corpus/, read via
//      src/lib/knowledge/corpus.ts) — the published books organized by
//      subject domain and animal, generated from Supabase. Deterministic
//      keyword retrieval: no embeddings, no per-call spend, and it works
//      whether or not the vector store was ever filled. This is the
//      primary source.
//   2. THE PGVECTOR STORE (lms.ai_rag_chunks via the lms.rag_vector_search
//      RPC — products, policies, help docs, vet knowledge ingested by
//      src/lib/rag/ingest.ts) — the semantic fallback, consulted when the
//      corpus has nothing for the message. Its embedding pass is a
//      separate owner-funded decision; an empty store simply yields null.
//
// FAIL-OPEN BY DESIGN: any failure (corpus missing, no key, no embeddings
// yet, RPC error, timeout) returns null and the chat proceeds exactly as
// before. Grounding must never be the reason Pawzsly is down.
// ---------------------------------------------------------------------------

type RagRow = {
  content: string
  similarity: number
  section_heading: string | null
  chunk_metadata: Record<string, unknown> | null
}

// Small in-process cache so a repeated question doesn't re-embed (or
// re-query) on every turn of a conversation. Bounded + short-lived.
const cache = new Map<string, { at: number; block: string | null }>()
const CACHE_TTL_MS = 10 * 60 * 1000
const CACHE_MAX = 200

async function retrieve(query: string, limit: number): Promise<string | null> {
  const vec = await embedText(query)
  if (!vec) return null
  const rows = await pgQuery<RagRow>(
    `SELECT content, similarity, section_heading, chunk_metadata
       FROM lms.rag_vector_search($1::uuid, $2::vector, NULL, NULL, NULL, $3::int, $4::float8)`,
    [TENANT_ID(), `[${vec.join(",")}]`, limit, 0.3],
  ).catch(() => [] as RagRow[])
  if (!rows.length) return null
  const facts = rows
    .map((r) => {
      const src = (r.chunk_metadata?.source as string) || "document"
      const head = r.section_heading ? ` (${r.section_heading})` : ""
      return `• [${src}${head}] ${r.content}`
    })
    .join("\n")
  return (
    "Verified information retrieved from All About Pawz's own catalog, policies, help library and veterinary knowledge base. " +
    "Prefer these facts over general knowledge when they bear on the answer; never invent details beyond them:\n" +
    facts
  )
}

/** Layer 1 — the in-app corpus. Synchronous file reads against the
 *  generated manifest + document files; deterministic term-overlap
 *  scoring. Returns the same verified-facts block shape as the vector
 *  layer so the model sees one format regardless of source. */
function corpusGrounding(query: string, limit: number): string | null {
  try {
    const hits = searchCorpus(query, { limit })
    if (!hits.length) return null
    const facts = hits
      .map((h) => {
        const head = h.section ? ` (${h.section})` : ""
        return `• [${h.source}${head}] ${h.text}`
      })
      .join("\n")
    return (
      "Verified information retrieved from All About Pawz's own knowledge corpus — its published policies, help library, seller and veterinary knowledge, and course lessons. " +
      "Prefer these facts over general knowledge when they bear on the answer; never invent details beyond them:\n" +
      facts
    )
  } catch {
    return null
  }
}

/** The grounding block for one visitor message, or null. Corpus first
 *  (deterministic, in-app); the pgvector store is the fallback and is
 *  hard-capped so a slow store can never stall the chat: it races a 9s
 *  budget. */
export async function getPawzslyGrounding(
  message: string,
  limit = 6,
): Promise<string | null> {
  const q = message.trim()
  if (q.length < 8) return null
  const key = q.toLowerCase().slice(0, 300)
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.block
  let block: string | null = corpusGrounding(q, limit)
  if (!block) {
    try {
      block = await Promise.race([
        retrieve(q, limit),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 9000)),
      ])
    } catch {
      block = null
    }
  }
  if (cache.size >= CACHE_MAX) cache.clear()
  cache.set(key, { at: Date.now(), block })
  return block
}
