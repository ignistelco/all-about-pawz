import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { pgQuery, pgQueryStrict } from "@/lib/pg"
import { resolveTenantId, adminAuthorIdFromSession } from "@/lib/admin-api"
import { requireAdminApi } from "@/lib/admin/gate"

// ============================================================================
// lib/lms/admin-tables.ts — the pg-backed admin CRUD for the LMS
// authoring chain (courses → modules → lessons → content_blocks, plus
// quizzes, course_versions, pathways, media_assets).
//
// WHY THIS EXISTS: the generic admin helpers (lib/admin-api) ride
// PostgREST, and the lms schema is NOT exposed via PostgREST — every
// /api/admin/lms/* route built on them returns the honest-empty
// {_empty: true, note: "lms schema not exposed via PostgREST"} on
// every call, so the curriculum bench has never read or written a
// row. The learner side was built pg-native from the start (see
// /api/customer/learn/*); this module gives the authoring side the
// same footing, in the response shape the bench already consumes:
//   GET list   -> { data: T[], total }
//   GET single -> { data: T }            (404 when missing)
//   POST       -> { data: T }            (201)
//   PATCH      -> { data: T }
//   DELETE     -> { success: true }
//
// SAFETY SHAPE: the table set is an allowlist; every identifier
// (table, filter column, order column, body key) is validated against
// the live information_schema catalog before it reaches SQL, and
// every value is a bound parameter. Rows are tenant-scoped whenever
// the table carries tenant_id. Auth posture: the read AND write helpers
// enforce requireAdminApi (lib/admin/gate) in code — the layout-level
// gating the family used to rely on is no longer the check.
// ============================================================================

export const LMS_CHAIN_TABLES = {
  courses: { searchCols: ["title", "code"] },
  modules: { searchCols: ["title"] },
  lessons: { searchCols: ["title"] },
  content_blocks: { searchCols: ["title"] },
  quizzes: { searchCols: ["title"] },
  // Quick-check questions: the learner reads (lib/lms/learning-loop
  // loadQuestions) join quiz_questions -> question_bank, but this
  // allowlist never carried either table, so no admin route could
  // write a question. Added for the authoring tool (Crew A) — same
  // generic pg-native CRUD, no new machinery.
  question_bank: { searchCols: ["question_text"] },
  quiz_questions: { searchCols: [] as string[] },
  course_versions: { searchCols: [] as string[] },
  pathways: { searchCols: ["title", "name"] },
  media_assets: { searchCols: ["title"] },
} as const

export type LmsChainTable = keyof typeof LMS_CHAIN_TABLES

const columnCache = new Map<string, Set<string>>()

async function tableColumns(table: LmsChainTable): Promise<Set<string>> {
  const cached = columnCache.get(table)
  if (cached) return cached
  const rows = await pgQuery<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'lms' AND table_name = $1`,
    [table],
  )
  const cols = new Set(rows.map((r) => r.column_name))
  columnCache.set(table, cols)
  return cols
}

// Write-path catalog lookup: a failed lookup must throw into the
// caller's 500, never masquerade as an empty catalog that lets a
// create return 201 for a row that was never inserted.
async function tableColumnsStrict(table: LmsChainTable): Promise<Set<string>> {
  const rows = await pgQueryStrict<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'lms' AND table_name = $1`,
    [table],
  )
  const cols = new Set(rows.map((r) => r.column_name))
  columnCache.set(table, cols)
  return cols
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function parseListParams(req: NextRequest) {
  const sp = req.nextUrl.searchParams
  const limitRaw = parseInt(sp.get("limit") || "100", 10)
  const offsetRaw = parseInt(sp.get("offset") || "0", 10)
  const filters: Record<string, string> = {}
  for (const [k, v] of sp.entries()) {
    if (!["search", "limit", "offset", "order"].includes(k)) filters[k] = v
  }
  return {
    search: sp.get("search") || "",
    limit: Number.isFinite(limitRaw) ? Math.max(1, Math.min(limitRaw, 500)) : 100,
    offset: Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0,
    order: sp.get("order") || "",
    filters,
  }
}

