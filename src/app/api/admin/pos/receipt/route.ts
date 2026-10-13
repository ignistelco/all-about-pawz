import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules"
import { generateReceiptPdf, emailReceipt, loadReceiptData } from "@/lib/enterprise/receipt"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/admin/pos/receipt — receipt PDF generation + email delivery.
// (Printing a receipt on this device's printer lives at
//  /api/admin/pos/receipt/print.)
//
//   GET  /api/admin/pos/receipt?saleId=...        → PDF file (application/pdf)
//   POST /api/admin/pos/receipt { saleId, email }  → email the receipt
// ============================================================================

// ---- GET: return the PDF file ----
export async function GET(req: NextRequest) {
  const tenant = resolveTenantId(req);
  const gate = await requireModuleApi("payments", "read")
  if (gate) return gate

  const saleId = req.nextUrl.searchParams.get("saleId")
  if (!saleId) return NextResponse.json({ error: "saleId required" }, { status: 400 })

  const data = await loadReceiptData(saleId, tenant)
  if (!data) return NextResponse.json({ error: "Sale not found" }, { status: 404 })

  const pdfBytes = await generateReceiptPdf(data)

  return new NextResponse(pdfBytes as unknown as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="receipt-${data.receiptNumber}.pdf"`,
    },
  })
}

// ---- POST: email the receipt ----
export async function POST(req: NextRequest) {
  const tenant = resolveTenantId(req);
  const gate = await requireModuleApi("payments", "write")
  if (gate) return gate

  const body = await req.json().catch(() => ({}))
  const { saleId, email } = body
  if (!saleId) return NextResponse.json({ error: "saleId required" }, { status: 400 })

  const data = await loadReceiptData(saleId, tenant)
  if (!data) return NextResponse.json({ error: "Sale not found" }, { status: 404 })

  const toEmail = email || data.customerEmail
  if (!toEmail) return NextResponse.json({ error: "No email address — provide one in the request body" }, { status: 400 })

  const result = await emailReceipt(data, toEmail)
  if (!result.ok) return NextResponse.json({ error: result.error || "Failed to email" }, { status: 500 })

  return NextResponse.json({ ok: true, emailed: toEmail })
}
