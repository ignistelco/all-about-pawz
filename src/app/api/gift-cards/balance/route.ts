import { NextRequest, NextResponse } from "next/server"
import { getGiftCardByNumber } from "@/lib/gift-cards"

// POST /api/gift-cards/balance { code } — the checkout's Apply button.
// A card number is the bearer credential (64-bit space, unguessable), so a
// balance check by code is the standard gift-card surface. Unknown and
// inactive codes get one generic answer — no oracle for which part failed.
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))
    const code = typeof body.code === "string" ? body.code : ""
    if (!code.trim()) {
      return NextResponse.json({ ok: false, error: "Enter a gift card code." }, { status: 400 })
    }
    const card = await getGiftCardByNumber(code)
    if (!card || (card.status !== "active" && card.status !== "partially_redeemed")) {
      return NextResponse.json({ ok: false, error: "That gift card code wasn't found or is no longer active." })
    }
    if (card.balanceCents <= 0) {
      return NextResponse.json({ ok: false, error: "That gift card has no balance left." })
    }
    return NextResponse.json({
      ok: true,
      balanceCents: card.balanceCents,
      last4: card.cardNumber.slice(-4),
    })
  } catch (err: any) {
    console.error("[gift-cards/balance]", err?.message)
    return NextResponse.json({ ok: false, error: "Could not check that gift card." }, { status: 500 })
  }
}
