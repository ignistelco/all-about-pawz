import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { pgQuery } from "@/lib/pg"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import { sellerSectionGuard } from "@/lib/sellers/api-context"
import type { SellerQueryFn } from "@/lib/sellers/attribution"
import { buildPrintDocument, escapeHtml } from "@/lib/printing/document"
import { labelImgStyle } from "@/lib/printing/geometry"
import { getPrinterSettings } from "@/lib/printing/settings"
import { resolveLabelPrint } from "@/lib/fulfillment/label-core"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/seller/packages/[id]/label-print — print (or REPRINT) the
// carrier's own label file for one of the seller's packages
// (contract step 9; the SA-44 separation, package-scoped). This route
// NEVER buys: it serves the stored file — PDF → redirect to the
// carrier PDF; image → the tenant's label print document; no stored
// file → an honest page saying so.
// ============================================================================

async function authedEmail(): Promise<string | null> {
  const store = await cookies()
  const payload = verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value)
  return payload ? ((payload as any).email || "") : null
}

const q: SellerQueryFn = async (sql, params) =>
  (await pgQuery(sql, params as any[])) as Record<string, unknown>[]

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await sellerSectionGuard("orders")
  if (denied) return denied
  const email = await authedEmail()
  if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
  const { id } = await params
  if (!id) return NextResponse.json({ error: "Missing package id" }, { status: 400 })
  const tenant = TENANT_ID()

  const sellerRows = await q(
    `SELECT id::text AS id FROM public.sellers WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1`,
    [tenant, email],
  )
  const sellerId = sellerRows[0]?.id ? String(sellerRows[0].id) : null
  if (!sellerId) return NextResponse.json({ error: "Seller not found" }, { status: 404 })

  const { probeLabelStore, loadPackageForLabel } = await import("@/lib/fulfillment/label")
  if (!(await probeLabelStore(q))) {
    return NextResponse.json(
      { error: "label_store_not_installed", message: "Package labels are not enabled yet." },
      { status: 503 },
    )
  }
  const pkg = await loadPackageForLabel(q, tenant, id, { sellerId })
  if (!pkg) return NextResponse.json({ error: "Package not found" }, { status: 404 })

  const settings = await getPrinterSettings(tenant)
  const print = resolveLabelPrint(pkg, { kind: "seller", sellerId })
  if (print.ok) {
    if (/\.pdf($|\?)/i.test(print.labelUrl)) {
      return NextResponse.redirect(print.labelUrl)
    }
    const html = buildPrintDocument({
      title: `Shipping Label ${print.trackingNumber || ""}`,
      docType: "label",
      settings,
      bodyHtml: `<img src="${escapeHtml(print.labelUrl)}" alt="Carrier shipping label" style="${labelImgStyle(settings)}" />`,
    })
    return new NextResponse(html, { headers: { "Content-Type": "text/html" } })
  }

  const html = buildPrintDocument({
    title: `Shipping Label ${id.slice(0, 8)}`,
    docType: "label",
    settings,
    bodyHtml: `
  <div style="font-family:-apple-system,sans-serif;padding:24px;max-width:420px;">
    <h1 style="font-size:18px;margin:0 0 8px;">No label file to print</h1>
    <p style="font-size:13px;color:#444;line-height:1.6;">${escapeHtml(print.message)}</p>
    <p style="font-size:13px;color:#444;line-height:1.6;">
      Labels print from the carrier's own file — buy the label for this package and the stored file will print here.
    </p>
  </div>`,
  })
  return new NextResponse(html, { headers: { "Content-Type": "text/html" } })
}
