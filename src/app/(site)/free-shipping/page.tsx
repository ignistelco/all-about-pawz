import type { Metadata } from "next"
import { PageHeader } from "@/components/site/site-chrome"
import { Divider } from "@/components/site/brand"
import { SITE_URL } from "@/lib/site-url"
import { ShippingClubJoin } from "@/components/site/islands/shipping-club-join"
import { clubPrices } from "@/lib/shipping-club"

// BUILD-ZERO (owner doctrine, 2026-10-23): clubPrices() reads the club's
// prices from the database on every render — a page whose render path
// reads the DB must not sit in the build's static-generation set (the
// prerender would bake one moment's prices, or fallback prices, into
// the export). Renders on demand.
export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Free Shipping Club | All About Pawz",
  description: "Join the All About Pawz Free Shipping Club and get shipping credited back on food, treats, supplements and flea & tick.",
  alternates: { canonical: `${SITE_URL}/free-shipping` },
}

const usd = (c: number) => `$${(c / 100).toFixed(c % 100 === 0 ? 0 : 2)}`

export default async function FreeShippingPage() {
  const { monthlyCents, annualCents } = await clubPrices().catch(() => ({ monthlyCents: 999, annualCents: 9900 }))
  return (
    <>
      <PageHeader n="07" label="FREE SHIPPING CLUB" />
      <section className="bg-white px-6 py-16 sm:px-12 lg:px-16 lg:py-20">
        <div className="mx-auto max-w-3xl">
          <h1 className="font-display text-[42px] leading-[1.08] text-ink lg:text-[54px]">Free Shipping on Everyday Essentials</h1>
          <div className="mt-4"><Divider /></div>
          <p className="mt-6 max-w-[560px] text-base leading-[1.85] text-ink-soft">
            Shipping is built into every shop price. Members get it credited back at checkout on consumables —
            food, treats, supplements, flea &amp; tick and litter. Beds, toys and gear are one-time buys and ship at the listed rate. One membership pays for itself in about two orders.
          </p>
          <ShippingClubJoin monthly={`${usd(monthlyCents)}/mo`} annual={`${usd(annualCents)}/yr`} />
          <ul className="mt-10 space-y-2 text-sm text-ink-soft">
            <li>• Credit applies automatically at checkout while your membership is active.</li>
            <li>• Cancel any time from your customer portal; benefits run through the paid period.</li>
            <li>• PAWfection Bath Club members already get free shipping — no need to join twice.</li>
          </ul>
        </div>
      </section>
    </>
  )
}
