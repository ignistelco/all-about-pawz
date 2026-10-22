import { createHash } from "node:crypto"
import { pgQuery, pgExec } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { EMBEDDING_MODEL, EMBEDDING_DIMENSIONS, embedTexts } from "./embed"
import { LIBRARY_MANIFEST } from "@/lib/library/generated-manifest"
import { LIBRARY_BODIES_LEGAL } from "@/lib/library/generated-content-legal"
import { LIBRARY_BODIES_HELP } from "@/lib/library/generated-content-help"
import { LIBRARY_BODIES_API } from "@/lib/library/generated-content-api"
import { LIBRARY_BODIES_OPERATIONS } from "@/lib/library/generated-content-operations"

// ---------------------------------------------------------------------------
// pgvector ingestion (owner direction, 2026-10-22: "Build the fucking chunks
// in the PG vector. Write a fucking script.").
//
// Populates lms.ai_rag_documents + lms.ai_rag_chunks — the store that was
// plumbed (pgvector installed, rag_vector_search RPC written) but never
// filled — from the platform's REAL corpora:
//   • products   — every sellable catalog item (name, brand, category,
//                  price, real description), one document per product
//   • library    — the 523-document corpus behind Legal / Help / Partner U /
//                  Developers (LIBRARY_MANIFEST + generated bodies)
//   • vet        — clinical.vet_knowledge_base rows (also embeds that
//                  table's own vector column in the embed pass)
//
// Re-runnable and incremental: each document carries the sha256 of its
// source text; unchanged documents are skipped, changed ones have their
// chunks replaced. Embeddings are a SEPARATE pass (embedPendingChunks) so
// syncing content never waits on the gateway, and re-embedding only ever
// touches chunks whose embedding is still NULL.
// ---------------------------------------------------------------------------

const CHUNK_SIZE = 1200
const CHUNK_OVERLAP = 150

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex")

/** Deterministic uuid for sources that have no uuid of their own. */
function uuidFor(key: string): string {
  const h = sha256(key)
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
}

/** Paragraph-aware splitter: pack paragraphs to ~CHUNK_SIZE, hard-split
 *  over-long paragraphs with overlap. */
