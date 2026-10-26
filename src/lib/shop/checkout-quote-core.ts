// ---------------------------------------------------------------------------
// shop/checkout-quote-core.ts — the PURE core of the server-canonical
// checkout quote (Marketplace Closed-Loop Contract, addendum steps 4–6).
//
// Everything in this file is deterministic and import-free (except
// node:crypto for the revision hash) so it can be unit-tested directly
// (scripts/checkout-contract.test.mjs) and shared by the quote service
// (lib/shop/checkout-quote.ts), the attempt pipeline
// (lib/shop/checkout-attempt.ts), and — types only — the checkout page.
//
// THE QUOTE IS THE ONLY PRICE AUTHORITY. The browser's cart prices are
// display strings; the server resolves every line, discount, rated
// shipping option, gift-card tender, and tax figure, and stamps the
// result with a REVISION: a hash of the canonical inputs AND the
// charged outputs. A payment attempt locks to one revision; the
// attempt endpoint recomputes the quote from the raw inputs and
// refuses (409) when the recomputed revision differs — a stale tab or
// a changed bag can never charge a superseded total.
//
// TAX POSTURE: sales tax is computed by STRIPE TAX inside the
// quote service (lib/shop/checkout-tax.ts) against the customer's
// full ship-to address (pickup: the head-office/store address) —
// there is no other tax engine in this pipeline, and no fallback
// rate: an unanswered engine fails the quote rather than charging
// without tax. taxBehavior is read from the account's Stripe Tax
// settings at runtime: INCLUSIVE (the account's current default)
// carries taxCents as the included portion of the total, rendered
// as its own line and never added; EXCLUSIVE adds taxCents on top
// of the total. Either way taxCents is INSIDE the revision below —
// tax is real money the customer pays or the platform remits, so a
// tax change re-locks the attempt like any other charged change.
// ---------------------------------------------------------------------------

import { createHash } from "node:crypto"
import type {
  QuoteTaxLine,
  TaxBehavior,
  TaxJurisdictionAmount,
} from "@/lib/shop/checkout-tax-core"

export type ServiceTier = "ground" | "expedited" | "overnight" | "other"

export type QuoteLineInput = {
  productId: string
  name: string
  image: string | null
  quantity: number
  unitCents: number
  catalogItemId: string | null
  /** null = platform / house line. */
  sellerId: string | null
}

export type QuoteRateOption = {
  /** Stable within a quote: provider + service level identity. */
  rateKey: string
  provider: string
  service: string
  tier: ServiceTier
  cents: number
  days: number | null
  etaLabel: string
}

export type QuoteGroup = {
  /** seller + origin identity — the fulfillment grouping rule. */
  groupKey: string
  sellerId: string | null
  sellerName: string
  origin: { name: string; city: string; state: string; zip: string } | null
  /** The packaging plan for this group: one parcel, summed weight,
   *  max dimensions — persisted into the fulfillment snapshot. */
  parcel: { weightLb: number; lengthIn: number; widthIn: number; heightIn: number }
  lineProductIds: string[]
  options: QuoteRateOption[]
  selectedRateKey: string | null
  /** The CHARGED shipping for this group (0 when pickup or the Free
   *  Shipping Club covers the rated amount). */
  shippingCents: number
  /** The rated amount for the selected option, before any waiver. */
  ratedCents: number | null
  /** Set when this group cannot be rated (no return address, carrier
   *  not configured, seller not connected, no rates). Honest state —
   *  never a fabricated $0 option. */
  unavailable: string | null
}

