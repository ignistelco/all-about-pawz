import "server-only"

// ---------------------------------------------------------------------------
// shop/checkout-quote.ts — the server-canonical checkout quote
// (Marketplace Closed-Loop Contract, addendum steps 4–5).
//
// buildCheckoutQuote is the ONE place a shop checkout total is
// computed for the custom checkout page:
//   lines     — resolveShopLines (server-verified prices; the same
//               resolver the coupon endpoint uses, so a quoted
//               discount and the charged discount can never drift)
//   grouping  — resolveLineSellers (the attribution writer's own
//               two-legged resolution) → one fulfillment group per
//               seller + origin (ship_from_addresses)
//   shipping  — Shippo rating per group via lib/shippo.shippoRates,
//               which scopes by sellerId: on the gray-label branch
//               that resolves the seller's connected Shippo account
//               through resolveShippoAuth (the ONE credential gate);
//               house scope rates on the platform key. A group that
//               cannot rate is marked unavailable with the reason —
//               NEVER a fabricated $0 "complimentary" option.
//   discount  — resolveShopDiscount (enterprise promotions/coupons)
//   gift card — validateGiftCardForCheckout (a tender, after discount
//               and shipping; debited only at paid time)
//   tax       — Stripe Tax (lib/shop/checkout-tax.ts), calculated
//               server-side against the full delivery address
//               (pickup: the head-office address). The account's
//               tax_behavior, read from Stripe Tax settings at
//               runtime, decides whether the figure is the included
//               portion of the total (inclusive) or an amount added
//               on top (exclusive). An unanswered engine FAILS the
//               quote — no checkout ever charges without its tax.
//
// The result is stamped with a revision (checkout-quote-core). The
// attempt endpoint recomputes this quote from the raw inputs and
// compares revisions before any money moves.
// ---------------------------------------------------------------------------

import { pgQuery, pgQueryStrict } from "@/lib/pg"
import { resolveTenantId } from "@/lib/tenant-id"
import { resolveShopLines } from "@/lib/shop/checkout-lines"
import { resolveShopDiscount } from "@/lib/shop/promo"
import type { PromoLine } from "@/lib/enterprise/promotions"
import { validateGiftCardForCheckout, type GiftCardRow } from "@/lib/gift-cards"
import type { ShopDiscount } from "@/lib/shop/promo"
import { hasFreeShipping } from "@/lib/shipping-club"
import { getDefaultShipFrom } from "@/lib/shipping/ship-from"
import { shippoRates, type ShippoRate } from "@/lib/shippo"
import { resolveLineSellers, type LineSeller } from "@/lib/sellers/order-split"
import { TaxEngineError, calculateQuoteTax } from "@/lib/shop/checkout-tax"
import type { QuoteTaxResult } from "@/lib/shop/checkout-tax-core"
import {
  classifyServiceTier,
  computeQuoteTotals,
  etaLabelFor,
  groupKeyFor,
  quoteRevisionFor,
  rateKeyFor,
  TIER_ORDER,
  type CheckoutQuote,
  type QuoteGroup,
  type QuoteRateOption,
} from "@/lib/shop/checkout-quote-core"

const TENANT_ID = resolveTenantId()
const QUOTE_TTL_MS = 15 * 60 * 1000
const HOUSE_SELLER_NAME = "All About Pawz"

export type CheckoutQuoteInput = {
  items: Array<{ productId?: unknown; id?: unknown; quantity?: unknown; qty?: unknown }>
  deliveryMethod: "ship" | "pickup"
  email: string
  address: {
    address: string
    addressLine2?: string
    city: string
    state: string
    postalCode: string
  } | null
  couponCode: string | null
  giftCardCode: string | null
  /** groupKey → rateKey chosen by the shopper. Absent/invalid picks
   *  fall back to the group's default (cheapest Ground option). */
  selections?: Record<string, string> | null
}

export type CheckoutQuoteResult =
  | {
      ok: true
      quote: CheckoutQuote
      /** Server-only companions the attempt pipeline writes with
       *  (coupon id, redemption, gift-card row). The quote API route
       *  never serializes these — the public quote above is the whole
       *  client contract. */
      internals: { discount: ShopDiscount; giftCardRow: GiftCardRow | null }
    }
  | { ok: false; status: number; error: string }

type ParcelDims = { weightLb: number; lengthIn: number; widthIn: number; heightIn: number }

function toLb(weight: number, uom: string | null): number {
  if (!Number.isFinite(weight) || weight <= 0) return 0
  switch ((uom || "lb").toLowerCase()) {
    case "oz":
      return weight / 16
    case "kg":
      return weight * 2.20462
    case "g":
      return weight / 453.592
    default:
      return weight
  }
}

