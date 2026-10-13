import Stripe from "stripe"

// ---------------------------------------------------------------------------
// Shared lazy Stripe server client.
//
// Every other call site in the codebase builds its own module-level singleton
// from STRIPE_SECRET_KEY (see src/app/api/stripe/webhook/route.ts,
// src/app/api/admin/payments/route.ts). New code should import getStripe()
// from here instead of adding another copy.
//
// Returns null when STRIPE_SECRET_KEY is not configured so callers can
// respond honestly ("Stripe is not configured") instead of crashing.
// ---------------------------------------------------------------------------

let _stripe: Stripe | null = null

export function getStripe(): Stripe | null {
  if (!process.env.STRIPE_SECRET_KEY) return null
  if (!_stripe) _stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
  return _stripe
}
