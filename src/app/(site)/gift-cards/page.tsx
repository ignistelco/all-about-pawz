import type { Metadata } from "next"
import { SITE_URL } from "@/lib/site-url"
import { GiftCardExperience } from "@/components/site/GiftCardExperience"
import { listGiftCardDesigns } from "@/lib/gift-card-designs"
import "./gift-cards.css"

export const metadata: Metadata = {
  title: "Gift Cards | All About Pawz",
  description:
    "Give them something they'll actually use. All About Pawz gift cards — grooming, retail, care, and good things for their companions, delivered by email.",
  alternates: { canonical: `${SITE_URL}/gift-cards` },
}

/**
 * /gift-cards from Jaizon's gift-cards.html: chrome-wrapped (the global
 * logo + footer win), his header links ride as the on-page subnav, and
 * the builder is wired to the production gift-card checkout
 * (/api/gift-cards/checkout, Stripe embedded). The card designs load
 * server-side exactly as the original page did (listGiftCardDesigns) —
 * the selected design's id rides the checkout POST and lands on the
 * issued card + the delivery email. A failed designs read degrades to
 * no-design (the purchase still works); ISR refreshes hourly.
 */
// BUILD-ZERO (owner doctrine, 2026-10-23): the designs are read from
// the database (listGiftCardDesigns) on every render — a page whose
// render path reads the DB must not sit in the build's static-generation
// set. Renders on demand; design changes show on the next request
// instead of the next hourly revalidation.
export const dynamic = "force-dynamic"

export default async function GiftCardsPage() {
  const designs = await listGiftCardDesigns(true)
  return (
    <div className="gc-page">
      <GiftCardExperience designs={designs} />
    </div>
  )
}
