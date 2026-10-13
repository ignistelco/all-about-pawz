import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"

export const dynamic = "force-dynamic"

// Catalog approval queue.
//
// Reads the live Algolia-backed catalog (public.commerce_catalog_items,
// ~18.6k rows). No approval-workflow tables exist on the platform, so every
// item is reported as "auto-approved" and the page carries a note saying so.
// Search + server-side pagination (50/page).
const PAGE = 50

export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("products_services", "read")
  if (denied) return denied
  const sp = req.nextUrl.searchParams
  const q = (sp.get("q") || "").trim()
  const page = Math.max(0, Number(sp.get("page") || 0) || 0)
  const tenant = resolveTenantId(req)

  const out = await withPg(async (c) => {
    const like = `%${q.replace(/[%_]/g, "")}%`
    const where = `ci.tenant_id = $1 AND ($2 = '%%' OR ci.name ILIKE $2 OR ci.metadata->>'slug' ILIKE $2 OR ci.metadata->>'brand' ILIKE $2)`

    const total = Number(
      (
        await c.query(
          `SELECT count(*)::int AS n FROM public.commerce_catalog_items ci WHERE ${where}`,
          [tenant, like],
        )
      ).rows[0]?.n ?? 0,
    )

    const { rows } = await c.query(
      `SELECT ci.id::text AS id, ci.name, ci.metadata->>'slug' AS slug,
              ci.metadata->>'brand' AS brand,
              cp.price::float AS price, ci.created_at
         FROM public.commerce_catalog_items ci
         LEFT JOIN public.commerce_prices cp
           ON cp.catalog_item_id = ci.id
          AND cp.price_list_id = (SELECT id FROM public.commerce_price_lists
                                   WHERE tenant_id = ci.tenant_id AND code = 'RETAIL' AND active = true LIMIT 1)
          AND (cp.valid_to IS NULL OR cp.valid_to >= now())
        WHERE ${where}
        ORDER BY ci.name
        LIMIT ${PAGE} OFFSET ${page * PAGE}`,
      [tenant, like],
    )

    return {
      rows: rows.map((r) => ({
        id: String(r.id),
        name: String(r.name ?? "Untitled"),
        slug: r.slug ? String(r.slug) : null,
        brand: r.brand ? String(r.brand) : null,
        price: typeof r.price === "number" ? r.price : null,
        status: "auto-approved",
      })),
      total,
    }
  })

  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  return NextResponse.json({
    page,
    pageSize: PAGE,
    ...out,
    note: "Approval workflow not configured — all items auto-approved.",
  })
}
