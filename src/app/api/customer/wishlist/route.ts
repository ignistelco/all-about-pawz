import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/pawz-auth"
import { getCustomerByEmail } from "@/lib/enterprise/customer"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/customer/wishlist — the account-backed wish list (Customer Portal
// §2.3). The shop's heart buttons and the portal Wish List page share one
// store on the client (@/lib/wishlist-store); when a session exists the
// store hydrates from and writes through to this route, so the list
// survives the device. Guests keep the local store only.
//   GET    → { ids: string[] } for the session's CRM customer
//   POST   → { productId } or { productIds: string[] } adds (idempotent)
//   DELETE → { productId } removes
// Ownership is resolved from the SESSION email — never a client-sent id.
// ============================================================================

async function sessionCustomer() {
  const payload = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value)
  const email = payload?.email?.toLowerCase()
  if (!email) return null
  const crm = await getCustomerByEmail(email).catch(() => null)
  return crm ? { email, customerId: String(crm.id) } : null
}

export async function GET() {
  const who = await sessionCustomer()
  if (!who) return NextResponse.json({ ids: [] })
  const rows = await withPg(async (c) => {
    const { rows } = await c.query(
      `SELECT product_id FROM public.customer_wishlist_items
        WHERE tenant_id = $1 AND customer_id = $2::uuid
        ORDER BY created_at ASC`,
      [TENANT_ID(), who.customerId],
    )
    return rows
  })
  return NextResponse.json({ ids: (rows || []).map((r: any) => String(r.product_id)) })
}

export async function POST(req: NextRequest) {
  const who = await sessionCustomer()
  if (!who) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  const body = await req.json().catch(() => ({}))
  const ids: string[] = Array.isArray(body?.productIds)
    ? body.productIds.map(String).filter(Boolean)
    : body?.productId
      ? [String(body.productId)]
      : []
  if (ids.length === 0) return NextResponse.json({ error: "productId required." }, { status: 400 })
  await withPg(async (c) => {
    for (const productId of ids.slice(0, 500)) {
      await c.query(
        `INSERT INTO public.customer_wishlist_items (tenant_id, customer_id, product_id)
         VALUES ($1, $2::uuid, $3)
         ON CONFLICT (tenant_id, customer_id, product_id) DO NOTHING`,
        [TENANT_ID(), who.customerId, productId],
      )
    }
  })
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: NextRequest) {
  const who = await sessionCustomer()
  if (!who) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  const body = await req.json().catch(() => ({}))
  const productId = body?.productId ? String(body.productId) : ""
  if (!productId) return NextResponse.json({ error: "productId required." }, { status: 400 })
  await withPg(async (c) => {
    await c.query(
      `DELETE FROM public.customer_wishlist_items
        WHERE tenant_id = $1 AND customer_id = $2::uuid AND product_id = $3`,
      [TENANT_ID(), who.customerId, productId],
    )
  })
  return NextResponse.json({ ok: true })
}
