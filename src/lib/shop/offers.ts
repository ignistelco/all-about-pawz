import "server-only"
import {
  listPromotions,
  listCoupons,
  type Promotion,
} from "@/lib/enterprise/promotions"

// ============================================================================
// shop/offers.ts — the PUBLIC offers list, derived from the real coupon /
// promotion stores (commerce_promotions + commerce_coupons) with the same
// claim rules the rest of the platform enforces:
//
//   • A promotion is an offer only while it is active, inside its window,
//     and under its usage cap.
//   • A coded offer is listed only when a PUBLIC claim coupon exists for
//     it (active, in-window, under its cap, not tied to one customer) —
//     an APPLY button that attaches a code checkout can't redeem would
//     be a dead button, so un-claimable promotions are not listed.
//   • Automatic promotions (is_automatic) are listed as automatic —
//     checkout applies the best one on its own, no code involved.
//   • bogo is excluded: no surface in the system can redeem it today
//     (the register refuses it too), so it is never promised here.
// ============================================================================

export type PublicOffer = {
  kind: "code" | "automatic"
  promotionId: string
  code: string | null
  name: string
  terms: string
  detail: string | null
  endsAt: string | null
}

const HONORABLE_TYPES = new Set([
  "percent_off",
  "percentage",
  "amount_off",
  "fixed",
  "fixed_amount",
  "set_price",
])

function trimNum(v: number | null | undefined): string {
  const n = Number(v || 0)
  return Number.isInteger(n) ? String(n) : n.toFixed(2)
}

function inWindow(start: string | null, end: string | null, now: number): boolean {
  if (start && new Date(start).getTime() > now) return false
  if (end && new Date(end).getTime() < now) return false
  return true
}

function underCap(usageLimit: number | null, usageCount: number): boolean {
  return usageLimit == null || Number(usageCount || 0) < Number(usageLimit)
}

function promotionIsLive(p: Promotion, now: number): boolean {
  return (
    p.active &&
    HONORABLE_TYPES.has(String(p.promotionType || "").toLowerCase()) &&
    inWindow(p.startAt, p.endAt, now) &&
    underCap(p.usageLimit, p.usageCount)
  )
}

function termsFor(p: Promotion): string {
  const t = String(p.promotionType || "").toLowerCase()
  if (t === "percent_off" || t === "percentage") return `${trimNum(p.value)}% OFF`
  if (t === "amount_off" || t === "fixed" || t === "fixed_amount") return `$${trimNum(p.value)} OFF`
  if (t === "set_price") return `Featured items at $${trimNum(p.value)}`
  return p.name
}

function detailFor(p: Promotion): string | null {
  const parts: string[] = []
  if (p.minimumSubtotal != null && Number(p.minimumSubtotal) > 0) {
    parts.push(`On orders of $${trimNum(p.minimumSubtotal)} or more`)
  }
  if (p.targets.length > 0) parts.push("On selected items")
  else if (parts.length === 0) parts.push("Applies to your whole bag")
  if (p.maximumDiscount != null && Number(p.maximumDiscount) > 0) {
    parts.push(`Up to $${trimNum(p.maximumDiscount)} off`)
  }
  return parts.length ? parts.join(" · ") : null
}

export async function listPublicOffers(): Promise<PublicOffer[]> {
  const [promotions, coupons] = await Promise.all([listPromotions(), listCoupons()])
  const now = Date.now()
  const byId = new Map(promotions.map((p) => [p.id, p]))
  const offers: PublicOffer[] = []
  const coveredPromotions = new Set<string>()

  // Automatic promotions first — they need no claim at all.
  for (const p of promotions) {
    if (!p.isAutomatic || !promotionIsLive(p, now)) continue
    offers.push({
      kind: "automatic",
      promotionId: p.id,
      code: null,
      name: p.name,
      terms: termsFor(p),
      detail: detailFor(p),
      endsAt: p.endAt,
    })
    coveredPromotions.add(p.id)
  }

  // Coded offers — one per promotion, claimed by its best public coupon
  // (the coupon whose code matches the promotion's own code wins, as the
  // admin deal form issues them as a pair).
  const claimable = new Map<string, { code: string; validTo: string | null }>()
  for (const c of coupons) {
    if (!c.promotionId || coveredPromotions.has(c.promotionId)) continue
    if (c.customerId) continue // a code issued to one customer is not a public offer
    if (c.status !== "active") continue
    if (!inWindow(c.validFrom, c.validTo, now)) continue
    if (!underCap(c.usageLimit, c.usageCount)) continue
    const promo = byId.get(c.promotionId)
    if (!promo || !promotionIsLive(promo, now)) continue
    const existing = claimable.get(c.promotionId)
    if (!existing || c.code.toUpperCase() === String(promo.code || "").toUpperCase()) {
      claimable.set(c.promotionId, { code: c.code, validTo: c.validTo })
    }
  }
  for (const [promotionId, claim] of claimable) {
    const promo = byId.get(promotionId)!
    const endsAt =
      promo.endAt && claim.validTo
        ? new Date(promo.endAt).getTime() < new Date(claim.validTo).getTime()
          ? promo.endAt
          : claim.validTo
        : (promo.endAt ?? claim.validTo)
    offers.push({
      kind: "code",
      promotionId,
      code: claim.code,
      name: promo.name,
      terms: termsFor(promo),
      detail: detailFor(promo),
      endsAt,
    })
  }

  return offers
}
