import type { Metadata } from "next"
import { PageHeader } from "@/components/site/site-chrome"
import { Divider } from "@/components/site/brand"
import { SITE_URL } from "@/lib/site-url"
import { GiftCardForm } from "@/components/site/islands/gift-card-form"
import { listGiftCardDesigns } from "@/lib/gift-card-designs"

export const revalidate = 60

export const metadata: Metadata = {
  title: "Gift Cards | All About Pawz — Memphis, TN",
  description: "All About Pawz gift cards — the perfect gift for pet lovers in Memphis and Shelby County. Available in any amount, redeemable for grooming and retail.",
  alternates: { canonical: `${SITE_URL}/gift-cards` },
}

export default async function GiftCardsPage() {
  const designs = await listGiftCardDesigns(true).catch(() => [])
  return (
    <>
      <PageHeader n="06" label="GIFT CARDS" />
      <section className="bg-white px-6 py-16 sm:px-12 lg:px-16 lg:py-20">
        <div className="mx-auto max-w-5xl">
          <h1 className="font-display text-[42px] leading-[1.08] text-ink lg:text-[54px]">All About Pawz Gift Cards</h1>
          <div className="mt-4"><Divider /></div>
          <p className="mt-6 max-w-[520px] text-base leading-[1.85] text-ink-soft">
            The perfect gift for the pet lover in your life. Redeemable for grooming services,
            retail products, and everything in between at our Memphis salon. Available in any amount.
          </p>

          <GiftCardForm designs={designs} />
          <p className="mt-4 text-sm text-ink-soft">Gift cards are delivered by email and redeemed in store at 699 Waring Rd, Memphis, TN 38122.</p>

          {/* How it works */}
          <div className="mt-12">
            <h2 className="text-lg font-bold text-ink">How It Works</h2>
            <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-3">
              <div>
                <h3 className="font-bold text-ink">1. Choose an Amount</h3>
                <p className="mt-2 text-sm text-ink-soft">Select from preset amounts or enter a custom value.</p>
              </div>
              <div>
                <h3 className="font-bold text-ink">2. We Email It</h3>
                <p className="mt-2 text-sm text-ink-soft">The gift card is delivered to the recipient's email instantly.</p>
              </div>
              <div>
                <h3 className="font-bold text-ink">3. They Redeem</h3>
                <p className="mt-2 text-sm text-ink-soft">Show the card number at our Memphis salon for grooming or retail.</p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}
