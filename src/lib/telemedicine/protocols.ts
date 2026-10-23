import type pg from "pg"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"

// ============================================================================
// Telemedicine §9.4 — CLINICAL PROTOCOLS: the clinician-facing browse
// surface over clinical.vet_knowledge_base. Until now the knowledge
// base was an engine input only — the triage engine retrieves from it
// (triage_sessions.retrieved_doc_ids names what it used) — and no
// clinician could read the protocol set the engine grounds on. This
// module is the readable document set: active entries, browsable by
// category / species / search, full text on the detail read.
//
// Authoring/managing the CONTENT is not here: clinical content
// changes are authored acts that ride the knowledge pipeline
// (lib/rag/ingest embeds these rows for retrieval); this surface is
// the care team's window onto what that pipeline holds, read-only
// like the scope-of-practice surface (§1.5) over its own substrate.
// ============================================================================

export interface ProtocolSummary {
  id: string
  title: string
  category: string | null
  species: string[]
  source: string | null
  updatedAt: string
}

export interface ProtocolDocument extends ProtocolSummary {
  content: string
  createdAt: string
}

function summaryRow(r: any): ProtocolSummary {
  return {
    id: r.id,
    title: r.title,
    category: r.category ?? null,
    species: Array.isArray(r.species)
      ? r.species.filter((s: unknown) => typeof s === "string")
      : [],
    source: r.source ?? null,
    updatedAt:
      r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
  }
}

export async function listProtocols(
  client: pg.Client,
  opts: { category?: string | null; q?: string | null } = {},
): Promise<{ protocols: ProtocolSummary[]; categories: string[] }> {
  const params: unknown[] = [MASTER_TENANT()]
  let where = "WHERE tenant_id = $1 AND is_active = true"
  if (opts.category) {
    params.push(opts.category)
    where += ` AND category = $${params.length}`
  }
  if (opts.q) {
    params.push(`%${opts.q}%`)
    where += ` AND (title ILIKE $${params.length} OR content ILIKE $${params.length})`
  }
  const res = await client.query(
    `SELECT id, title, category, species, source, updated_at
       FROM clinical.vet_knowledge_base
       ${where}
      ORDER BY category ASC NULLS LAST, title ASC
      LIMIT 300`,
    params,
  )
  const cats = await client.query(
    `SELECT DISTINCT category FROM clinical.vet_knowledge_base
      WHERE tenant_id = $1 AND is_active = true AND category IS NOT NULL
      ORDER BY category ASC`,
    [MASTER_TENANT()],
  )
  return {
    protocols: res.rows.map(summaryRow),
    categories: cats.rows.map((r: any) => String(r.category)),
  }
}

export async function getProtocol(
  client: pg.Client,
  protocolId: string,
): Promise<ProtocolDocument | null> {
  const res = await client.query(
    `SELECT id, title, content, category, species, source, created_at, updated_at
       FROM clinical.vet_knowledge_base
      WHERE tenant_id = $1 AND id = $2::uuid AND is_active = true
      LIMIT 1`,
    [MASTER_TENANT(), protocolId],
  )
  const r = res.rows[0]
  if (!r) return null
  return {
    ...summaryRow(r),
    content: r.content ?? "",
    createdAt:
      r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  }
}
