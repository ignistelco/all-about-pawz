import { NextRequest, NextResponse } from "next/server"
import { resolvePaypalConfig, capturePaypalOrder } from "@/lib/paypal"
import { finalizeQuickOrderPaid, QuickOrderError } from "@/lib/shop/quick-order"
import { sendPaymentReceipt } from "@/lib/email"

// POST /api/paypal/capture
// Body: { paypalOrderId, commerceOrderId }
// Captures the approved PayPal order, verifies the captured amount against
// the commerce order's recorded total, flips the order paid + writes the
// unified ledger row (lib/shop/quick-order finalize), and emails the
// receipt. Returns { ok, orderId }.
export async function POST(req: NextRequest) {
  const cfg = await resolvePaypalConfig()
  if (!cfg.enabled) {
    return NextResponse.json({ error: "PayPal is not available yet." }, { status: 503 })
  }

  const body = await req.json().catch(() => ({}))
  const paypalOrderId = String(body.paypalOrderId || "")
  const commerceOrderId = String(body.commerceOrderId || "")
  if (!paypalOrderId || !commerceOrderId) {
    return NextResponse.json({ error: "paypalOrderId and commerceOrderId are required." }, { status: 400 })
  }

  try {
    const capture = await capturePaypalOrder(paypalOrderId)
    if (capture.status !== "COMPLETED") {
      return NextResponse.json(
        { error: "PayPal did not complete this payment. Please try again." },
        { status: 402 },
      )
    }

    const finalized = await finalizeQuickOrderPaid({
      orderId: commerceOrderId,
      provider: "paypal",
      providerRef: capture.captureId || paypalOrderId,
      amountCents: capture.amountCents,
    })

    // Receipt — the PayPal path has no webhook, so the capture route sends
    // it (failure-isolated: a mail failure never un-pays an order).
    const receiptEmail = capture.payerEmail || finalized.email
    if (receiptEmail && finalized.totalCents != null) {
      await sendPaymentReceipt({
        customerId: finalized.customerId || undefined,
        email: receiptEmail,
        amount: `$${(finalized.totalCents / 100).toFixed(2)}`,
        type: "your All About Pawz order",
        bookingId: finalized.orderId,
      }).catch((e: any) => console.error("[paypal/capture] receipt failed:", e?.message))
    }

    return NextResponse.json({ ok: true, orderId: finalized.orderId })
  } catch (e: any) {
    if (e instanceof QuickOrderError) {
      return NextResponse.json({ error: e.message }, { status: e.status })
    }
    console.error("[paypal/capture] failed:", e?.message)
    return NextResponse.json({ error: "Could not complete the PayPal payment. Please try again." }, { status: 500 })
  }
}
