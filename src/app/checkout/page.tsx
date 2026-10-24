import { redirect } from "next/navigation"

// ---------------------------------------------------------------------------
// /checkout — retired as a payment surface (owner directive 2026-10-24:
// back to the regular Stripe flow). The custom on-site Elements page
// that lived here is gone; checkout runs through the shop wizard
// (/shop?checkout=1: bag → contact → shipping → review), which hands
// off to the branded Stripe-hosted Checkout page via the authenticated
// /api/shop/checkout flow. This route remains so every bookmark, email
// link, and in-app reference lands in the live flow, never a dead page.
// ---------------------------------------------------------------------------

export default function CheckoutPage() {
  redirect("/shop?checkout=1")
}