export async function lmsTableList(req: NextRequest, table: LmsChainTable) {
  // Admin gate (same as the write helpers below): the chain list routes
  // were layout-gated only — this helper is their only read path, so the
  // gate here covers the whole family.
  const gate = await requireAdminApi()
  if (gate) return gate
  try {
    const cols = await tableColumns(table)
    if (!cols.size) {
      return NextResponse.json({ data: [], total: 0, _empty: true, note: `lms.${table} not found` })
    }
    const { search, limit, offset, order, filters } = parseListParams(req)
    const params: unknown[] = []
    const clauses: string[] = []
    if (cols.has("tenant_id")) {
      params.push(resolveTenantId(req))
      clauses.push(`tenant_id = $${params.length}`)
    }
    for (const [k, v] of Object.entries(filters)) {
      if (!cols.has(k)) continue
      params.push(v)
      clauses.push(`"${k}"::text = $${params.length}`)
    }
    const searchCols = LMS_CHAIN_TABLES[table].searchCols.filter((c) => cols.has(c))
    if (search && searchCols.length) {
      params.push(`%${search}%`)
      clauses.push(`(${searchCols.map((c) => `"${c}" ILIKE $${params.length}`).join(" OR ")})`)
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""

    let orderSql = ""
    const [orderCol, orderDir] = order.split(".")
    if (orderCol && cols.has(orderCol)) {
      orderSql = `ORDER BY "${orderCol}" ${orderDir === "asc" ? "ASC" : "DESC"}`
    } else if (cols.has("created_at")) {
      orderSql = `ORDER BY created_at DESC`
    } else if (cols.has("sort_order")) {
      orderSql = `ORDER BY sort_order ASC`
    }

    const countRows = await pgQuery<{ n: number }>(
      `SELECT count(*)::int AS n FROM lms."${table}" ${where}`,
      params,
    )
    const rows = await pgQuery<Record<string, unknown>>(
      `SELECT * FROM lms."${table}" ${where} ${orderSql} LIMIT ${limit} OFFSET ${offset}`,
      params,
    )
    return NextResponse.json({ data: rows, total: countRows[0]?.n ?? rows.length })
  } catch (e) {
    console.error(`[admin/lms ${table} list]`, e)
    return NextResponse.json({ error: `list ${table} failed` }, { status: 500 })
  }
}

export async function lmsTableCreate(req: NextRequest, table: LmsChainTable) {
  // Admin gate (same as /api/admin/lms/publish): the chain routes
  // (courses/modules/lessons/content_blocks/quizzes/...) were
  // layout-gated only — this helper is their only write path, so the
  // gate here covers the whole family.
  const gate = await requireAdminApi()
  if (gate) return gate
  try {
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
    }
    const cols = await tableColumnsStrict(table)
    if (!cols.size) {
      return NextResponse.json({ error: `lms.${table} not found` }, { status: 500 })
    }
    const row: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
      if (!cols.has(k)) continue
      if (["id", "tenant_id", "created_at", "updated_at"].includes(k)) continue
      row[k] = v
    }
    if (cols.has("tenant_id")) row.tenant_id = resolveTenantId(req)
    // Same rule as lib/admin-api lmsCreate: an author column that is
    // NOT NULL with no default is filled from the calling admin's
    // session when resolvable; otherwise the insert fails honestly
    // below instead of returning 201 with no persisted row.
    if (cols.has("author_id") && (row.author_id === undefined || row.author_id === null)) {
      const authorId = await adminAuthorIdFromSession(req.headers.get("cookie"))
      if (authorId) row.author_id = authorId
    }
    const keys = Object.keys(row)
    if (!keys.length) {
      return NextResponse.json({ error: "No writable fields in body" }, { status: 400 })
    }
    const rows = await pgQueryStrict<Record<string, unknown>>(
      `INSERT INTO lms."${table}" (${keys.map((k) => `"${k}"`).join(", ")})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")})
       RETURNING *`,
      keys.map((k) => row[k]),
    )
    if (!rows[0]) {
      return NextResponse.json({ error: `create ${table} failed: insert returned no row` }, { status: 500 })
    }
    return NextResponse.json({ data: rows[0] }, { status: 201 })
  } catch (e) {
    console.error(`[admin/lms ${table} create]`, e)
    return NextResponse.json({ error: `create ${table} failed` }, { status: 500 })
  }
}

