import { NextResponse } from "next/server"
import { resolvePaypalConfig } from "@/lib/paypal"

// GET /api/paypal/config — the PUBLIC PayPal config for the browser.
// Only the client-id is exposed, and only when PayPal is fully configured;
// the secret never leaves the server. Clients hide every PayPal surface
// when enabled is false.
export async function GET() {
  const cfg = await resolvePaypalConfig()
  // Shopper surfaces key off this flag alone: configured AND released.
  // While the live account is restricted, checkoutEnabled is false and
  // every PayPal surface (checkout tile, quick-add modal, PDP) stays
  // hidden instead of rendering a button that errors mid-checkout.
  const enabled = cfg.enabled && cfg.checkoutEnabled
  return NextResponse.json({
    enabled,
    clientId: enabled ? cfg.clientId : null,
  })
}
