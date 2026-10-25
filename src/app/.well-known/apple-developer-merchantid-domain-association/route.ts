import { NextResponse } from "next/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ===========================================================================
// GET /.well-known/apple-developer-merchantid-domain-association
//
// Apple Pay on the web requires this domain-association file, whose
// content is ISSUED BY APPLE/STRIPE for this account — it is never
// authored or fabricated here. The mechanism:
//   1. In the Stripe Dashboard (Settings → Payment methods → Apple
//      Pay → configure domains), register www.aapawz.com (and
//      aapawz.com) and download the association file Stripe offers.
//   2. Put its EXACT contents in the STRIPE_APPLE_PAY_DOMAIN_
//      ASSOCIATION_CONTENT environment variable (or, equivalently,
//      drop the downloaded file at
//      public/.well-known/apple-developer-merchantid-domain-association,
//      which static file serving will answer instead of this route).
// Until then this route answers 404 — the honest unconfigured state:
// unregistered domain = the Apple Pay button simply never appears in
// the Express Checkout Element, and the checkout page says why
// (see the express strip's wallet-availability state) instead of
// pretending the wallet exists.
// ===========================================================================

export async function GET() {
  const content = process.env.STRIPE_APPLE_PAY_DOMAIN_ASSOCIATION_CONTENT
  if (!content) {
    return new NextResponse(
      "Apple Pay domain association is not configured yet. The file content is issued by Stripe/Apple from the Dashboard (Settings → Payment methods → Apple Pay) and is served from STRIPE_APPLE_PAY_DOMAIN_ASSOCIATION_CONTENT once the owner completes that step.",
      { status: 404, headers: { "Content-Type": "text/plain" } },
    )
  }
  return new NextResponse(content, {
    status: 200,
    headers: { "Content-Type": "text/plain" },
  })
}
