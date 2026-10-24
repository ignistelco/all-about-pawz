// ---------------------------------------------------------------------------
// checkout/stripe-branding.ts — the hosted Stripe Checkout page's brand
// (owner directive 2026-10-24: "Install the Stripe native thing back.
// Add the logo. Make it pretty.").
//
// The session carries the brand NAME + colors. It deliberately carries
// NO logo: on 2026-10-24 every session create that included
// branding_settings.logo (a Stripe Files id, purpose "business_logo")
// was rejected by this account with "Invalid object"
// (param=branding_settings[logo]) — verified against the live account
// with both the cached file id (file_1UU86…) and a freshly uploaded
// one. That rejection, repeated on every ladder attempt, is what took
// shop checkout down platform-wide. The logo itself belongs to the
// account-level branding in the Stripe dashboard, which hosted
// Checkout falls back to; the session-level settings here can never
// be allowed to break a create again.
// ---------------------------------------------------------------------------

import Stripe from "stripe"

/** The branding_settings block for a Checkout Session create. */
export async function getCheckoutBranding(
  _stripe: Stripe,
  _origin: string,
): Promise<{ branding_settings: Record<string, unknown> }> {
  return {
    branding_settings: {
      display_name: "All About Pawz",
      background_color: "#FFFFFF",
      button_color: "#F05A24",
      border_style: "rounded",
    },
  }
}
