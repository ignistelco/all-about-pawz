import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import { authedEmail, authedSeller, sellerScopedRows } from "@/app/api/seller/returns/route"

export const dynamic = "force-dynamic"

// GET /api/seller/shipping — templates, carrier accounts, labels,
// exceptions, delivery promises. Missing tables → honest empty arrays.
export async function GET(req: NextRequest) {
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sellerId = await authedSeller(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }

      const [templates, carriers, labels, exceptions, promises] = await Promise.all([
        sellerScopedRows(c, "shipping_templates", sellerId),
        sellerScopedRows(c, "carrier_accounts", sellerId),
        sellerScopedRows(c, "shipping_labels", sellerId),
        sellerScopedRows(c, "shipping_exceptions", sellerId),
        sellerScopedRows(c, "delivery_promises", sellerId),
      ])
      return {
        templates: templates.rows,
        carriers: carriers.rows,
        labels: labels.rows,
        exceptions: exceptions.rows,
        promises: promises.rows,
        tables: {
          shipping_templates: templates.exists,
          carrier_accounts: carriers.exists,
          shipping_labels: labels.exists,
          shipping_exceptions: exceptions.exists,
          delivery_promises: promises.exists,
        },
      }
    })

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error)
      return NextResponse.json({ error: (out as any).error }, { status: (out as any).status || 500 })
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load shipping" },
      { status: 500 }
    )
  }
}

// Best-effort insert into a possibly-existing table; 501 if it isn't wired.
async function tryInsert(c: any, tenant: string, sellerId: string, table: string, body: any, label: string) {
  const t = await c.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=$1 LIMIT 1`,
    [table]
  )
  if (!t.rows.length) {
    return { error: `${label} storage is not wired yet — nothing was saved.`, status: 501 }
  }
  const cols = await c.query(
    `SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1`,
    [table]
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
  push("name", body.name || "Untitled")
  if (names.has("config") && body.config !== undefined) push("config", JSON.stringify(body.config))
  if (names.has("metadata"))
    push("metadata", JSON.stringify({ seller_id: sellerId, ...(body.metadata || {}) }))
  if (!insertCols.length)
    return { error: `${table} has no writable columns — nothing was saved.`, status: 501 }
  const placeholders = insertCols.map((_, i) => `$${i + 1}`).join(", ")
  await c.query(`INSERT INTO public.${table} (${insertCols.join(", ")}) VALUES (${placeholders})`, values)
  return { ok: true }
}

// POST /api/seller/shipping — { kind: "template" | "promise", ...fields }
export async function POST(req: NextRequest) {
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const body = await req.json().catch(() => ({}))
    const kind = body.kind === "promise" ? "promise" : "template"
    const table = kind === "promise" ? "delivery_promises" : "shipping_templates"
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sellerId = await authedSeller(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }
      return tryInsert(c, tenant, sellerId, table, body, kind === "promise" ? "Delivery promise" : "Shipping template")
    })

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error)
      return NextResponse.json({ error: (out as any).error }, { status: (out as any).status || 500 })
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to save" },
      { status: 500 }
    )
  }
}
