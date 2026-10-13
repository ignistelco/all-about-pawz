import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"

export const dynamic = "force-dynamic"

// Seller product-listing review queue.
//
// The seller onboarding / listing-approval workflow was never built, so there
// is no canonical link table between sellers and catalog items. We probe
// information_schema for any of the known candidate link tables (plus a
// seller-ish column on commerce_catalog_items) and read the queue from
// whatever we find. When nothing exists we return an empty queue with an
// explanatory note — never a crash, never mock data.
const LINK_TABLES = [
  "commerce_seller_listings",
  "marketplace_seller_listings",
  "seller_listings",
  "seller_products",
  "vendor_listings",
]

const SELLER_TABLES = ["marketplace_sellers", "commerce_sellers", "sellers"]

const ID_LIKE = ["catalog_item_id", "item_id", "product_id", "listing_id", "id"]
const SELLER_ID_LIKE = ["seller_id", "vendor_id", "merchant_id"]
const STATUS_LIKE = ["status", "state", "approval_status"]
const CREATED_LIKE = ["created_at", "submitted_at", "created"]

type PgClient = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>
}

async function tableColumns(c: PgClient, table: string): Promise<string[]> {
  const r = await c.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1`,
    [table],
  )
  return r.rows.map((row) => String(row.column_name))
}

async function firstExisting(c: PgClient, candidates: string[]): Promise<string | null> {
  if (!candidates.length) return null
  const placeholders = candidates.map((_, i) => `$${i + 1}`).join(",")
  const r = await c.query(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name IN (${placeholders}) LIMIT 1`,
    candidates,
  )
  return r.rows.length ? String(r.rows[0].table_name) : null
}

const pick = (cols: string[], wants: string[]) => wants.find((w) => cols.includes(w))

export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("sellers", "read")
  if (denied) return denied
  const tenant = resolveTenantId(req)

  const out = await withPg(async (c) => {
    const linkTable = await firstExisting(c, LINK_TABLES)
    const sellerTable = await firstExisting(c, SELLER_TABLES)

    if (!linkTable) {
      // Last resort: a seller column directly on the catalog item.
      const itemCols = await tableColumns(c, "commerce_catalog_items")
      const sellerCol = pick(itemCols, ["seller_id", "vendor_id", "merchant_id", "owner_id"])
      if (!sellerCol) {
        return {
          rows: [],
          note: "Seller-listing linkage is not configured — no review queue is available yet. Listings will appear here once the seller onboarding workflow is built.",
        }
      }
      const { rows } = await c.query(
        `SELECT ci.id, ci.name, ci.metadata->>'slug' AS slug,
                ${sellerCol.includes("id") ? `"${sellerCol}"::text` : `"${sellerCol}"`} AS seller_ref,
                'pending-review' AS status, ci.created_at
           FROM public.commerce_catalog_items ci
          WHERE ci.tenant_id = $1
          ORDER BY ci.created_at DESC LIMIT 50`,
        [tenant],
      )
      return {
        rows: rows.map((r) => ({
          id: String(r.id),
          name: String(r.name ?? "Untitled"),
          seller: r.seller_ref ? String(r.seller_ref) : "—",
          price: null,
          status: "pending-review",
          submittedAt: r.created_at,
        })),
        note: "Read directly from commerce_catalog_items via its seller column; no review workflow table exists yet.",
      }
    }

    // A link table exists — introspect its columns and read generically.
    const cols = await tableColumns(c, linkTable)
    const idCol = pick(cols, ID_LIKE)
    const sellerIdCol = pick(cols, SELLER_ID_LIKE)
    const statusCol = pick(cols, STATUS_LIKE)
    const createdCol = pick(cols, CREATED_LIKE)
    const priceCol = pick(cols, ["price", "unit_price", "list_price"])
    const hasTenant = cols.includes("tenant_id")

    const itemJoin = idCol && ["catalog_item_id", "item_id"].includes(idCol)
      ? `LEFT JOIN public.commerce_catalog_items ci ON ci.id = l."${idCol}"`
      : ""

    let sellerJoin = ""
    let sellerName = "'—' AS seller"
    if (sellerIdCol && sellerTable) {
      const sCols = await tableColumns(c, sellerTable)
      const nameCol = pick(sCols, ["display_name", "name", "business_name", "store_name"])
      if (nameCol) {
        sellerJoin = `LEFT JOIN public."${sellerTable}" s ON s.id::text = l."${sellerIdCol}"::text`
        sellerName = `COALESCE(s."${nameCol}", l."${sellerIdCol}"::text) AS seller`
      }
    }

    const { rows } = await c.query(
      `SELECT l."${idCol ?? "id"}"::text AS listing_id,
              ${itemJoin ? "ci.name" : "'Untitled'"} AS name,
              ${sellerName},
              ${priceCol ? `l."${priceCol}"::float` : "NULL"} AS price,
              ${statusCol ? `l."${statusCol}"` : "'pending-review'"} AS status,
              ${createdCol ? `l."${createdCol}"` : "NULL"} AS submitted_at
         FROM public."${linkTable}" l
         ${itemJoin} ${sellerJoin}
        ${hasTenant ? "WHERE l.tenant_id = $1" : ""}
        ORDER BY ${createdCol ? `l."${createdCol}" DESC NULLS LAST` : "1"} LIMIT 50`,
      hasTenant ? [tenant] : [],
    )
    return {
      rows: rows.map((r) => ({
        id: String(r.listing_id),
        name: String(r.name ?? "Untitled"),
        seller: String(r.seller ?? "—"),
        price: typeof r.price === "number" ? r.price : null,
        status: String(r.status ?? "pending-review"),
        submittedAt: r.submitted_at,
      })),
      note: `Review queue read from ${linkTable}.`,
    }
  })

  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  return NextResponse.json(out)
}

export async function POST(req: NextRequest) {
  const denied = await requireModuleApi("sellers", "write")
  if (denied) return denied
  const b = await req.json().catch(() => ({}))
  const action = b.action === "approve" || b.action === "reject" ? b.action : null
  if (!action || !b.listingId) {
    return NextResponse.json({ error: "Provide action (approve|reject) and listingId" }, { status: 400 })
  }
  // The review workflow backend does not exist yet — there is no table to
  // record approvals/rejections in. Report 501 so the UI degrades gracefully.
  return NextResponse.json(
    { error: "Listing review workflow is not implemented yet — the action was not recorded." },
    { status: 501 },
  )
}