export type CheckoutQuote = {
  version: 1
  revision: string
  issuedAt: string
  expiresAt: string
  deliveryMethod: "ship" | "pickup"
  lines: (QuoteLineInput & { lineTotalCents: number; groupKey: string })[]
  groups: QuoteGroup[]
  subtotalCents: number
  discountCents: number
  discount: { code: string | null; label: string | null } | null
  /** An attached code that no longer applies — display-only here; the
   *  attempt endpoint refuses on it (same rule as the intent route). */
  discountRefusal: string | null
  shippingCents: number
  /** True when every ship group has a selected rated option. */
  shippingComplete: boolean
  shippingWaivedByClub: boolean
  /** The order's tax as Stripe Tax computed it. Null ONLY in the
   *  pre-address display state of a ship quote (no delivery address
   *  yet) — a state the attempt endpoint can never charge from: it
   *  requires the address and recomputes the quote WITH tax, which
   *  moves the revision and forces the taxed quote on the shopper. */
  taxCents: number | null
  /** The behavior the calculation actually used, read from the
   *  account's Stripe Tax settings at quote time. */
  taxBehavior: TaxBehavior
  taxSource: string | null
  taxBasisZip: string
  /** The Stripe Tax calculation behind taxCents (taxcalc_…) —
   *  persisted on the order so finalization can create the tax
   *  transaction filing reports from. Null on the engineered zero
   *  (zero merchandise base) and in the pre-address state. */
  taxCalculationId: string | null
  /** Per-line tax + jurisdiction attribution from the calculation's
   *  breakdown — persisted on the order's tax record so reporting
   *  can attribute collected tax per seller. Tax is never part of a
   *  seller's settlement share. */
  taxLines: QuoteTaxLine[]
  /** The shipping cost's share of taxCents, kept apart from the
   *  merchandise lines' tax. */
  shippingTaxCents: number
  /** The shipping tax's jurisdiction breakdown (same attribution
   *  record as the lines'). */
  shippingTaxJurisdictions: TaxJurisdictionAmount[]
  giftCard: { last4: string; balanceCents: number } | null
  giftCardRefusal: string | null
  giftCardAppliedCents: number
  /** subtotal − discount + shipping. The amount the order records. */
  totalCents: number
  /** total − gift card tender. The amount Stripe must collect. */
  dueCents: number
  giftCardOnly: boolean
}

/** Fulfillment grouping key: seller + origin (fulfillment grouping
 *  rule: seller + origin + shipping constraints + packaging plan —
 *  one parcel plan per group in this build). Platform lines group
 *  under the house origin. */
export function groupKeyFor(sellerId: string | null, originZip: string | null): string {
  return `${sellerId ?? "house"}@${originZip ?? "unset"}`
}

