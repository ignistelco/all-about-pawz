import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit"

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
// The designed stores are the seller_* tables (seller_return_requests,
// seller_return_rules, seller_refunds, seller_disputes); the generic
// names the original feature tree's diagram used (return_requests,
// return_rules, refunds, disputes) do not exist in the live schema —
// this route read them and so read nothing. Commerce refunds the
// platform issued against the seller's orders merge in alongside the
// seller's own refund record.
export async function GET(req: NextRequest) {
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sellerId = await authedSeller(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }

      const [requests, rules, refunds, commerceRefunds, disputes] = await Promise.all([
        sellerScopedRows(c, "seller_return_requests", sellerId),
        sellerScopedRows(c, "seller_return_rules", sellerId),
        sellerScopedRows(c, "seller_refunds", sellerId),
        sellerScopedRows(c, "commerce_refunds", sellerId),
        sellerScopedRows(c, "seller_disputes", sellerId),
      ])
      const allRefunds = [...refunds.rows, ...commerceRefunds.rows]
      // A rule's name lives in its conditions (seller_return_rules has
      // no name column) — surface it at the top level so the rules
      // surface renders the name the seller gave the rule.
      const shapedRules = rules.rows.map((r: any) => {
        const cond =
          r && typeof r.conditions === "object" && r.conditions !== null ? r.conditions : {}
        return { ...r, name: r.name ?? (cond as any).name ?? null }
      })
      return {
        requests: requests.rows,
        rules: shapedRules,
        refunds: allRefunds,
        disputes: disputes.rows,
        tables: {
          seller_return_requests: requests.exists,
          seller_return_rules: rules.exists,
          refunds: refunds.exists || commerceRefunds.exists,
          seller_disputes: disputes.exists,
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

// POST /api/seller/returns (also served at /api/seller/returns/rules) —
// create a return rule in seller_return_rules. The rule's name rides in
// conditions (the table carries rule_type, an optional listing link,
// conditions, is_active — no name/config/metadata columns).
export async function POST(req: NextRequest) {
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const body = await req.json().catch(() => ({}))
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sellerId = await authedSeller(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }

      const ruleType = String(body.rule_type || body.type || "general").trim() || "general"
      const name = String(body.name || "Untitled rule").trim() || "Untitled rule"
      const conditions: Record<string, unknown> = {
        ...(body.config && typeof body.config === "object" ? body.config : {}),
        ...(body.conditions && typeof body.conditions === "object" ? body.conditions : {}),
        name,
      }
      const listingId =
        typeof body.listing_id === "string" && body.listing_id ? body.listing_id : null

      const ins = await c.query(
        `INSERT INTO public.seller_return_rules
           (tenant_id, seller_id, rule_type, listing_id, conditions, is_active)
         VALUES ($1, $2::uuid, $3, $4::uuid, $5::jsonb, true)
         RETURNING id, rule_type, is_active, created_at`,
        [tenant, sellerId, ruleType, listingId, JSON.stringify(conditions)],
      )
      const rule = ins.rows[0]

      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "return_rule.created",
        entityType: "seller_return_rule",
        entityId: String(rule.id),
        afterState: { rule_type: ruleType, name },
        ipAddress: requestIp(req),
      })

      return { ok: true, rule: { ...rule, name } }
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
