import { createHash } from "node:crypto"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { sendEmail } from "@/lib/email"
import { giftCardDeliveryHtml, giftCardPurchaseHtml } from "@/lib/email/templates/gift-cards"
import { getPublishedDesign } from "@/lib/gift-card-designs"

export const GIFT_CARD_MIN = 10
export const GIFT_CARD_MAX = 500

// ---------------------------------------------------------------------------
// REDEMPTION — a gift card is a tender at shop checkout. The checkout intent
// validates the card and records the intended application on the order
// (commerce_orders.metadata.gift_card = { card_id, last4, applied_cents,
// debited:false }); the balance is DEBITED only when the order is paid —
// redeemGiftCardForOrder() runs from every paid path (Stripe webhook
// mark-paid, PayPal finalize, and the in-route finalize when the card
// covers the whole total). It is idempotent: the order's debited flag
// flips in the same transaction as the balance write, under row locks,
// so webhook retries and racing finalizers can never debit twice.
// ---------------------------------------------------------------------------

export type GiftCardRow = {
  id: string
  cardNumber: string
  balanceCents: number
  status: string
}

/** Codes are typed by humans: case- and spacing-insensitive. */
export function normalizeCardNumber(raw: string): string {
  return String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "")
}

export async function getGiftCardByNumber(rawCode: string): Promise<GiftCardRow | null> {
  const code = normalizeCardNumber(rawCode)
  if (code.length < 8) return null
  const found = await withPg(async (client) => {
    const { rows } = await client.query(
      `SELECT id, card_number, balance, status FROM public.commerce_gift_cards
        WHERE tenant_id = $1
          AND replace(replace(upper(card_number), '-', ''), ' ', '') = $2
        LIMIT 1`,
      [TENANT_ID(), code],
    )
    return rows[0] || null
  })
  if (!found) return null
  return {
    id: String(found.id),
    cardNumber: String(found.card_number),
    balanceCents: Math.round(Number(found.balance) * 100),
    status: String(found.status),
  }
}

const SPENDABLE = new Set(["active", "partially_redeemed"])

/** Validate a card for checkout: spendable status and a live balance. */
export async function validateGiftCardForCheckout(
  rawCode: string,
): Promise<{ ok: true; card: GiftCardRow } | { ok: false; error: string }> {
  const card = await getGiftCardByNumber(rawCode)
  if (!card) return { ok: false, error: "That gift card code wasn't found." }
  if (!SPENDABLE.has(card.status)) {
    return { ok: false, error: "That gift card is no longer active." }
  }
  if (card.balanceCents <= 0) return { ok: false, error: "That gift card has no balance left." }
  return { ok: true, card }
}

/**
 * Debit the gift card recorded on a paid order. Returns the cents actually
 * debited (0 when the order carries no card, was already debited, or the
 * card is gone). Clamps to the card's live balance — the recorded
 * application was validated at intent time, but the balance is the truth
 * at debit time.
 */
export async function redeemGiftCardForOrder(orderId: string): Promise<{ debitedCents: number }> {
  if (!orderId) return { debitedCents: 0 }
  const result = await withPg(async (client) => {
    await client.query("BEGIN")
    try {
      // commerce_orders.id is TEXT (verified against the live schema) —
      // a $1::uuid cast makes the comparison throw "operator does not
      // exist: text = uuid". Compare as text.
      const ord = await client.query(
        `SELECT id, metadata FROM public.commerce_orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      )
      const order = ord.rows[0]
      if (!order) {
        await client.query("ROLLBACK")
        return { debitedCents: 0 }
      }
      const meta = (order.metadata || {}) as Record<string, any>
      const gc = meta.gift_card
      if (!gc || gc.debited || !gc.card_id || !(Number(gc.applied_cents) > 0)) {
        await client.query("COMMIT")
        return { debitedCents: 0 }
      }
      const cardRes = await client.query(
        `SELECT id, balance, status FROM public.commerce_gift_cards WHERE id = $1::uuid FOR UPDATE`,
        [String(gc.card_id)],
      )
      const card = cardRes.rows[0]
      if (!card) {
        await client.query("ROLLBACK")
        return { debitedCents: 0 }
      }
      const balanceBefore = Number(card.balance)
      const debit = Math.min(Number(gc.applied_cents) / 100, balanceBefore)
      if (debit > 0) {
        const balanceAfter = Math.round((balanceBefore - debit) * 100) / 100
        await client.query(
          `UPDATE public.commerce_gift_cards
              SET balance = $2,
                  status = CASE WHEN $2 <= 0 THEN 'redeemed' ELSE status END,
                  last_used_at = now()
            WHERE id = $1`,
          [card.id, balanceAfter],
        )
        await client.query(
          `INSERT INTO public.commerce_gift_card_transactions
             (gift_card_id, transaction_type, amount, balance_before, balance_after)
           VALUES ($1, 'redemption', $2, $3, $4)`,
          [card.id, debit, balanceBefore, balanceAfter],
        )
      }
      meta.gift_card = { ...gc, debited: true, debited_cents: Math.round(debit * 100) }
      await client.query(`UPDATE public.commerce_orders SET metadata = $2::jsonb WHERE id = $1`, [
        orderId,
        JSON.stringify(meta),
      ])
      await client.query("COMMIT")
      return { debitedCents: Math.round(debit * 100) }
    } catch (e) {
      await client.query("ROLLBACK")
      throw e
    }
  })
  return result ?? { debitedCents: 0 }
}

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
