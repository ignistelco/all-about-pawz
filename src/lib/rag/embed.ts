// ---------------------------------------------------------------------------
// Gateway embeddings client (pgvector grounding, owner direction 2026-10-22:
// "build the chunks in pgvector" — extend Pawzsly's context with retrieved
// grounding instead of stacking more tool calls).
//
// The embedding model is ONE config point: RAG_EMBEDDING_MODEL env override,
// defaulting to openai/text-embedding-3-small — the 1536-dimension model the
// lms.ai_rag_chunks / clinical.vet_knowledge_base vector(1536) columns were
// built for. Embeddings go through the same Vercel AI Gateway key the chat
// route already uses; no other provider, no other key.
// ---------------------------------------------------------------------------

export const EMBEDDING_MODEL =
  process.env.RAG_EMBEDDING_MODEL || "openai/text-embedding-3-small"
export const EMBEDDING_DIMENSIONS = 1536

const GATEWAY_KEY = process.env.AI_GATEWAY_API_KEY || ""

/** Embed a batch of texts. Returns one vector per input, or null on any
 *  failure (callers fail open — grounding is an enhancement, never a gate). */
export async function embedTexts(texts: string[]): Promise<number[][] | null> {
  if (!GATEWAY_KEY || texts.length === 0) return null
  try {
    const r = await fetch("https://ai-gateway.vercel.sh/v1/embeddings", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${GATEWAY_KEY}`,
      },
      body: JSON.stringify({ model: EMBEDDING_MODEL, input: texts }),
      signal: AbortSignal.timeout(30_000),
    })
    if (!r.ok) return null
    const data = (await r.json()) as {
      data?: { embedding?: number[]; index?: number }[]
    }
    const rows = data.data ?? []
    if (rows.length !== texts.length) return null
    const out: number[][] = new Array(texts.length)
    for (const row of rows) {
      if (!Array.isArray(row.embedding) || typeof row.index !== "number") return null
      if (row.embedding.length !== EMBEDDING_DIMENSIONS) return null
      out[row.index] = row.embedding
    }
    if (out.some((v) => !v)) return null
    return out
  } catch {
    return null
  }
}

export async function embedText(text: string): Promise<number[] | null> {
  const out = await embedTexts([text])
  return out ? out[0] : null
}
