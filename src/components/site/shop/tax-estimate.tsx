"use client"

import { useEffect, useState } from "react"
import { useCart, formatCents } from "@/lib/wizard/cart-store"

// ---------------------------------------------------------------------------
// Estimated tax, up front (owner directive — the Amazon/Apple pattern):
// a shopper sees the tax figure from the BAG onward, not as a surprise
// at the end. Shop prices are TAX-INCLUSIVE (Stripe Tax, tax_behavior
// inclusive), so this line NEVER adds anything: the owner's
// `calculate-tax` edge function backs the tax portion OUT of the
// tax-inclusive amount, and the charged total is identical with or
// without the line.
//
// Basis: the delivery ZIP once the customer has given one; before
// that, the salon's own ZIP (the pickup card's Memphis address) — the
// figure is labeled "Estimated" either way. Failure-soft by contract:
// no env, no answer, or a zero answer → the line hides; it never
// blocks or delays a total. The result is keyed to zip+amount so a
// stale figure never renders against a changed bag.
// ---------------------------------------------------------------------------

/** The salon's ZIP — 5515 Quince Rd, Memphis, TN 38119 (the pickup
 *  card shown at the delivery step). The estimate's basis until the
 *  customer enters a delivery ZIP. */
export const SALON_ZIP = "38119"

export type IncludedTaxEstimate = {
  /** The included tax portion of the amount, in cents. */
  taxCents: number
  rate: number
  /** "taxjar" when the edge function priced the actual ZIP. */
  source: string
  zip: string
}

export function useIncludedTaxEstimate(amountCents: number): IncludedTaxEstimate | null {
  const postalCode = useCart((s) => s.postalCode)
  const entered = (postalCode || "").replace(/\D/g, "").slice(0, 5)
  const zip = /^\d{5}$/.test(entered) ? entered : SALON_ZIP
  const key = `${zip}:${amountCents}`
  const [result, setResult] = useState<{ key: string; est: IncludedTaxEstimate } | null>(null)

  const taxUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const taxKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  useEffect(() => {
    if (amountCents <= 0 || !taxUrl || !taxKey) return
    let alive = true
    fetch(`${taxUrl}/functions/v1/calculate-tax`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: taxKey },
      body: JSON.stringify({ zip, subtotal: amountCents / 100 }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && d && typeof d.tax_amount === "number" && d.tax_amount > 0) {
          setResult({
            key: `${zip}:${amountCents}`,
            est: {
              taxCents: Math.round(d.tax_amount * 100),
              rate: d.tax_rate,
              source: d.source,
              zip,
            },
          })
        }
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [key, zip, amountCents, taxUrl, taxKey])

  return result && result.key === key ? result.est : null
}

/** The "Estimated tax (included in prices)" row — renders nothing until
 *  the edge function answers, so a bag total is never held up by it. */
export function EstimatedTaxRow({ amountCents }: { amountCents: number }) {
  const tax = useIncludedTaxEstimate(amountCents)
  if (!tax) return null
  return (
    <div className="flex justify-between text-ink-soft">
      <span>
        Estimated tax{" "}
        <span className="text-[10.5px]">(included in prices{tax.source === "taxjar" ? " · by ZIP" : ""})</span>
      </span>
      <span className="text-ink">{formatCents(tax.taxCents)}</span>
    </div>
  )
}
