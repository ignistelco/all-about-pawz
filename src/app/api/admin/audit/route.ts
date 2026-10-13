import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"

export const dynamic = "force-dynamic"

// Audit log viewer API.
//
// Reads from public.acct_audit_log first (verified to exist with data) and
// falls back to public.activity_log when the primary query fails. Column
// names are introspected from information_schema at runtime, so the route
// survives schema drift — it only ever selects columns that exist.
//
// Known acct_audit_log shape (from src/lib/quick-actions/audit.ts):
//   id uuid, tenant_id, actor_user_id uuid, action text, table_name text,
//   record_id text, before_data jsonb, after_data jsonb, ip_address inet,
//   created_at timestamptz (typical)
const PAGE = 100

type Row = {
  ts: string | null
  actor: string | null
  action: string | null
  entity: string | null
  details: string | null
}

// Preferred column aliases per output field, in priority order.
const WANT: Record<keyof Row, string[]> = {
  ts: ["created_at", "timestamp", "logged_at", "occurred_at", "event_time", "inserted_at"],
  actor: ["actor", "actor_name", "actor_user_id", "user_id", "performed_by", "created_by"],
  action: ["action", "action_code", "event", "event_type", "operation"],
  entity: ["table_name", "entity_type", "entity", "entity_name", "record_type", "resource_type"],
  details: ["after_data", "details", "payload", "description", "record_id", "summary", "before_data"],
}

type PgClient = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>
}

function truncate(v: unknown, max = 240): string | null {
  if (v === null || v === undefined) return null
  const s = typeof v === "string" ? v : JSON.stringify(v)
  return s.length > max ? s.slice(0, max) + "…" : s
}

