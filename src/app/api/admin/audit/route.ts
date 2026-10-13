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

export async function GET(req: NextRequest) {
  const tenant = resolveTenantId(req);
  const denied = await requireModuleApi("administration", "read")
  if (denied) return denied
  const q = (req.nextUrl.searchParams.get("q") || "").trim()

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
