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
export const revalidate = 3600

export default async function GiftCardsPage() {
  const designs = await listGiftCardDesigns(true).catch(() => [])
  return (
    <div className="gc-page">
      <GiftCardExperience designs={designs} />
    </div>
  )
}
