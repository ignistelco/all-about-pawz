import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/pawz-auth"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"

export const dynamic = "force-dynamic"

// Gift cards the signed-in person received or bought, matched by email.
// Guests can buy without an account; the card shows up here as soon as
// they sign in with the same address.
export async function GET() {
  const payload = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value)
  const email = payload?.email?.toLowerCase()
  if (!email) return NextResponse.json({ error: "Sign in required." }, { status: 401 })

  const rows = await withPg(async (c) => {
    const { rows } = await c.query(
      `SELECT gc.id, gc.card_number, gc.initial_value, gc.balance, gc.status, gc.issued_at,
              gc.recipient_name, gc.recipient_email, gc.sender_name, gc.gift_message,
              (lower(gc.recipient_email) = $2) AS received,
              d.image_url AS design_url
         FROM public.commerce_gift_cards gc
         LEFT JOIN public.commerce_gift_card_designs d ON d.id = gc.design_id
        WHERE gc.tenant_id = $1 AND (lower(gc.recipient_email) = $2 OR lower(gc.purchaser_email) = $2)
        ORDER BY gc.issued_at DESC
        LIMIT 100`,
      [TENANT_ID(), email],
    )
    return rows
  })
  return NextResponse.json({
    cards: (rows || []).map((r: any) => ({
      id: r.id,
      cardNumber: r.card_number,
      initialValue: Number(r.initial_value),
      balance: Number(r.balance),
      status: r.status,
      issuedAt: r.issued_at,
      recipientName: r.recipient_name,
      senderName: r.sender_name,
      message: r.gift_message,
      received: r.received,
      designUrl: r.design_url,
    })),
  })
}
