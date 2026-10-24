// ---------------------------------------------------------------------------
// checkout/payment-methods.ts — which payment method configuration a
// shop Checkout Session rides, resolved from the Stripe account itself.
//
// Root cause of the 2026-10-24 checkout outage: the session named a
// hardcoded payment_method_types list (card, link, paypal, amazon_pay,
// klarna). Stripe rejects the WHOLE create when a named method is not
// available on the configuration the session resolves to — and the
// account's default configuration offers only card + link (a second
// configuration offers amazon_pay + klarna; PayPal is not offerable on
// either yet). The rejection's message ("Invalid object") matched
// none of the old ladder's string matchers, so every attempt failed
// identically and checkout returned 500 for every buyer.
//
// The rule now: read the account's ACTIVE payment method
// configurations, pick the one that makes the most of the desired
// methods available, and pass it as payment_method_configuration
// (Stripe then offers exactly what that configuration has available —
// the methods can never drift from the account again). Resolved once
// per process (5-minute cache); any failure returns null and the
// caller falls back to the dashboard-default session shape.
// ---------------------------------------------------------------------------

import Stripe from "stripe"

const DESIRED = ["card", "link", "paypal", "amazon_pay", "klarna"] as const

export type CheckoutPaymentConfig = {
  configurationId: string
  /** The DESIRED methods this configuration actually makes available. */
  availableTypes: string[]
}

let cached: { at: number; value: CheckoutPaymentConfig | null } | undefined

export async function resolveCheckoutPaymentConfig(
  stripe: Stripe,
): Promise<CheckoutPaymentConfig | null> {
  if (cached && Date.now() - cached.at < 5 * 60_000) return cached.value
  let value: CheckoutPaymentConfig | null = null
  try {
    const list = await stripe.paymentMethodConfigurations.list({
      active: true,
      limit: 10,
    })
    for (const cfg of list.data) {
      const available = DESIRED.filter(
        (t) => (cfg as unknown as Record<string, { available?: unknown }>)[t]?.available === true,
      )
      if (!value || available.length > value.availableTypes.length) {
        value = { configurationId: cfg.id, availableTypes: [...available] }
      }
    }
  } catch {
    value = null
  }
  cached = { at: Date.now(), value }
  return value
}
