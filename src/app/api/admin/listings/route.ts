import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"
import { getActorIdFromRequest } from "@/lib/quick-actions/audit"
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit"

export const dynamic = "force-dynamic"

// Seller product-listing review queue.
//
// Reads the seller-listing link table (public.seller_listings exists live —
// verified 2026-10-13 — with its own id, title, price and status columns).
// We probe information_schema for the known candidate link tables (plus a
// seller-ish column on commerce_catalog_items) and read the queue from
// whatever we find. When nothing exists we return an empty queue with an
// explanatory note — never a crash, never mock data. Approve/reject writes
// the row's real status column (see POST).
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
    // The row's identity is its own "id" when the table has one (seller_listings
    // does) — product_id is the catalog reference, NOT the listing id; using it
    // here sent approve/reject actions at the wrong row.
    const itemIdCol = pick(cols, ["catalog_item_id", "item_id"])
    const idCol = cols.includes("id") ? "id" : itemIdCol
    const sellerIdCol = pick(cols, SELLER_ID_LIKE)
    const statusCol = pick(cols, STATUS_LIKE)
    const createdCol = pick(cols, CREATED_LIKE)
    const priceCol = pick(cols, ["price", "unit_price", "list_price"])
    const nameCol = pick(cols, ["title", "name", "product_name"])
    const hasTenant = cols.includes("tenant_id")

    const itemJoin = itemIdCol
      ? `LEFT JOIN public.commerce_catalog_items ci ON ci.id = l."${itemIdCol}"`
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
              ${itemJoin && nameCol ? `COALESCE(ci.name, l."${nameCol}")` : itemJoin ? "ci.name" : nameCol ? `l."${nameCol}"` : "'Untitled'"} AS name,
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
  const tenant = resolveTenantId(req)
  const actorId = await getActorIdFromRequest(req).catch(() => null)
  const ipAddress = requestIp(req)
  const nextStatus = action === "approve" ? "approved" : "rejected"

  // The review table exists live (public.seller_listings, with a status
  // column) — record the decision on the row itself. The 501 below is kept
  // only for the case where no writable review table can be resolved.
  const out = await withPg(async (c) => {
    const linkTable = await firstExisting(c, LINK_TABLES)
    if (!linkTable) return { notImplemented: true as const }
    const cols = await tableColumns(c, linkTable)
    const statusCol = pick(cols, STATUS_LIKE)
    if (!statusCol || !cols.includes("id")) return { notImplemented: true as const }
    const hasTenant = cols.includes("tenant_id")
    const hasUpdated = cols.includes("updated_at")
    const { rows } = await c.query(
      `UPDATE public."${linkTable}"
          SET "${statusCol}" = $1${hasUpdated ? ", updated_at = now()" : ""}
        WHERE id::text = $2 ${hasTenant ? "AND tenant_id = $3" : ""}
        RETURNING id::text AS id, "${statusCol}" AS status`,
      hasTenant ? [nextStatus, String(b.listingId), tenant] : [nextStatus, String(b.listingId)],
    )
    if (!rows[0]) return { error: "Listing not found" }
    const sellerIdCol = pick(cols, SELLER_ID_LIKE)
    let sellerRef: string | null = null
    if (sellerIdCol) {
      const s = await c.query(
        `SELECT "${sellerIdCol}"::text AS seller_id FROM public."${linkTable}" WHERE id::text = $1`,
        [String(b.listingId)],
      )
      sellerRef = s.rows[0]?.seller_id ? String(s.rows[0].seller_id) : null
    }
    await writeSellerAudit(c, {
      tenantId: tenant, sellerId: sellerRef, actorId, ipAddress,
      action: `listing.${action}`, entityType: "seller_listing", entityId: String(b.listingId),
      afterState: { listing_id: String(b.listingId), status: nextStatus, table: linkTable },
    })
    return { ok: true, listing: rows[0] }
  })

  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  if ("notImplemented" in out) {
    return NextResponse.json(
      { error: "Listing review workflow is not implemented yet — the action was not recorded." },
      { status: 501 },
    )
  }
  if ("error" in out) return NextResponse.json(out, { status: 404 })
  return NextResponse.json(out)
}
