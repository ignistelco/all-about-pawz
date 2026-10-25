import type { Metadata } from "next"
import { Suspense } from "react"
import { CustomCheckout } from "@/components/site/shop/custom-checkout"

// ---------------------------------------------------------------------------
// /checkout — the custom checkout page (Marketplace Closed-Loop Contract
// steps 3-6), at its canonical home (the slim checkout shell in this
// folder's layout). ONE bag, ONE checkout: the bag is reviewed on
// /shop/bag; this single branded page carries express wallets, contact +
// delivery, rated shipping, promo + gift card as quote inputs, and the
// Stripe Payment Element — no hosted-page handoff. Guest checkout works;
// sign-in only pre-fills. /shop/checkout permanent-redirects here
// (next.config) — one address, one page.
// ---------------------------------------------------------------------------

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Checkout — All About Pawz",
  description: "Secure checkout at All About Pawz — one page for your bag, delivery, and payment.",
  robots: { index: false, follow: false },
}

export default function CheckoutPage() {
  return (
    <article className="bg-white">
      <Suspense fallback={null}>
        <CustomCheckout />
      </Suspense>
    </article>
  )
}
