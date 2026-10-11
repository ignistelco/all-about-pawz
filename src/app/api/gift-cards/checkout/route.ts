import { NextRequest, NextResponse } from "next/server"
import Stripe from "stripe"
import { SITE_URL } from "@/lib/site-url"
import { GIFT_CARD_MIN, GIFT_CARD_MAX } from "@/lib/gift-cards"
import { getPublishedDesign } from "@/lib/gift-card-designs"

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const clip = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "")

export async function POST(request: NextRequest) {
  try {
    if (!process.env.STRIPE_SECRET_KEY) {
      return NextResponse.json({ error: "Payments are not configured" }, { status: 503 })
    }
    const body = await request.json().catch(() => ({}))
    const amount = Math.round(Number(body.amount) * 100)
    if (!Number.isFinite(amount) || amount < GIFT_CARD_MIN * 100 || amount > GIFT_CARD_MAX * 100) {
      return NextResponse.json({ error: `Amount must be between $${GIFT_CARD_MIN} and $${GIFT_CARD_MAX}` }, { status: 400 })
    }
    const recipientEmail = clip(body.recipientEmail, 200)
    if (!EMAIL_RE.test(recipientEmail)) {
      return NextResponse.json({ error: "Enter a valid recipient email" }, { status: 400 })
    }
    const buyerEmail = clip(body.buyerEmail, 200)
    const design = body.designId ? await getPublishedDesign(String(body.designId)) : null

    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      ...(EMAIL_RE.test(buyerEmail) ? { customer_email: buyerEmail } : {}),
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: amount,
            tax_behavior: "inclusive",
            product_data: { name: "All About Pawz Digital Gift Card" },
          },
        },
      ],
      metadata: {
        type: "gift_card",
        gift_amount_cents: String(amount),
        recipient_email: recipientEmail,
        recipient_name: clip(body.recipientName, 100),
        sender_name: clip(body.senderName, 100),
        gift_message: clip(body.message, 400),
        ...(design ? { design_id: design.id } : {}),
      },
      ui_mode: "embedded_page",
      return_url: `${SITE_URL}/gift-cards?purchased=1&session_id={CHECKOUT_SESSION_ID}`,
    })
    return NextResponse.json({ clientSecret: session.client_secret })
  } catch (err: any) {
    console.error("[gift-cards/checkout]", err?.message)
    return NextResponse.json({ error: "Could not start checkout" }, { status: 500 })
  }
}
