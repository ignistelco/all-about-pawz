import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { telemedSession } from "@/lib/telemedicine/session"
import { listOwnerProductOrders } from "@/lib/telemedicine/product-orders"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §8.5 — the owner's product orders, read off the
// commerce spine (commerce_orders + commerce_order_items) for the
// telemedicine billing page: the shop orders this owner placed —
// including anything bought off a §22.3 vet recommendation — beside
// their consult charges. Identity matching lives in the lib: the
// owner's shop customer id, CRM id, or account email on the order.

export async function GET() {
  const { identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  try {
    const payload = await withPg(async (client) => {
      const orders = await listOwnerProductOrders(client, {
        shopCustomerId: identity.shopCustomerId,
        crmCustomerId: identity.crmCustomerId,
        email: identity.email,
      })
      return { orders }
    })
    if (!payload) {
      return NextResponse.json(
        { error: "Something went wrong. Please try again." },
        { status: 500 },
      )
    }
    return NextResponse.json(payload)
  } catch {
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 },
    )
  }
}
