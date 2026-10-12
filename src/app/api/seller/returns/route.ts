import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"

export const dynamic = "force-dynamic"

export async function authedSeller(c: any, tenant: string, email: string) {
  const r = await c.query(
    `SELECT id FROM public.sellers WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1`,
    [tenant, email]
  )
  return r.rows[0]?.id ? String(r.rows[0].id) : null
}

export async function authedEmail(): Promise<string | null> {
  const store = await cookies()
  const payload = verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value)
  return payload ? ((payload as any).email || "") : null
}

// Probe whether a table exists, and if so pull the seller's rows using
// whatever scoping column the table actually has (seller_id or metadata).
// Tables that don't exist — or can't be scoped to this seller — come back
// as empty arrays so pages render honest empty states, never fake data.
export async function sellerScopedRows(
  c: any,
  table: string,
  sellerId: string,
  orderBy = "created_at DESC"
): Promise<{ exists: boolean; rows: any[] }> {
  const t = await c.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=$1 LIMIT 1`,
    [table]
  )
  if (!t.rows.length) return { exists: false, rows: [] }
  const cols = await c.query(
    `SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1`,
    [table]
  )
  const names = new Set(cols.rows.map((r: any) => r.column_name))
  const hasCreatedAt = names.has("created_at")
  let where = ""
  const params: any[] = []
  if (names.has("seller_id")) {
    where = "WHERE seller_id::text = $1"
    params.push(sellerId)
  } else if (names.has("metadata")) {
    where = "WHERE metadata->>'seller_id' = $1"
    params.push(sellerId)
  } else {
    // No seller scoping available — refuse to leak other sellers' rows.
    return { exists: true, rows: [] }
  }
  const order = hasCreatedAt ? `ORDER BY ${orderBy}` : ""
  const { rows } = await c.query(`SELECT * FROM public.${table} ${where} ${order} LIMIT 100`, params)
  return { exists: true, rows }
}

// GET /api/seller/returns — return requests, rules, refunds, disputes.
export async function GET(req: NextRequest) {
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sellerId = await authedSeller(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }

      const [requests, rules, refunds, commerceRefunds, disputes] = await Promise.all([
        sellerScopedRows(c, "return_requests", sellerId),
        sellerScopedRows(c, "return_rules", sellerId),
        sellerScopedRows(c, "refunds", sellerId),
        sellerScopedRows(c, "commerce_refunds", sellerId),
        sellerScopedRows(c, "disputes", sellerId),
      ])
      const allRefunds = [...refunds.rows, ...commerceRefunds.rows]
      return {
        requests: requests.rows,
        rules: rules.rows,
        refunds: allRefunds,
        disputes: disputes.rows,
        tables: {
          return_requests: requests.exists,
          return_rules: rules.exists,
          refunds: refunds.exists || commerceRefunds.exists,
          disputes: disputes.exists,
        },
      }
    })

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error)
      return NextResponse.json({ error: (out as any).error }, { status: (out as any).status || 500 })
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load returns" },
      { status: 500 }
    )
  }
}

// POST /api/seller/returns/rules — create a return rule.
// Honest 501 when the return_rules table isn't wired yet.
export async function POST(req: NextRequest) {
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const body = await req.json().catch(() => ({}))
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sellerId = await authedSeller(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }

      const t = await c.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='return_rules' LIMIT 1`
      )
      if (!t.rows.length) {
        return { error: "Return rules storage is not wired yet — your rule was not saved.", status: 501 }
      }
      const cols = await c.query(
        `SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='return_rules'`
      )
      const names = new Set(cols.rows.map((r: any) => r.column_name))
      const insertCols: string[] = []
      const values: any[] = []
      const push = (col: string, val: any) => {
        if (names.has(col)) {
          insertCols.push(col)
          values.push(val)
        }
      }
      push("tenant_id", tenant)
      push("seller_id", sellerId)
      push("rule_type", body.rule_type || body.type || "general")
      push("name", body.name || "Untitled rule")
      if (names.has("config") && body.config !== undefined) push("config", JSON.stringify(body.config))
      if (names.has("metadata")) push("metadata", JSON.stringify({ seller_id: sellerId, ...(body.metadata || {}) }))
      if (!insertCols.length) return { error: "return_rules table has no writable columns — rule not saved.", status: 501 }

      const placeholders = insertCols.map((_, i) => `$${i + 1}`).join(", ")
      await c.query(`INSERT INTO public.return_rules (${insertCols.join(", ")}) VALUES (${placeholders})`, values)
      return { ok: true }
    })

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error)
      return NextResponse.json({ error: (out as any).error }, { status: (out as any).status || 500 })
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to save rule" },
      { status: 500 }
    )
  }
}
