import "server-only"
import { withPg } from "@/lib/crm/enterprise"
import {
  validateCoupon,
  findAutomaticPromotion,
  type PromoLine,
} from "@/lib/enterprise/promotions"

// ============================================================================
// shop/promo.ts — how the storefront honors offers, on the SAME machinery
// the POS register uses (enterprise/promotions):
//
//   • A code the customer attached (Offers page APPLY, or typed into the
//     bag) is validated by validateCoupon against the server-resolved bag
//     lines — status, windows, usage caps, promotion scope/minimum/cap.
//   • With no code attached, the single best AUTOMATIC promotion applies
//     on its own (findAutomaticPromotion) — POS parity (§2c of the
//     register transaction). A code always wins over an automatic deal;
//     the two never stack (one offer at a time).
//   • A code that cannot be honored REFUSES with a plain-language reason —
//     never a silent no-discount completion (the register aborts the sale
//     on an invalid coupon; checkout answers 400 the same way).
//   • Redemption is counted (usage_count on coupon + promotion) when the
//     order is created — recordShopRedemption mirrors the register.
// ============================================================================

export type ShopDiscount =
  | {
      applied: true
      kind: "coupon"
      discountCents: number
      couponId: string
      couponCode: string
      promotionId: string | null
      promotionName: string | null
    }
  | {
      applied: true
      kind: "automatic"
      discountCents: number
      couponId: null
      couponCode: null
      promotionId: string
      promotionName: string | null
    }
  | { applied: false; refusal: string | null }

// Validator messages that are already customer-safe pass through; the
// internal ones are translated to plain language here.
function plainRefusal(message: string | undefined, promotionType: string | null, hasPromotion: boolean): string {
  const m = String(message || "")
  if (/not found/i.test(m)) return "That code doesn't look right — check it and try again."
  if (!hasPromotion) return "That code doesn't carry a discount."
  if (promotionType === "bogo") {
    return "Buy-one-get-one offers are applied in the salon — this code can't be used online."
  }
  if (/no discount could be computed/i.test(m)) {
    return "This offer doesn't apply to the items in your bag."
  }
  return m || "This offer can't be applied to your bag."
}

export async function resolveShopDiscount(
  code: string | null,
  lines: PromoLine[],
  subtotalDollars: number,
): Promise<ShopDiscount> {
  const trimmed = String(code || "").trim()

  if (trimmed) {
    const v = await validateCoupon(trimmed, subtotalDollars, lines)
    if (!v.valid) {
      return {
        applied: false,
        refusal: plainRefusal(v.message, v.promotion?.promotionType ?? null, !!v.promotion),
      }
    }
    if (v.discount > 0 && v.coupon) {
      return {
        applied: true,
        kind: "coupon",
        discountCents: Math.round(v.discount * 100),
        couponId: v.coupon.id,
        couponCode: v.coupon.code,
        promotionId: v.promotion?.id ?? null,
        promotionName: v.promotion?.name ?? null,
      }
    }
    // Valid code, but the machinery computed no discount (bogo, a
    // stand-alone code with no promotion, or a scoped deal whose items
    // aren't in this bag) — refuse honestly rather than attach a
    // discount that will never land.
    return {
      applied: false,
      refusal: plainRefusal(v.message, v.promotion?.promotionType ?? null, !!v.promotion),
    }
  }

  // No code claimed: the single best automatic promotion applies on its
  // own — the same rule the register follows.
  const auto = await findAutomaticPromotion(lines).catch(() => null)
  if (auto && auto.discount > 0) {
    return {
      applied: true,
      kind: "automatic",
      discountCents: Math.round(auto.discount * 100),
      couponId: null,
      couponCode: null,
      promotionId: auto.promotion.id,
      promotionName: auto.promotion.name,
    }
  }
  return { applied: false, refusal: null }
}

// Count the redemption (usage_count on the coupon + the promotion) —
// the register does the same inside its sale transaction; the shop does
// it when the order carrying the discount is created.
export async function recordShopRedemption(
  d: Extract<ShopDiscount, { applied: true }>,
): Promise<void> {
  await withPg(async (client) => {
    if (d.couponId) {
      await client.query(
        `UPDATE public.commerce_coupons SET usage_count = usage_count + 1 WHERE id = $1`,
        [d.couponId],
      )
    }
    if (d.promotionId) {
      await client.query(
        `UPDATE public.commerce_promotions SET usage_count = usage_count + 1 WHERE id = $1`,
        [d.promotionId],
      )
    }
  })
}
