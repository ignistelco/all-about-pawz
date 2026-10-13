import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"

export const dynamic = "force-dynamic"

// NOTE: "order" is a reserved word in Postgres — always quote it: ORDER BY "order".
const SELECT = `id, title, body, "order", "createdAt", "updatedAt", tenant_id`

// GET /api/admin/policies          -> { policies: [...] } ordered by "order"
// GET /api/admin/policies?id=<id>  -> { policy: {...} | null }
export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("policies", "read")
  if (denied) return denied
  const id = (req.nextUrl.searchParams.get("id") || "").trim()
  const tenant = resolveTenantId(req)

  const out = await withPg(async (c) => {
    if (id) {
      const { rows } = await c.query(
        `SELECT ${SELECT} FROM public.policies WHERE tenant_id = $1 AND id::text = $2`,
        [tenant, id],
      )
      return { policy: rows[0] ?? null }
    }
    const { rows } = await c.query(
      `SELECT ${SELECT} FROM public.policies WHERE tenant_id = $1 ORDER BY "order" NULLS LAST, "createdAt"`,
      [tenant],
    )
    return { policies: rows }
  })
  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  return NextResponse.json(out)
}

// POST /api/admin/policies  { title, body } -> creates, appended after max "order"
export async function POST(req: NextRequest) {
  const denied = await requireModuleApi("policies", "write")
  if (denied) return denied
  const b = await req.json().catch(() => ({}))
  const title = String(b.title || "").trim()
  const body = String(b.body || "").trim()
  if (!title) return NextResponse.json({ error: "Title is required" }, { status: 400 })
  if (!body) return NextResponse.json({ error: "Body is required" }, { status: 400 })
  const tenant = resolveTenantId(req)

  const out = await withPg(async (c) => {
    const { rows } = await c.query(
      `INSERT INTO public.policies (tenant_id, title, body, "order", "createdAt", "updatedAt")
       VALUES ($1, $2, $3,
         COALESCE((SELECT max("order") FROM public.policies WHERE tenant_id = $1), 0) + 1,
         now(), now())
       RETURNING ${SELECT}`,
      [tenant, title, body],
    )
    return { policy: rows[0] }
  })
  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  return NextResponse.json(out, { status: 201 })
}

// PATCH /api/admin/policies  { id, title, body } -> updates one policy
export async function PATCH(req: NextRequest) {
  const denied = await requireModuleApi("policies", "write")
  if (denied) return denied
  const b = await req.json().catch(() => ({}))
  const id = String(b.id || "").trim()
  const title = String(b.title || "").trim()
  const body = String(b.body || "").trim()
  if (!id) return NextResponse.json({ error: "Policy id is required" }, { status: 400 })
  if (!title) return NextResponse.json({ error: "Title is required" }, { status: 400 })
  if (!body) return NextResponse.json({ error: "Body is required" }, { status: 400 })
  const tenant = resolveTenantId(req)

  const out = await withPg(async (c) => {
    const { rows } = await c.query(
      `UPDATE public.policies SET title = $3, body = $4, "updatedAt" = now()
        WHERE tenant_id = $1 AND id::text = $2
       RETURNING ${SELECT}`,
      [tenant, id, title, body],
    )
    return rows[0] ? { policy: rows[0] } : { error: "Policy not found" }
  })
  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  if ("error" in out) return NextResponse.json(out, { status: 404 })
  return NextResponse.json(out)
}