function toIn(v: number, uom: string | null): number {
  if (!Number.isFinite(v) || v <= 0) return 0
  return (uom || "in").toLowerCase() === "cm" ? v / 2.54 : v
}

/** Per-catalog-item parcel data from the SKU record (the sellable
 *  unit carries weight + dimensions). Missing data falls back to the
 *  same defaults the Shippo layer itself uses (1 lb unit weight at
 *  aggregation time, 12×9×4 in). */
async function parcelsForItems(
  catalogItemIds: string[],
): Promise<Map<string, { weightLb: number; lengthIn: number; widthIn: number; heightIn: number }>> {
  const out = new Map<string, { weightLb: number; lengthIn: number; widthIn: number; heightIn: number }>()
  const ids = [...new Set(catalogItemIds.filter(Boolean))]
  if (ids.length === 0) return out
  const rows = await pgQuery<{
    catalog_item_id: string
    weight: number | null
    weight_uom: string | null
    length: number | null
    width: number | null
    height: number | null
    dimension_uom: string | null
  }>(
    `SELECT ci.id::text AS catalog_item_id, es.weight, es.weight_uom,
            es.length, es.width, es.height, es.dimension_uom
       FROM commerce_catalog_items ci
       JOIN erp_product_skus es ON es.id = ci.sku_id
      WHERE ci.id = ANY($1::uuid[])`,
    [ids],
  )
  for (const r of rows) {
    out.set(r.catalog_item_id, {
      weightLb: toLb(Number(r.weight), r.weight_uom),
      lengthIn: toIn(Number(r.length), r.dimension_uom),
      widthIn: toIn(Number(r.width), r.dimension_uom),
      heightIn: toIn(Number(r.height), r.dimension_uom),
    })
  }
  return out
}

async function sellerNames(sellerIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const ids = [...new Set(sellerIds.filter(Boolean))]
  if (ids.length === 0) return out
  const rows = await pgQuery<{ id: string; display_name: string | null }>(
    `SELECT id::text AS id, display_name FROM public.sellers WHERE id = ANY($1::uuid[])`,
    [ids],
  )
  for (const r of rows) if (r.display_name) out.set(r.id, r.display_name)
  return out
}

