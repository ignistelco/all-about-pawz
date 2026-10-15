import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { pgQuery, pgQueryStrict } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"
import {
  SESSION_COOKIE_NAME,
  sessionFromPayload,
  verifySessionToken,
  resolvePortalUser,
  supabaseConfigured,
} from "@/lib/pawz-auth"
import { createServerSupabase } from "@/lib/auth/server"

// ---------------------------------------------------------------------------
// POST /api/shop/bag/sync
//
// The shop bag lives in localStorage (survives refresh, follows the device).
// Until now the server never saw it — commerce_carts stood at 0 rows, so no
// abandoned-cart follow-up was even possible. For a SIGNED-IN shopper this
// route mirrors the bag into commerce_carts + commerce_cart_lines (one
// 'open' cart per customer, lines replaced on each sync), which is what the
// abandoned-carts sweep reads. Anonymous bags stay client-only: there is no
// address to write to, and the answer is an honest 401 the client ignores.
// ---------------------------------------------------------------------------

export const dynamic = "force-dynamic"

type BagItem = { productId?: string; name?: string; price?: string; quantity?: number }

function priceToNumber(price: string | undefined): number {
  const n = Number(String(price || "").replace(/[^0-9.]/g, ""))
  return Number.isFinite(n) ? n : 0
}

async function sessionIdentity(): Promise<{ email: string; name: string } | null> {
  const cookieStore = await cookies()
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value)
  if (payload) {
    const u = sessionFromPayload(payload)
    if (u.email) return { email: u.email, name: u.name || "" }
  }
  if (supabaseConfigured()) {
    const supabase = await createServerSupabase()
    const { data: { session } } = await supabase.auth.getSession()
    if (session?.user?.id) {
      const resolved = await resolvePortalUser(session.user.id)
      if (resolved?.email) return { email: resolved.email, name: resolved.name || "" }
    }
  }
  return null
}

export async function POST(req: NextRequest) {
  const identity = await sessionIdentity().catch(() => null)
  if (!identity) return NextResponse.json({ ok: false, error: "Not signed in" }, { status: 401 })

  const b = await req.json().catch(() => null)
  const items: BagItem[] = Array.isArray(b?.items) ? b.items.slice(0, 100) : []
  const tenantId = TENANT_ID()
  const email = identity.email.trim().toLowerCase()

  try {
    // Find-or-create the CRM customer for this identity (the cart's
    // customer_id is a composite FK into crm_customers).
    let cust = await pgQuery<{ id: string }>(
      `select id from public.crm_customers where tenant_id = $1 and lower(email) = $2 order by created_at asc limit 1`,
      [tenantId, email],
    )
    if (cust.length === 0) {
      const nameParts = (identity.name || "").trim().split(/\s+/)
      cust = await pgQueryStrict<{ id: string }>(
        `insert into public.crm_customers (tenant_id, email, first_name, last_name, customer_type)
         values ($1, $2, $3, $4, 'individual') returning id`,
        [tenantId, email, nameParts[0] || null, nameParts.slice(1).join(" ") || null],
      )
    }
    const customerId = cust[0].id

    // One open cart per customer.
    let cart = await pgQuery<{ id: string }>(
      `select id from public.commerce_carts where tenant_id = $1 and customer_id = $2 and status = 'active' order by created_at desc limit 1`,
      [tenantId, customerId],
    )
    if (cart.length === 0) {
      cart = await pgQueryStrict<{ id: string }>(
        `insert into public.commerce_carts (tenant_id, customer_id, status, currency) values ($1, $2, 'active', 'USD') returning id`,
        [tenantId, customerId],
      )
    }
    const cartId = cart[0].id

    await pgQueryStrict(`delete from public.commerce_cart_lines where cart_id = $1`, [cartId])

    let subtotal = 0
    let lineNo = 0
    for (const it of items) {
      const qty = Math.max(1, Math.min(999, Number(it.quantity) || 1))
      const unit = priceToNumber(it.price)
      subtotal += unit * qty
      lineNo += 1
      // Best-effort catalog link: a uuid productId that exists, else a slug
      // match in the item metadata, else the line stands on its description.
      let catalogItemId: string | null = null
      const pid = String(it.productId || "")
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pid)) {
        const hit = await pgQuery<{ id: string }>(`select id from public.commerce_catalog_items where id = $1 limit 1`, [pid])
        if (hit.length) catalogItemId = hit[0].id
      }
      if (!catalogItemId && pid) {
        const hit = await pgQuery<{ id: string }>(
          `select id from public.commerce_catalog_items where tenant_id = $1 and metadata->>'slug' = $2 limit 1`,
          [tenantId, pid],
        )
        if (hit.length) catalogItemId = hit[0].id
      }
      await pgQueryStrict(
        `insert into public.commerce_cart_lines (cart_id, line_no, catalog_item_id, description, quantity, unit_price, line_total)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [cartId, lineNo, catalogItemId, String(it.name || "Item").slice(0, 300), qty, unit, unit * qty],
      )
    }

    await pgQueryStrict(
      `update public.commerce_carts set subtotal = $2, total = $2, status = $3, updated_at = now() where id = $1`,
      [cartId, subtotal, items.length ? "active" : "expired"],
    )

    return NextResponse.json({ ok: true, cartId, lines: lineNo })
  } catch (e: any) {
    console.error("[shop/bag/sync]", e)
    return NextResponse.json({ ok: false, error: "Bag sync failed" }, { status: 500 })
  }
}
