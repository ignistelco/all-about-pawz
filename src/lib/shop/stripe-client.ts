import { loadStripe, type Stripe } from "@stripe/stripe-js"

// Shared browser Stripe singleton — the storefront pattern (product-detail,
// StripeCardForm): a module-level loadStripe keyed by
// NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY. Null when the key is not set, so
// surfaces can hide card/wallet methods honestly.
let stripePromise: Promise<Stripe | null> | null = null

export function getStripePromise(): Promise<Stripe | null> | null {
  const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
  if (!key) return null
  if (!stripePromise) stripePromise = loadStripe(key)
  return stripePromise
}

export function stripeJsAvailable(): boolean {
  return !!process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
}
