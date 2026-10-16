import { NextRequest, NextResponse } from "next/server"
import { resolveShopLines } from "@/lib/shop/checkout-lines"
import { resolveShopDiscount } from "@/lib/shop/promo"
import type { PromoLine } from "@/lib/enterprise/promotions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/shop/coupon/validate — the bag's promo quote.
//
// Body: { code: string, items: [{ productId, quantity }] }
//
// Resolves the bag SERVER-SIDE (the same line resolution checkout uses —
// prices are never taken from the client), then validates the code
// against the coupon machinery (enterprise/promotions.validateCoupon via
// shop/promo). This is a QUOTE only: no redemption is counted here —
// usage is recorded when the order is created at checkout.
//
// Answers 200 with { applied } for every ordinary outcome (including an
// honest refusal with a plain-language `message`), following the
// /api/shop/cart couponMessage pattern.
// ============================================================================

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const code = typeof body?.code === "string" ? body.code.trim() : ""
    const items: Array<{ productId?: unknown; id?: unknown; quantity?: unknown; qty?: unknown }> =
      Array.isArray(body?.items) ? body.items : []

    if (!code) {
      return NextResponse.json({ applied: false, message: "Enter a code first." })
    }
    if (items.length === 0) {
      return NextResponse.json({ applied: false, message: "Your bag is empty." })
    }

    const resolved = await resolveShopLines(items, { freeShipping: false })
    if (!resolved.ok) {
      return NextResponse.json({ applied: false, message: resolved.error })
    }

    const lines: PromoLine[] = resolved.lines.map((l) => ({
      catalogItemId: l.catalogItemId,
      quantity: l.quantity,
      unitPrice: (l.unitCents ?? 0) / 100,
    }))
    const subtotal = resolved.subtotalCents / 100
    const discount = await resolveShopDiscount(code, lines, subtotal)

    if (!discount.applied) {
      return NextResponse.json({
        applied: false,
        message: discount.refusal || "This offer can't be applied to your bag.",
        subtotal: resolved.subtotalCents,
      })
    }

    return NextResponse.json({
      applied: true,
      kind: discount.kind,
      code: discount.couponCode ?? undefined,
      label: discount.promotionName || discount.couponCode || code,
      discount: discount.discountCents / 100,
      discountCents: discount.discountCents,
      subtotal: resolved.subtotalCents,
      total: Math.max(0, resolved.subtotalCents - discount.discountCents),
    })
  } catch (e: any) {
    console.error("[POST /api/shop/coupon/validate]", e)
    return NextResponse.json(
      { applied: false, message: "We couldn't check that code — please try again." },
      { status: 500 },
    )
  }
}