function normalizeRates(rates: ShippoRate[]): QuoteRateOption[] {
  const byKey = new Map<string, QuoteRateOption>()
  for (const r of rates) {
    const key = rateKeyFor(r.provider, r.service)
    const opt: QuoteRateOption = {
      rateKey: key,
      provider: r.provider,
      service: r.service,
      tier: classifyServiceTier(r.service, r.days),
      cents: r.cents,
      days: r.days,
      etaLabel: etaLabelFor(r.days) ?? (r.days != null ? `Estimated ${r.days} days` : "Delivery timing confirmed when your label is created"),
    }
    const prev = byKey.get(key)
    if (!prev || opt.cents < prev.cents) byKey.set(key, opt)
  }
  return [...byKey.values()].sort(
    (a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.cents - b.cents,
  )
}

export async function buildCheckoutQuote(input: CheckoutQuoteInput): Promise<CheckoutQuoteResult> {
  const isPickup = input.deliveryMethod === "pickup"
  const email = (input.email || "").trim().toLowerCase()

  // Free Shipping Club / Bath Club: the line resolver credits baked-in
  // shipping back per unit (existing behavior), and the rated shipping
  // below is waived at the quote level for members — rated amount
  // shown, charged $0, never described as "complimentary".
  const freeShippingClub = email ? await hasFreeShipping(email).catch(() => false) : false

  const resolved = await resolveShopLines(input.items, { freeShipping: freeShippingClub })
  if (!resolved.ok) return { ok: false, status: resolved.status, error: resolved.error }
  const lines = resolved.lines
  const subtotalCents = resolved.subtotalCents

  // --- Fulfillment grouping: seller (attribution resolution) + origin.
  const strictQ = (sql: string, params: unknown[]) => pgQueryStrict<Record<string, unknown>>(sql, params)
  const lineSellers = await resolveLineSellers(
    strictQ,
    TENANT_ID,
    lines.map((l) => l.productId),
  ).catch(() => new Map<string, LineSeller>())
  const sellerIdOf = (productId: string): string | null => {
    const ls = lineSellers.get(productId)
    return ls?.kind === "seller" ? ls.sellerId : null
  }
  const names = await sellerNames(lines.map((l) => sellerIdOf(l.productId)).filter((x): x is string => !!x))
  const parcels = await parcelsForItems(lines.map((l) => l.catalogItemId).filter((x): x is string => !!x))

  type GroupDraft = {
    sellerId: string | null
    sellerName: string
    origin: QuoteGroup["origin"]
    originZip: string | null
    parcel: ParcelDims
    lineProductIds: string[]
  }
  const drafts = new Map<string, GroupDraft>()
  const lineGroupKey = new Map<string, string>()
  for (const line of lines) {
    const sellerId = sellerIdOf(line.productId)
    const originRow = isPickup ? null : await getDefaultShipFrom(TENANT_ID, sellerId).catch(() => null)
    const origin = originRow
      ? { name: originRow.name, city: originRow.city, state: originRow.state, zip: originRow.zip }
      : null
    const key = groupKeyFor(sellerId, origin?.zip ?? null)
    lineGroupKey.set(line.productId, key)
    let draft = drafts.get(key)
    if (!draft) {
      draft = {
        sellerId,
        sellerName: sellerId ? names.get(sellerId) || "Seller" : HOUSE_SELLER_NAME,
        origin,
        originZip: origin?.zip ?? null,
        parcel: { weightLb: 0, lengthIn: 12, widthIn: 9, heightIn: 4 },
        lineProductIds: [],
      }
      drafts.set(key, draft)
    }
    draft.lineProductIds.push(line.productId)
    const p = line.catalogItemId ? parcels.get(line.catalogItemId) : undefined
    const unitWeight = p && p.weightLb > 0 ? p.weightLb : 1
    draft.parcel.weightLb += unitWeight * line.quantity
    if (p) {
      draft.parcel.lengthIn = Math.max(draft.parcel.lengthIn, p.lengthIn || 12)
      draft.parcel.widthIn = Math.max(draft.parcel.widthIn, p.widthIn || 9)
      draft.parcel.heightIn = Math.max(draft.parcel.heightIn, p.heightIn || 4)
    }
  }

  // --- Rating per group (ship only). Each group rates on its own
  // scope: shippoRates takes the sellerId, so the gray-label gate
  // (resolveShippoAuth, when that branch is in the tree) prices a
  // connected seller's group on the SELLER's Shippo account and the
  // house group on the platform key.
  const toZip = (input.address?.postalCode || "").replace(/\D/g, "").slice(0, 5)
  const groups: QuoteGroup[] = []
  for (const [groupKey, draft] of drafts) {
    const base: QuoteGroup = {
      groupKey,
      sellerId: draft.sellerId,
      sellerName: draft.sellerName,
      origin: draft.origin,
      parcel: {
        weightLb: Math.round(draft.parcel.weightLb * 100) / 100,
        lengthIn: draft.parcel.lengthIn,
        widthIn: draft.parcel.widthIn,
        heightIn: draft.parcel.heightIn,
      },
      lineProductIds: draft.lineProductIds,
      options: [],
      selectedRateKey: null,
      shippingCents: 0,
      ratedCents: null,
      unavailable: null,
    }
    if (isPickup) {
      groups.push(base)
      continue
    }
    if (!/^\d{5}$/.test(toZip)) {
      base.unavailable = "Enter your 5-digit ZIP code to rate shipping for this order."
      groups.push(base)
      continue
    }
    if (!draft.origin) {
      base.unavailable =
        draft.sellerId != null
          ? `${draft.sellerName} hasn't set a shipping origin yet, so this part of your order can't be rated. Choose pickup, or remove those items to check out the rest.`
          : "Our shipping origin isn't set, so shipping can't be rated right now. Choose pickup to continue."
      groups.push(base)
      continue
    }
    try {
      const rates = await shippoRates({
        toZip,
        weightLb: base.parcel.weightLb,
        lengthIn: base.parcel.lengthIn,
        widthIn: base.parcel.widthIn,
        heightIn: base.parcel.heightIn,
        tenantId: TENANT_ID,
        sellerId: draft.sellerId ?? undefined,
      })
      base.options = normalizeRates(rates)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      base.unavailable =
        msg === "shippo_not_configured"
          ? "Shipping rating isn't configured yet. Choose pickup to continue."
          : msg === "shippo_seller_not_connected"
            ? `${draft.sellerName} hasn't connected their shipping account yet, so this part of your order can't be rated. Choose pickup, or remove those items to check out the rest.`
            : msg === "shippo_no_rates"
              ? `No carrier rates came back for ZIP ${toZip} for this part of your order. Check the ZIP, or choose pickup.`
              : "Shipping couldn't be rated for this part of your order. Check the ZIP, or choose pickup."
    }
    if (!base.unavailable && base.options.length === 0) {
      base.unavailable = `No carrier rates came back for ZIP ${toZip} for this part of your order. Check the ZIP, or choose pickup.`
    }
    if (base.options.length > 0) {
      const wanted = input.selections?.[groupKey]
      const chosen =
        base.options.find((o) => o.rateKey === wanted) ??
        base.options.find((o) => o.tier === "ground") ??
        base.options[0]
      base.selectedRateKey = chosen.rateKey
      base.ratedCents = chosen.cents
      base.shippingCents = freeShippingClub ? 0 : chosen.cents
    }
    groups.push(base)
  }

  const shippingComplete = isPickup || groups.every((g) => !g.unavailable && g.selectedRateKey != null)
  const shippingCents = isPickup ? 0 : groups.reduce((sum, g) => sum + (g.unavailable ? 0 : g.shippingCents), 0)

  // --- Discount (same machinery + refusal semantics as checkout).
  const promoLines: PromoLine[] = lines.map((l) => ({
    catalogItemId: l.catalogItemId,
    quantity: l.quantity,
    unitPrice: (l.unitCents ?? 0) / 100,
  }))
  const discount = await resolveShopDiscount(input.couponCode, promoLines, subtotalCents / 100)
  const discountCents = discount.applied ? discount.discountCents : 0
  const discountRefusal = !discount.applied ? discount.refusal : null

  // --- Gift card tender (validated live; clamped by computeQuoteTotals).
  let giftCard: CheckoutQuote["giftCard"] = null
  let giftCardRefusal: string | null = null
  let giftCardRow: GiftCardRow | null = null
  if (input.giftCardCode) {
    const v = await validateGiftCardForCheckout(input.giftCardCode)
    if (!v.ok) giftCardRefusal = v.error
    else {
      giftCardRow = v.card
      giftCard = { last4: v.card.cardNumber.slice(-4), balanceCents: v.card.balanceCents }
    }
  }

  // --- Tax (Stripe Tax): calculated on the discounted lines + the
  // charged shipping, against the full delivery address (pickup:
  // the head-office address the engine resolves). An unanswered
  // engine fails the quote (TaxEngineError → 503) — a checkout that
  // cannot compute tax never charges without it. The one null-tax
  // state is a SHIP quote with no delivery address yet: display
  // only, never chargeable — the attempt endpoint requires the
  // address, recomputes WITH tax, and the revision lock forces the
  // taxed quote on the shopper before any money moves.
  let tax: QuoteTaxResult | null = null
  if (isPickup || input.address) {
    try {
      tax = await calculateQuoteTax({
        lines: lines.map((l) => ({
          productId: l.productId,
          catalogItemId: l.catalogItemId,
          sellerId: sellerIdOf(l.productId),
          quantity: l.quantity,
          lineTotalCents: (l.unitCents ?? 0) * l.quantity,
        })),
        discountCents,
        shippingCents,
        delivery: isPickup
          ? { kind: "pickup" }
          : {
              kind: "ship",
              address: {
                line1: input.address!.address,
                line2: input.address!.addressLine2 || "",
                city: input.address!.city,
                state: input.address!.state,
                postalCode: input.address!.postalCode,
              },
            },
      })
    } catch (e) {
      if (e instanceof TaxEngineError) {
        return { ok: false, status: e.status, error: e.message }
      }
      throw e
    }
  }
  const taxBasisZip =
    tax?.basis.postalCode || (/^\d{5}$/.test(toZip) ? toZip : "")

  const totals = computeQuoteTotals({
    subtotalCents,
    discountCents,
    shippingCents,
    giftCardBalanceCents: giftCard ? giftCard.balanceCents : null,
    taxCents: tax?.taxCents ?? 0,
    taxBehavior: tax?.taxBehavior ?? "inclusive",
  })

  const now = new Date()
  const revision = quoteRevisionFor({
    items: lines.map((l) => ({ productId: l.productId, quantity: l.quantity })),
    deliveryMethod: input.deliveryMethod,
    email,
    address: isPickup || !input.address
      ? null
      : {
          line1: input.address.address,
          line2: input.address.addressLine2 || "",
          city: input.address.city,
          state: input.address.state,
          postalCode: input.address.postalCode,
        },
    couponCode: input.couponCode,
    giftCardCode: input.giftCardCode,
    selections: groups
      .filter((g) => g.selectedRateKey)
      .map((g) => ({ groupKey: g.groupKey, rateKey: g.selectedRateKey as string, cents: g.ratedCents ?? 0 })),
    subtotalCents,
    discountCents,
    shippingCents,
    taxCents: tax?.taxCents ?? 0,
    taxBehavior: tax?.taxBehavior ?? "inclusive",
    giftCardAppliedCents: totals.giftCardAppliedCents,
    totalCents: totals.totalCents,
    dueCents: totals.dueCents,
  })

  // --- Thumbnail fallback: a line whose own catalog item carries no
  // media still shows the product's photo when a sibling record has
  // one — variants of one ERP product share photography, and CJ
  // family records share the family's. Resolved here, in the quote
  // payload, so every surface rendering the quote (the summary rail
  // above all) gets the same image. Failure-isolated: a fallback
  // miss leaves the line imageless (the rail draws its paw
  // placeholder), never fails the quote. The revision above is
  // computed from prices/inputs only, so images never stale a quote.
  const imageless = lines.filter((l) => !l.image && l.catalogItemId)
  if (imageless.length > 0) {
    try {
      const ids = [...new Set(imageless.map((l) => l.catalogItemId as string))]
      const rows = await pgQuery<{ catalog_item_id: string; image: string | null }>(
        `SELECT ci.id::text AS catalog_item_id,
                (SELECT mm.url FROM commerce_product_media mm
                  WHERE mm.catalog_item_id IN (
                    SELECT sib.id FROM commerce_catalog_items sib
                    JOIN erp_product_skus es1 ON es1.id = sib.sku_id
                    JOIN erp_product_skus es0 ON es0.product_id = es1.product_id
                    WHERE es0.id = ci.sku_id
                    UNION
                    SELECT sib2.id FROM commerce_catalog_items sib2
                    WHERE COALESCE(sib2.metadata->>'cj_pid', sib2.metadata->>'family_key') IS NOT NULL
                      AND COALESCE(sib2.metadata->>'cj_pid', sib2.metadata->>'family_key')
                        = COALESCE(ci.metadata->>'cj_pid', ci.metadata->>'family_key')
                  )
                  ORDER BY mm.is_primary DESC, mm.sort_order ASC NULLS LAST
                  LIMIT 1) AS image
           FROM commerce_catalog_items ci
          WHERE ci.id = ANY($1::uuid[])`,
        [ids],
      )
      const byId = new Map(rows.filter((r) => r.image).map((r) => [r.catalog_item_id, r.image as string]))
      for (const l of lines) {
        if (!l.image && l.catalogItemId && byId.has(l.catalogItemId)) {
          l.image = byId.get(l.catalogItemId) as string
        }
      }
    } catch { /* thumbnails never fail a quote */ }
  }

  return {
    ok: true,
    internals: { discount, giftCardRow },
    quote: {
      version: 1,
      revision,
      issuedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + QUOTE_TTL_MS).toISOString(),
      deliveryMethod: input.deliveryMethod,
      lines: lines.map((l) => ({
        productId: l.productId,
        name: l.name,
        image: l.image,
        quantity: l.quantity,
        unitCents: l.unitCents ?? 0,
        catalogItemId: l.catalogItemId,
        sellerId: sellerIdOf(l.productId),
        lineTotalCents: (l.unitCents ?? 0) * l.quantity,
        groupKey: lineGroupKey.get(l.productId) || groupKeyFor(null, null),
      })),
      groups,
      subtotalCents,
      discountCents,
      discount: discount.applied
        ? {
            code: discount.kind === "coupon" ? discount.couponCode : null,
            label: discount.kind === "coupon" ? discount.couponCode : discount.promotionName,
          }
        : null,
      discountRefusal,
      shippingCents,
      shippingComplete,
      shippingWaivedByClub: freeShippingClub && !isPickup && shippingCents === 0 && groups.some((g) => (g.ratedCents ?? 0) > 0),
      taxCents: tax?.taxCents ?? null,
      taxBehavior: tax?.taxBehavior ?? "inclusive",
      taxSource: tax?.source ?? null,
      taxBasisZip,
      taxCalculationId: tax?.calculationId ?? null,
      taxLines: tax?.lines ?? [],
      shippingTaxCents: tax?.shippingTaxCents ?? 0,
      shippingTaxJurisdictions: tax?.shippingJurisdictions ?? [],
      giftCard,
      giftCardRefusal,
      giftCardAppliedCents: totals.giftCardAppliedCents,
      totalCents: totals.totalCents,
      dueCents: totals.dueCents,
      giftCardOnly: totals.giftCardOnly,
    },
  }
}