export async function lmsTableGet(req: NextRequest, table: LmsChainTable, id: string) {
  // Admin gate (same as lmsTableList above): the chain single-row read.
  const gate = await requireAdminApi()
  if (gate) return gate
  try {
    if (!UUID_RE.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 })
    const cols = await tableColumns(table)
    const params: unknown[] = [id]
    let tenantClause = ""
    if (cols.has("tenant_id")) {
      params.push(resolveTenantId(req))
      tenantClause = ` AND tenant_id = $2`
    }
    const rows = await pgQuery<Record<string, unknown>>(
      `SELECT * FROM lms."${table}" WHERE id = $1::uuid${tenantClause} LIMIT 1`,
      params,
    )
    if (!rows[0]) return NextResponse.json({ error: "Not found" }, { status: 404 })
    return NextResponse.json({ data: rows[0] })
  } catch (e) {
    console.error(`[admin/lms ${table} get]`, e)
    return NextResponse.json({ error: `get ${table} failed` }, { status: 500 })
  }
}

export async function lmsTableUpdate(req: NextRequest, table: LmsChainTable, id: string) {
  const gate = await requireAdminApi()
  if (gate) return gate
  try {
    if (!UUID_RE.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 })
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
    }
    const cols = await tableColumnsStrict(table)
    if (!cols.size) {
      return NextResponse.json({ error: `lms.${table} not found` }, { status: 500 })
    }
    const sets: string[] = []
    const params: unknown[] = []
    for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
      if (!cols.has(k)) continue
      if (["id", "tenant_id", "created_at"].includes(k)) continue
      params.push(v)
      sets.push(`"${k}" = $${params.length}`)
    }
    if (cols.has("updated_at")) sets.push(`updated_at = now()`)
    if (!sets.length) {
      return NextResponse.json({ error: "No writable fields in body" }, { status: 400 })
    }
    params.push(id)
    let sql = `UPDATE lms."${table}" SET ${sets.join(", ")} WHERE id = $${params.length}::uuid`
    if (cols.has("tenant_id")) {
      params.push(resolveTenantId(req))
      sql += ` AND tenant_id = $${params.length}`
    }
    sql += ` RETURNING *`
    // Strict: a failed update throws into the 500 below; an empty
    // result here means genuinely no row matched (404 only for that).
    const rows = await pgQueryStrict<Record<string, unknown>>(sql, params)
    if (!rows[0]) return NextResponse.json({ error: "Not found" }, { status: 404 })
    return NextResponse.json({ data: rows[0] })
  } catch (e) {
    console.error(`[admin/lms ${table} update]`, e)
    return NextResponse.json({ error: `update ${table} failed` }, { status: 500 })
  }
}

export async function lmsTableDelete(req: NextRequest, table: LmsChainTable, id: string) {
  const gate = await requireAdminApi()
  if (gate) return gate
  try {
    if (!UUID_RE.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 })
    const cols = await tableColumnsStrict(table)
    if (!cols.size) {
      return NextResponse.json({ error: `lms.${table} not found` }, { status: 500 })
    }
    const params: unknown[] = [id]
    let sql = `DELETE FROM lms."${table}" WHERE id = $1::uuid`
    if (cols.has("tenant_id")) {
      params.push(resolveTenantId(req))
      sql += ` AND tenant_id = $2`
    }
    // Strict: a failed delete throws into the 500 below instead of
    // surfacing as a 404 for a row that may exist.
    const rows = await pgQueryStrict<{ id: string }>(`${sql} RETURNING id`, params)
    if (!rows[0]) return NextResponse.json({ error: "Not found" }, { status: 404 })
    return NextResponse.json({ success: true })
  } catch (e) {
    console.error(`[admin/lms ${table} delete]`, e)
    return NextResponse.json({ error: `delete ${table} failed` }, { status: 500 })
  }
}
