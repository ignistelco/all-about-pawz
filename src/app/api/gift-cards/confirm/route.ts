import { NextRequest, NextResponse } from "next/server"
import Stripe from "stripe"
import { issueGiftCardFromSession } from "@/lib/gift-cards"

// POST /api/gift-cards/confirm { sessionId } — verify-on-return issuance.
//
// Issuance originally depended on the Stripe webhook's
// checkout.session.completed alone: if that event never lands, a PAID
// gift card is never issued (production carried zero issued Stripe cards
// while the purchase door itself worked). This route is the second,
// independent path — the same verify-on-read pattern the Bath Club
// signup verifier runs: the buyer returns to /gift-cards?purchased=1
// with the session id, we ask Stripe directly whether it paid, and issue
// from the session. Idempotent (deterministic card number per session),
// so the webhook racing us is safe.
export async function POST(request: NextRequest) {
  try {
    if (!process.env.STRIPE_SECRET_KEY) {
      return NextResponse.json({ ok: false, error: "Payments are not configured" }, { status: 503 })
    }
    const body = await request.json().catch(() => ({}))
    const sessionId = typeof body.sessionId === "string" ? body.sessionId.trim() : ""
    if (!sessionId.startsWith("cs_")) {
      return NextResponse.json({ ok: false, error: "Missing checkout session." }, { status: 400 })
    }
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
    const session = await stripe.checkout.sessions.retrieve(sessionId).catch(() => null)
    if (!session || session.metadata?.type !== "gift_card") {
      return NextResponse.json({ ok: false, error: "That checkout isn't a gift card purchase." }, { status: 400 })
    }
    if (session.payment_status !== "paid") {
      return NextResponse.json({ ok: false, pending: true, error: "Payment hasn't completed yet." })
    }
    const issued = await issueGiftCardFromSession(session as any)
    if (!issued) {
      return NextResponse.json({ ok: false, error: "That purchase couldn't be issued as a gift card." }, { status: 422 })
    }
    return NextResponse.json({ ok: true, issued: issued.created, cardNumber: issued.cardNumber })
  } catch (err: any) {
    console.error("[gift-cards/confirm]", err?.message)
    return NextResponse.json({ ok: false, error: "Could not confirm the purchase." }, { status: 500 })
  }
}
