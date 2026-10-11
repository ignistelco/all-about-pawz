import { createHash } from "node:crypto"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { sendEmail } from "@/lib/email"
import { giftCardDeliveryHtml, giftCardPurchaseHtml } from "@/lib/email/templates/gift-cards"
import { getPublishedDesign } from "@/lib/gift-card-designs"

export const GIFT_CARD_MIN = 10
export const GIFT_CARD_MAX = 500

// Deterministic from the Stripe session id so a replayed webhook can never
// issue a second card.
export function cardNumberForSession(sessionId: string): string {
  const h = createHash("sha256").update(`gc:${sessionId}`).digest("hex").toUpperCase()
  return `AAP-${h.slice(0, 4)}-${h.slice(4, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}`
}

export async function issueGiftCardFromSession(session: {
  id: string
  amount_subtotal?: number | null
  amount_total?: number | null
  metadata?: Record<string, string> | null
  customer_details?: { email?: string | null } | null
}): Promise<{ cardNumber: string; created: boolean } | null> {
  const md = session.metadata || {}
  const value = Number(md.gift_amount_cents) / 100
  if (!Number.isFinite(value) || value < GIFT_CARD_MIN || value > GIFT_CARD_MAX) return null
  const cardNumber = cardNumberForSession(session.id)
  const tenant = TENANT_ID()
  const design = md.design_id ? await getPublishedDesign(md.design_id) : null
  const buyerEmail = session.customer_details?.email || (session as any).customer_email || ""
  const recipientEmail = md.recipient_email || buyerEmail || ""

  const created = await withPg(async (client) => {
    await client.query("BEGIN")
    try {
      const { rows } = await client.query(
        `INSERT INTO public.commerce_gift_cards
           (tenant_id, card_number, initial_value, balance, status, card_format,
            recipient_name, recipient_email, sender_name, gift_message, design_id, purchaser_email)
         VALUES ($1,$2,$3,$3,'active','digital',$4,$5,$6,$7,$8,$9)
         ON CONFLICT (tenant_id, card_number) DO NOTHING
         RETURNING id`,
        [tenant, cardNumber, value, md.recipient_name || null, recipientEmail || null, md.sender_name || null, md.gift_message || null, design?.id || null, buyerEmail || null],
      )
      if (rows.length) {
        await client.query(
          `INSERT INTO public.commerce_gift_card_transactions
             (gift_card_id, transaction_type, amount, balance_before, balance_after)
           VALUES ($1,'purchase',$2,0,$2)`,
          [rows[0].id, value],
        )
      }
      await client.query("COMMIT")
      return rows.length > 0
    } catch (e) {
      await client.query("ROLLBACK")
      throw e
    }
  })
  if (created === null || created === undefined) throw new Error("gift card insert failed")

  if (created && recipientEmail) {
    await sendEmail({
      to: recipientEmail,
      template: "gift_card_delivery",
      subject: `${md.sender_name || "Someone"} sent you an All About Pawz gift card`,
      html: giftCardDeliveryHtml({
        recipientName: md.recipient_name || undefined,
        senderName: md.sender_name || "Someone special",
        amount: `$${value.toFixed(2)}`,
        cardNumber,
        message: md.gift_message || undefined,
        designUrl: design?.imageUrl,
      }),
    }).catch((e) => console.error("[gift-cards] email failed:", e?.message))
  }

  if (created && buyerEmail && buyerEmail.toLowerCase() !== recipientEmail.toLowerCase()) {
    await sendEmail({
      to: buyerEmail,
      template: "gift_card_purchase_confirmation",
      subject: "Your All About Pawz gift card is on its way",
      html: giftCardPurchaseHtml({
        amount: `$${value.toFixed(2)}`,
        recipientName: md.recipient_name || undefined,
        recipientEmail,
        cardNumber,
        designUrl: design?.imageUrl,
      }),
    }).catch((e) => console.error("[gift-cards] buyer email failed:", e?.message))
  }
  return { cardNumber, created }
}