export function rateKeyFor(provider: string, service: string): string {
  return `${provider}|${service}`
    .toLowerCase()
    .replace(/[^a-z0-9|]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

/** Classify a carrier service level into the radio-group tiers the
 *  checkout presents (Ground / Expedited / Next-Day Air). Name rules
 *  first (carrier names are explicit), transit days as the fallback. */
export function classifyServiceTier(service: string, days: number | null): ServiceTier {
  const n = ` ${service.toLowerCase()} `
  if (/next day|overnight|priority mail express|express saver|early/.test(n)) return "overnight"
  if (/2nd day|second day|two-day|2-day|expedited|express(?! saver)|priority mail(?! express)|select/.test(n)) return "expedited"
  if (/ground|advantage|parcel|standard|surepost|media|first class|priority(?! mail)/.test(n)) return "ground"
  if (days != null) {
    if (days <= 1) return "overnight"
    if (days <= 3) return "expedited"
    return "ground"
  }
  return "other"
}

export const TIER_ORDER: Record<ServiceTier, number> = { ground: 0, expedited: 1, overnight: 2, other: 3 }
export const TIER_LABEL: Record<ServiceTier, string> = {
  ground: "Standard Ground",
  expedited: "Expedited",
  overnight: "Next-Day Air",
  other: "Standard",
}

/** Human arrival window from a transit-days estimate. Calendar days,
 *  rendered as the mock-up's range ("Arrives Thu, Oct 29 – Mon, Nov 2")
 *  for multi-day, a single date for next-day. Null days → no invented
 *  date; the caller renders the honest fallback copy. */
export function etaLabelFor(days: number | null, from: Date = new Date()): string | null {
  if (days == null || !Number.isFinite(days) || days < 0) return null
  const fmt = (d: Date) =>
    d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
  const start = new Date(from.getTime() + days * 86400000)
  if (days <= 1) return `Arrives ${fmt(start)}`
  const end = new Date(from.getTime() + (days + 2) * 86400000)
  return `Arrives ${fmt(start)} – ${fmt(end)}`
}

/** The charged-total math — one definition, used by the quote service
 *  and asserted by the contract tests. Gift card is a TENDER applied
 *  after discount, shipping and (exclusive) tax; it never goes below
 *  zero and never exceeds the live balance. Tax joins the total ONLY
 *  under exclusive behavior — under inclusive behavior the prices
 *  already carry it and taxCents is a breakout, never an addition. */
export function computeQuoteTotals(input: {
  subtotalCents: number
  discountCents: number
  shippingCents: number
  giftCardBalanceCents: number | null
  taxCents?: number
  taxBehavior?: TaxBehavior
}): { totalCents: number; giftCardAppliedCents: number; dueCents: number; giftCardOnly: boolean } {
  const exclusiveTaxCents =
    input.taxBehavior === "exclusive" ? Math.max(0, Math.trunc(input.taxCents || 0)) : 0
  const totalCents = Math.max(
    0,
    input.subtotalCents - input.discountCents + input.shippingCents + exclusiveTaxCents,
  )
  const giftCardAppliedCents =
    input.giftCardBalanceCents != null ? Math.min(input.giftCardBalanceCents, totalCents) : 0
  const dueCents = totalCents - giftCardAppliedCents
  return { totalCents, giftCardAppliedCents, dueCents, giftCardOnly: giftCardAppliedCents > 0 && dueCents === 0 }
}

/** Canonical revision payload — every input that can change what the
 *  customer pays, plus the charged outputs it produced. taxCents and
 *  taxBehavior are INSIDE the payload: since the Stripe Tax wiring,
 *  the tax figure is computed by a real engine against the delivery
 *  address, is money the customer pays (exclusive) or the platform
 *  remits out of the total (inclusive), and is recorded against the
 *  order for filing — a tax change is a charged change, so it
 *  re-locks the attempt like any other. */
export type RevisionPayload = {
  items: { productId: string; quantity: number }[]
  deliveryMethod: "ship" | "pickup"
  email: string
  address: { line1: string; line2: string; city: string; state: string; postalCode: string } | null
  couponCode: string | null
  giftCardCode: string | null
  selections: { groupKey: string; rateKey: string; cents: number }[]
  subtotalCents: number
  discountCents: number
  shippingCents: number
  taxCents: number
  taxBehavior: TaxBehavior
  giftCardAppliedCents: number
  totalCents: number
  dueCents: number
}

export function canonicalRevisionPayload(p: RevisionPayload): string {
  const items = [...p.items]
    .map((i) => ({ productId: i.productId, quantity: i.quantity }))
    .sort((a, b) => (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : a.quantity - b.quantity))
  const selections = [...p.selections].sort((a, b) => (a.groupKey < b.groupKey ? -1 : 1))
  return JSON.stringify({
    v: 1,
    items,
    deliveryMethod: p.deliveryMethod,
    email: p.email.trim().toLowerCase(),
    address: p.address
      ? {
          line1: p.address.line1.trim(),
          line2: p.address.line2.trim(),
          city: p.address.city.trim(),
          state: p.address.state.trim().toUpperCase(),
          postalCode: p.address.postalCode.replace(/\D/g, "").slice(0, 5),
        }
      : null,
    couponCode: p.couponCode ? p.couponCode.trim().toUpperCase() : null,
    giftCardCode: p.giftCardCode ? p.giftCardCode.toUpperCase().replace(/[^A-Z0-9]/g, "") : null,
    selections,
    subtotalCents: p.subtotalCents,
    discountCents: p.discountCents,
    shippingCents: p.shippingCents,
    taxCents: Math.max(0, Math.trunc(p.taxCents || 0)),
    taxBehavior: p.taxBehavior,
    giftCardAppliedCents: p.giftCardAppliedCents,
    totalCents: p.totalCents,
    dueCents: p.dueCents,
  })
}

export function quoteRevisionFor(p: RevisionPayload): string {
  return createHash("sha256").update(canonicalRevisionPayload(p)).digest("hex").slice(0, 32)
}

/** The attempt decision for (owner scope, presented revision) against
 *  the attempts that already exist — addendum step 6 evidence in one
 *  pure function:
 *    - an open attempt at the SAME revision → retrieve it (idempotent;
 *      a second tab or a retry can never mint a second charge path);
 *    - no attempt at the presented revision → create;
 *  Staleness is decided BEFORE this, by recomputing the quote: if the
 *  recomputed revision ≠ presented revision the caller answers 409
 *  with the fresh quote (the refresh path). */
export type AttemptDecision = "retrieve" | "create"
export function attemptDecisionFor(
  existing: { quoteRevision: string; state: string }[],
  presentedRevision: string,
): AttemptDecision {
  const open = existing.find(
    (a) => a.quoteRevision === presentedRevision && a.state !== "superseded" && a.state !== "abandoned_expired",
  )
  return open ? "retrieve" : "create"
}

/** Build the canonical payment return URL. INVARIANT (step 3): no
 *  client secret — indeed no secret of any kind — is ever placed in a
 *  URL. The return page identifies the payment by its Stripe
 *  payment_intent ID (an identifier, not a credential) which Stripe
 *  itself appends; this builder only ever emits the bare path. */
export function checkoutReturnPath(): string {
  return "/shop/checkout/return"
}
