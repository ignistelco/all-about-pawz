import { NextResponse } from "next/server"
import { paypalConfig } from "@/lib/paypal"

// GET /api/paypal/config — the PUBLIC PayPal config for the browser.
// Only the client-id is exposed, and only when PayPal is fully configured;
// the secret never leaves the server. Clients hide every PayPal surface
// when enabled is false.
export async function GET() {
  const cfg = paypalConfig()
  return NextResponse.json({
    enabled: cfg.enabled,
    clientId: cfg.enabled ? cfg.clientId : null,
  })
}
