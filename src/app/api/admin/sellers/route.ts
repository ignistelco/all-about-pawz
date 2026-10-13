import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"
import { getActorIdFromRequest } from "@/lib/quick-actions/audit"
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit"

export const dynamic = "force-dynamic"

const PAGE = 50

const SELLER_COLS = `
  id, tenant_id, seller_type, legal_name, display_name, slug, email, phone,
  website, tax_id_last4, commission_rate::float AS commission_rate, status,
  approved_at, approved_by, created_at, updated_at
`

export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("sellers", "read")
  if (denied) return denied
  const sp = req.nextUrl.searchParams
  const tenant = resolveTenantId(req)

  const out = await withPg(async (c) => {
    // Single-seller detail
    const id = (sp.get("id") || "").trim()
    if (id) {
      const { rows } = await c.query(
        `SELECT ${SELLER_COLS} FROM public.sellers WHERE tenant_id = $1 AND id = $2 LIMIT 1`,
        [tenant, id],
      )
      if (!rows[0]) return { error: "Seller not found", status: 404 }
      return { seller: rows[0] }
    }

    const q = (sp.get("q") || "").trim()
    const status = (sp.get("status") || "").trim()
    const type = (sp.get("type") || "").trim()
    const page = Math.max(0, Number(sp.get("page") || 0) || 0)
    const like = `%${q.replace(/[%_]/g, "")}%`
    const counts = (
      await c.query(
        `SELECT count(*)::int AS all,
                count(*) FILTER (WHERE status = 'pending')::int AS pending,
                count(*) FILTER (WHERE status = 'approved')::int AS approved,
                count(*) FILTER (WHERE status = 'suspended')::int AS suspended,
                count(*) FILTER (WHERE status = 'rejected')::int AS rejected
           FROM public.sellers WHERE tenant_id = $1`,
        [tenant],
      )
    ).rows[0]
    const types = (
      await c.query(
        `SELECT DISTINCT seller_type FROM public.sellers
          WHERE tenant_id = $1 AND seller_type IS NOT NULL AND seller_type <> ''
          ORDER BY seller_type`,
        [tenant],
      )
    ).rows.map((r: any) => r.seller_type)
    const { rows } = await c.query(
      `SELECT ${SELLER_COLS}
         FROM public.sellers
        WHERE tenant_id = $1
          AND ($2 = '' OR status = $2)
          AND ($4 = '' OR seller_type = $4)
          AND ($3 = '%%' OR display_name ILIKE $3 OR legal_name ILIKE $3 OR email ILIKE $3 OR slug ILIKE $3)
        ORDER BY created_at DESC
        LIMIT ${PAGE} OFFSET ${page * PAGE}`,
      [tenant, status, like, type],
    )
    return { counts, types, rows, page, pageSize: PAGE }
  })
  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status || 400 })
  return NextResponse.json(out)
}

export async function POST(req: NextRequest) {
  const denied = await requireModuleApi("sellers", "write")
  if (denied) return denied
  const b = await req.json().catch(() => ({}))
  const tenant = resolveTenantId(req)
  const actorId = await getActorIdFromRequest(req).catch(() => null)
  const ipAddress = requestIp(req)
  const id = typeof b.id === "string" ? b.id.trim() : ""
  if (!id) return NextResponse.json({ error: "Missing seller id" }, { status: 400 })

  const transitions: Record<string, string> = {
    approve: "approved",
    suspend: "suspended",
    reject: "rejected",
  }

  // Partner-type assignment (set seller_type directly)
  if (b.action === "set_type") {
    const sellerType = String(b.seller_type || "").trim().toLowerCase().replace(/\s+/g, "_") || null
    const result = await withPg(async (c) => {
      const { rows: before } = await c.query(
        `SELECT seller_type FROM public.sellers WHERE tenant_id = $1 AND id = $2`,
        [tenant, id],
      )
      if (!before[0]) return { error: "Seller not found" }
      const { rows } = await c.query(
        `UPDATE public.sellers
            SET seller_type = $3, updated_at = now()
          WHERE tenant_id = $1 AND id = $2
          RETURNING id, seller_type`,
        [tenant, id, sellerType],
      )
      if (!rows[0]) return { error: "Seller not found" }
      await writeSellerAudit(c, {
        tenantId: tenant, sellerId: id, actorId, ipAddress,
        action: "seller.set_type", entityType: "seller", entityId: id,
        beforeState: { seller_type: before[0].seller_type },
        afterState: { seller_type: sellerType },
      })
      return { ok: true, seller: rows[0] }
    })
    if (!result) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    return NextResponse.json(result, { status: "error" in result ? 400 : 200 })
  }

  const nextStatus = transitions[b.action]
  if (!nextStatus) return NextResponse.json({ error: "Unknown action" }, { status: 400 })

  const result = await withPg(async (c) => {
    const { rows: before } = await c.query(
      `SELECT status FROM public.sellers WHERE tenant_id = $1 AND id = $2`,
      [tenant, id],
    )
    if (!before[0]) return { error: "Seller not found" }
    const { rows } = await c.query(
      `UPDATE public.sellers
          SET status = $3,
              approved_at = CASE WHEN $3 = 'approved' THEN now() ELSE approved_at END,
              updated_at = now()
        WHERE tenant_id = $1 AND id = $2
        RETURNING id, status, approved_at`,
      [tenant, id, nextStatus],
    )
    if (!rows[0]) return { error: "Seller not found" }
    await writeSellerAudit(c, {
      tenantId: tenant, sellerId: id, actorId, ipAddress,
      action: `seller.${b.action}`, entityType: "seller", entityId: id,
      beforeState: { status: before[0].status },
      afterState: { status: nextStatus },
    })
    return { ok: true, seller: rows[0] }
  })
  if (!result) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  return NextResponse.json(result, { status: "error" in result ? 400 : 200 })
}