export function chunkText(text: string): string[] {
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

type CorpusDoc = {
  documentType: string
  title: string
  sourceId: string
  source: string
  learnerFacing: boolean
  text: string
  metadata: Record<string, unknown>
}

async function syncDocument(doc: CorpusDoc): Promise<"inserted" | "updated" | "skipped"> {
  const tenant = TENANT_ID()
  const fullSha = sha256(doc.text)
  const existing = await pgQuery<{ id: string; content_sha256: string | null }>(
    `SELECT id, content_sha256 FROM lms.ai_rag_documents
      WHERE tenant_id = $1::uuid AND source_id = $2::uuid LIMIT 1`,
    [tenant, doc.sourceId],
  ).catch(() => [] as { id: string; content_sha256: string | null }[])
  if (existing[0]?.content_sha256 === fullSha) return "skipped"

  const chunks = chunkText(doc.text)
  let documentId = existing[0]?.id
  if (documentId) {
    await pgExec(
      `UPDATE lms.ai_rag_documents
          SET title = $2, document_type = $3, total_chunks = $4,
              embedding_model = $5, embedding_dimensions = $6,
              processing_status = 'pending_embedding', content_sha256 = $7,
              metadata = $8::jsonb, learner_facing = $9, updated_at = now()
        WHERE id = $1::uuid`,
      [documentId, doc.title, doc.documentType, chunks.length, EMBEDDING_MODEL, EMBEDDING_DIMENSIONS, fullSha, JSON.stringify({ ...doc.metadata, source: doc.source }), doc.learnerFacing],
    )
    await pgExec(`DELETE FROM lms.ai_rag_chunks WHERE document_id = $1::uuid`, [documentId])
  } else {
    const rows = await pgQuery<{ id: string }>(
      `INSERT INTO lms.ai_rag_documents
         (tenant_id, document_type, title, source_id, total_chunks, chunk_size,
          chunk_overlap, embedding_model, embedding_dimensions,
          processing_status, metadata, safety_flag, learner_facing, content_sha256)
       VALUES ($1::uuid, $2, $3, $4::uuid, $5, $6, $7, $8, $9, 'pending_embedding',
               $10::jsonb, false, $11, $12)
       RETURNING id`,
      [tenant, doc.documentType, doc.title, doc.sourceId, chunks.length, CHUNK_SIZE, CHUNK_OVERLAP, EMBEDDING_MODEL, EMBEDDING_DIMENSIONS, JSON.stringify({ ...doc.metadata, source: doc.source }), doc.learnerFacing, fullSha],
    ).catch(() => [] as { id: string }[])
    documentId = rows[0]?.id
    if (!documentId) return "skipped"
  }

  for (let i = 0; i < chunks.length; i++) {
    const content = chunks[i]
    await pgExec(
      `INSERT INTO lms.ai_rag_chunks
         (tenant_id, document_id, chunk_index, content, content_tokens,
          content_sha256, embedding_model, chunk_metadata)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8::jsonb)`,
      [tenant, documentId, i, content, Math.ceil(content.length / 4), sha256(content), EMBEDDING_MODEL, JSON.stringify({ ...doc.metadata, source: doc.source, title: doc.title })],
    )
  }
  return existing[0] ? "updated" : "inserted"
}

// ------------------------------- corpora -----------------------------------

const BODY_RECORDS: Record<string, Record<string, string>> = {
  legal: LIBRARY_BODIES_LEGAL,
  help: LIBRARY_BODIES_HELP,
  api: LIBRARY_BODIES_API,
  operations: LIBRARY_BODIES_OPERATIONS,
}

const LIBRARY_DOC_TYPES: Record<string, string> = {
  legal: "policy",
  help: "help_article",
  api: "api_docs",
  operations: "operations",
}

export async function syncLibrary(limit = 600): Promise<Record<string, number>> {
  const counts = { inserted: 0, updated: 0, skipped: 0, missing_body: 0 }
  const entries = LIBRARY_MANIFEST.slice(0, limit)
  for (const entry of entries) {
    const body = BODY_RECORDS[entry.domain]?.[entry.slug]
    if (!body) { counts.missing_body++; continue }
    const status = await syncDocument({
      documentType: LIBRARY_DOC_TYPES[entry.domain] ?? "document",
      title: entry.title,
      sourceId: uuidFor(`library:${entry.domain}:${entry.slug}`),
      source: entry.domain === "legal" ? "policy" : entry.domain === "help" ? "help" : "library",
      learnerFacing: entry.domain === "help" || entry.domain === "legal",
      text: body,
      metadata: {
        slug: entry.slug,
        domain: entry.domain,
        section: entry.sectionTitle,
        audience: entry.audience,
        source_sha256: entry.sha256,
      },
    })
    counts[status]++
  }
  return counts
}

export async function syncProducts(limit = 20000): Promise<Record<string, number>> {
  const counts = { inserted: 0, updated: 0, skipped: 0 }
  const rows = await pgQuery<{
    id: string
    slug: string
    name: string
    brand: string | null
    description: string | null
    short_description: string | null
    price: string | number
    category_name: string | null
  }>(
    `WITH items AS (
       SELECT ci.id, ci.metadata->>'slug' AS slug, ci.name, ci.brand,
              ci.description, ci.short_description,
              COALESCE(cp.price, es.unit_price) AS price,
              ROW_NUMBER() OVER (PARTITION BY ci.metadata->>'slug'
                ORDER BY COALESCE(cp.price, es.unit_price) ASC NULLS LAST, ci.created_at DESC) AS rn
         FROM commerce_catalog_items ci
         JOIN erp_product_skus es ON es.id = ci.sku_id
         JOIN erp_products ep ON ep.id = es.product_id
         LEFT JOIN commerce_prices cp ON cp.catalog_item_id = ci.id
           AND cp.price_list_id = (SELECT id FROM commerce_price_lists WHERE tenant_id = ci.tenant_id AND code = 'RETAIL' AND active LIMIT 1)
           AND (cp.valid_to IS NULL OR cp.valid_to >= now())
        WHERE ci.tenant_id = $1::uuid AND ci.active = true AND ci.sellable = true
          AND ci.ecommerce_enabled = true
          AND COALESCE(ci.metadata->>'slug', '') <> ''
          AND COALESCE(cp.price, es.unit_price) > 0
     )
     SELECT i.id, i.slug, i.name, i.brand, i.description, i.short_description, i.price,
            (SELECT COALESCE(n.display_name, n.name)
               FROM erp_product_skus es2
               JOIN product_taxonomy_nodes ptn ON ptn.product_id = es2.product_id AND ptn.is_primary
               JOIN taxonomy_nodes n ON n.id = ptn.taxonomy_node_id
              WHERE es2.id = (SELECT sku_id FROM commerce_catalog_items WHERE id = i.id)
              LIMIT 1) AS category_name
       FROM items i WHERE i.rn = 1 ORDER BY i.name LIMIT $2`,
    [TENANT_ID(), limit],
  ).catch(() => [] as never[])
  for (const r of rows) {
    const desc = (r.description || r.short_description || "").trim()
    const text = [
      r.name,
      r.brand ? `Brand: ${r.brand}.` : "",
      r.category_name ? `Category: ${r.category_name}.` : "",
      `Price: $${Number(r.price).toFixed(2)}.`,
      desc,
      `Product page: /products/${r.slug}`,
    ].filter(Boolean).join("\n")
    const status = await syncDocument({
      documentType: "product",
      title: r.name,
      sourceId: r.id,
      source: "product",
      learnerFacing: true,
      text,
      metadata: { slug: r.slug, category: r.category_name },
    })
    counts[status]++
  }
  return counts
}

export async function syncVet(): Promise<Record<string, number>> {
  const counts = { inserted: 0, updated: 0, skipped: 0 }
  const rows = await pgQuery<{
    id: string
    title: string
    content: string
    category: string | null
    species: string[] | null
    source: string | null
  }>(
    `SELECT id, title, content, category, species, source
       FROM clinical.vet_knowledge_base WHERE is_active = true`,
  ).catch(() => [] as never[])
  for (const r of rows) {
    const status = await syncDocument({
      documentType: "vet_knowledge",
      title: r.title,
      sourceId: r.id,
      source: "vet",
      learnerFacing: true,
      text: `${r.title}\n\n${r.content}`,
      metadata: { category: r.category, species: r.species, origin: r.source },
    })
    counts[status]++
  }
  return counts
}

// ----------------------------- embed pass ----------------------------------

/** Embed up to `limit` chunks whose embedding is still NULL (batched 96 per
 *  gateway call), plus any unembedded clinical.vet_knowledge_base rows.
 *  Returns how many vectors were written. Safe to call repeatedly. */
export async function embedPendingChunks(limit = 480): Promise<{ chunks: number; vetRows: number }> {
  const tenant = TENANT_ID()
  let done = 0
  const pending = await pgQuery<{ id: string; content: string }>(
    `SELECT id, content FROM lms.ai_rag_chunks
      WHERE tenant_id = $1::uuid AND embedding IS NULL
      ORDER BY created_at LIMIT $2`,
    [tenant, limit],
  ).catch(() => [] as { id: string; content: string }[])
  for (let i = 0; i < pending.length; i += 96) {
    const batch = pending.slice(i, i + 96)
    const vectors = await embedTexts(batch.map((b) => b.content))
    if (!vectors) break
    for (let j = 0; j < batch.length; j++) {
      await pgExec(
        `UPDATE lms.ai_rag_chunks SET embedding = $2::vector, embedding_model = $3 WHERE id = $1::uuid`,
        [batch[j].id, `[${vectors[j].join(",")}]`, EMBEDDING_MODEL],
      )
      done++
    }
  }
  if (done > 0) {
    await pgExec(
      `UPDATE lms.ai_rag_documents d SET processing_status = 'embedded', processed_at = now()
        WHERE d.tenant_id = $1::uuid AND d.processing_status = 'pending_embedding'
          AND NOT EXISTS (SELECT 1 FROM lms.ai_rag_chunks c WHERE c.document_id = d.id AND c.embedding IS NULL)`,
      [tenant],
    )
  }

  let vetDone = 0
  const vetPending = await pgQuery<{ id: string; title: string; content: string }>(
    `SELECT id, title, content FROM clinical.vet_knowledge_base
      WHERE is_active = true AND embedding IS NULL LIMIT 96`,
  ).catch(() => [] as { id: string; title: string; content: string }[])
  if (vetPending.length) {
    const vectors = await embedTexts(vetPending.map((v) => `${v.title}\n\n${v.content}`.slice(0, 6000)))
    if (vectors) {
      for (let j = 0; j < vetPending.length; j++) {
        await pgExec(
          `UPDATE clinical.vet_knowledge_base SET embedding = $2::vector WHERE id = $1::uuid`,
          [vetPending[j].id, `[${vectors[j].join(",")}]`],
        )
        vetDone++
      }
    }
  }
  return { chunks: done, vetRows: vetDone }
}

export async function ragStoreCounts(): Promise<{ documents: number; chunks: number; embedded: number }> {
  const rows = await pgQuery<{ documents: string; chunks: string; embedded: string }>(
    `SELECT
       (SELECT COUNT(*) FROM lms.ai_rag_documents WHERE tenant_id = $1::uuid) AS documents,
       (SELECT COUNT(*) FROM lms.ai_rag_chunks WHERE tenant_id = $1::uuid) AS chunks,
       (SELECT COUNT(*) FROM lms.ai_rag_chunks WHERE tenant_id = $1::uuid AND embedding IS NOT NULL) AS embedded`,
    [TENANT_ID()],
  ).catch(() => [] as { documents: string; chunks: string; embedded: string }[])
  const r = rows[0]
  return {
    documents: Number(r?.documents ?? 0),
    chunks: Number(r?.chunks ?? 0),
    embedded: Number(r?.embedded ?? 0),
  }
}