/** Read up to PAGE rows from a table, mapping whatever columns exist onto the viewer shape. */
async function readTable(c: PgClient, table: string, q: string, tenant: string): Promise<Row[] | null> {
  const cols = (
    await c.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = $1`,
      [table],
    )
  ).rows.map((r) => String(r.column_name))
  if (!cols.length) return null // table does not exist
  const set = new Set(cols)
  const pick = (key: keyof Row) => WANT[key].find((n) => set.has(n))

  const select: string[] = []
  const keys: (keyof Row)[] = []
  for (const key of Object.keys(WANT) as (keyof Row)[]) {
    const col = pick(key)
    if (col) {
      select.push(`t."${col}" AS ${key}`)
      keys.push(key)
    }
  }
  if (!select.length) return null

  const tsCol = pick("ts")
  const hasTenant = set.has("tenant_id")
  const searchCols = (["actor", "action", "entity"] as (keyof Row)[])
    .map((k) => pick(k))
    .filter((c0): c0 is string => !!c0)

  const params: unknown[] = []
  const where: string[] = []
  if (hasTenant) {
    params.push(tenant)
    where.push(`t."tenant_id" = $${params.length}`)
  }
  if (q && searchCols.length) {
    const like = `%${q.replace(/[%_]/g, "")}%`
    params.push(like)
    where.push(`(${searchCols.map((c0) => `t."${c0}"::text ILIKE $${params.length}`).join(" OR ")})`)
  }

  try {
    const { rows } = await c.query(
      `SELECT ${select.join(", ")} FROM public."${table}" t
        ${where.length ? "WHERE " + where.join(" AND ") : ""}
        ${tsCol ? `ORDER BY t."${tsCol}" DESC NULLS LAST` : ""}
        LIMIT ${PAGE}`,
      params,
    )
    return rows.map((r) => ({
      ts: r.ts != null ? String(r.ts) : null,
      actor: r.actor != null ? truncate(r.actor, 80) : null,
      action: r.action != null ? truncate(r.action, 80) : null,
      entity: r.entity != null ? truncate(r.entity, 80) : null,
      details: truncate(r.details),
    }))
  } catch {
    return null
  }
}

type SellerRow = Row & { before: unknown; after: unknown }

/**
 * Seller governance lens — reads public.seller_audit_log (the trail written
 * by src/lib/sellers/audit.ts for seller / violation / appeal / investigation
 * / listing / fee-schedule mutations) mapped onto the same viewer shape.
 *
 * actor_id holds the AUTH user id (not crm_staff.id), so the display name is
 * resolved best-effort: crm_staff by user_id (display name, else name parts,
 * else staff email) → auth.users (profile name, else email) → the raw id →
 * actor_type. Seller shows as its business name (sellers.display_name /
 * legal_name). Name resolution lives in scalar subqueries so a missing
 * auth-schema grant degrades to the staff chain, then to raw ids — the
 * query is retried with fewer resolution hops instead of failing the lens.
 */
async function readSellerAudit(c: PgClient, q: string, tenant: string): Promise<Row[] | null> {
  const exists = (
    await c.query(
      `SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'seller_audit_log'`,
    )
  ).rows.length
  if (!exists) return null

  const params: unknown[] = [tenant]
  const where: string[] = [`a."tenant_id" = $1`]
  if (q) {
    params.push(`%${q.replace(/[%_]/g, "")}%`)
    const p = `$${params.length}`
    where.push(
      `(a."action" ILIKE ${p} OR a."entity_type" ILIKE ${p} OR a."actor_type" ILIKE ${p}` +
        ` OR s."display_name" ILIKE ${p} OR s."legal_name" ILIKE ${p})`,
    )
  }

  const STAFF_NAME = `(
    SELECT COALESCE(NULLIF(st."display_name", ''),
                    NULLIF(TRIM(CONCAT_WS(' ', st."first_name", st."last_name")), ''),
                    st."email")
      FROM public.crm_staff st
     WHERE st."user_id" = a."actor_id"
     ORDER BY (st."tenant_id" = a."tenant_id") DESC, st."created_at" ASC
     LIMIT 1)`
  const AUTH_NAME = `COALESCE(
    (SELECT NULLIF(au."raw_user_meta_data" ->> 'full_name', '') FROM auth.users au WHERE au."id" = a."actor_id"),
    (SELECT NULLIF(au."raw_user_meta_data" ->> 'name', '') FROM auth.users au WHERE au."id" = a."actor_id"),
    (SELECT au."email" FROM auth.users au WHERE au."id" = a."actor_id"))`

  const build = (actorExpr: string) => `
    SELECT a."created_at" AS ts, ${actorExpr} AS actor, a."action" AS action,
           CASE WHEN s."id" IS NOT NULL
                THEN COALESCE(NULLIF(a."entity_type", ''), 'seller') || ' · ' ||
                     COALESCE(NULLIF(s."display_name", ''), s."legal_name")
                ELSE a."entity_type" END AS entity,
           a."before_state" AS before, a."after_state" AS after
      FROM public.seller_audit_log a
      LEFT JOIN public.sellers s ON s."id" = a."seller_id"
     WHERE ${where.join(" AND ")}
     ORDER BY a."created_at" DESC NULLS LAST
     LIMIT ${PAGE}`

  const attempts = [
    `COALESCE(${STAFF_NAME}, ${AUTH_NAME}, a."actor_id"::text, a."actor_type")`,
    `COALESCE(${STAFF_NAME}, a."actor_id"::text, a."actor_type")`,
    `COALESCE(a."actor_id"::text, a."actor_type")`,
  ]
  let rows: SellerRow[] | null = null
  for (const actorExpr of attempts) {
    try {
      rows = (await c.query(build(actorExpr), params)).rows as unknown as SellerRow[]
      break
    } catch {
      rows = null
    }
  }
  if (!rows) return null

  return rows.map((r) => {
    const parts: string[] = []
    const hasKeys = (v: unknown) =>
      v !== null && typeof v === "object" && Object.keys(v as object).length > 0
    if (hasKeys(r.before)) parts.push(`before: ${JSON.stringify(r.before)}`)
    if (hasKeys(r.after)) parts.push(`after: ${JSON.stringify(r.after)}`)
    return {
      ts: r.ts != null ? String(r.ts) : null,
      actor: r.actor != null ? truncate(r.actor, 80) : null,
      action: r.action != null ? truncate(r.action, 80) : null,
      entity: r.entity != null ? truncate(r.entity, 80) : null,
      details: parts.length ? truncate(parts.join(" → ")) : null,
    }
  })
}

export async function GET(req: NextRequest) {
  const tenant = resolveTenantId(req);
  const denied = await requireModuleApi("administration", "read")
  if (denied) return denied
  const q = (req.nextUrl.searchParams.get("q") || "").trim()
  const lens = (req.nextUrl.searchParams.get("source") || "accounting").trim()

  if (lens === "seller") {
    const out = await withPg(async (c) => {
      const rows = await readSellerAudit(c, q, tenant)
      if (rows) return { source: "seller_audit_log", rows, note: null as string | null }
      return {
        source: null,
        rows: [] as Row[],
        note: "seller_audit_log is unavailable — the seller governance trail cannot be read right now.",
      }
    })
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    return NextResponse.json({ pageSize: PAGE, ...out })
  }

  const out = await withPg(async (c) => {
    const primary = await readTable(c, "acct_audit_log", q, tenant)
    if (primary) return { source: "acct_audit_log", rows: primary, note: null as string | null }
    const fallback = await readTable(c, "activity_log", q, tenant)
    if (fallback)
      return {
        source: "activity_log",
        rows: fallback,
        note: "acct_audit_log was unavailable — showing the generic activity_log instead.",
      }
    return {
      source: null,
      rows: [] as Row[],
      note: "No audit tables are available — both acct_audit_log and activity_log are missing or unreadable.",
    }
  })

  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  return NextResponse.json({ pageSize: PAGE, ...out })
}
