import { pgQuery } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { embedText } from "./embed"

// ---------------------------------------------------------------------------
// Pawzsly retrieval grounding (owner direction, 2026-10-22): before the model
// answers, embed the visitor's message and pull the closest chunks from the
// pgvector store (lms.ai_rag_chunks via the lms.rag_vector_search RPC —
// products, policies, help docs, vet knowledge ingested by
// src/lib/rag/ingest.ts) into the system prompt as verified facts. This is
// the "extend the context window with retrieved grounding" half of the
// direction; the model then answers in ONE call instead of stacking picker
// and tool round-trips.
//
// FAIL-OPEN BY DESIGN: any failure (no key, no embeddings yet, RPC error,
// timeout) returns null and the chat proceeds exactly as before. Grounding
// must never be the reason Pawzsly is down.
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

/** The grounding block for one visitor message, or null. Hard-capped so a
 *  slow store can never stall the chat: retrieval races a 9s budget. */
export async function getPawzslyGrounding(
  message: string,
  limit = 6,
): Promise<string | null> {
  const q = message.trim()
  if (q.length < 8) return null
  const key = q.toLowerCase().slice(0, 300)
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.block
  let block: string | null = null
  try {
    block = await Promise.race([
      retrieve(q, limit),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 9000)),
    ])
  } catch {
    block = null
  }
  if (cache.size >= CACHE_MAX) cache.clear()
  cache.set(key, { at: Date.now(), block })
  return block
}
