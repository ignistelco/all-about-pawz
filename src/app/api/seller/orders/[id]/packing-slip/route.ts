import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import { sellerSectionGuard } from "@/lib/sellers/api-context"
import { buildPrintDocument } from "@/lib/printing/document"
import { PACKING_SLIP_CSS, packingSlipBody } from "@/lib/printing/packing-slip"
import { getPrinterSettings } from "@/lib/printing/settings"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

async function authedEmail(): Promise<string | null> {
  const store = await cookies()
  const payload = verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value)
  return payload ? ((payload as any).email || "") : null
}

// GET /api/seller/orders/[id]/packing-slip — the seller-scoped twin of
// the admin packing slip: the same shared print document (packingSlipBody
// + the tenant's printer settings), scoped to the signed-in seller's OWN
// orders (metadata seller_id, the same ownership rule the label route
// enforces). Before this route existed the slip was admin-only, so a
// seller packing an order had the label but no slip to put in the box.
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await sellerSectionGuard("orders")
  if (denied) return denied

  const email = await authedEmail()
  if (!email) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
  }
  const { id } = await params
  if (!id) {
    return NextResponse.json({ error: "Missing order id" }, { status: 400 })
  }
  const tenant = TENANT_ID()
  const settings = await getPrinterSettings(tenant)

  const body = await withPg(async (c) => {
    const s = await c.query(
      `SELECT id FROM public.sellers
        WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1`,
      [tenant, email],
    )
    const sellerId = s.rows[0]?.id
    if (!sellerId) return null
    const own = await c.query(
      `SELECT id FROM public.commerce_orders
        WHERE id::text = $1 AND metadata->>'seller_id' = $2 LIMIT 1`,
      [id, String(sellerId)],
    )
    if (!own.rows.length) return null
    return packingSlipBody(c, tenant, id)
  })

  if (!body) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 })
  }

  const html = buildPrintDocument({
    title: `Packing Slip ${id.slice(0, 8)}`,
    docType: "document",
    settings,
    bodyHtml: body,
    extraCss: PACKING_SLIP_CSS,
  })

  return new NextResponse(html, {
    headers: { "Content-Type": "text/html" },
  })
}
