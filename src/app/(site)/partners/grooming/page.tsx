import type { Metadata } from "next"
import Link from "next/link"
import { BadgeCheck, CalendarCheck, Handshake, MapPin, Store, Users } from "lucide-react"
import { PartnerLanding } from "@/components/site/partner-landing"
import { SITE_URL } from "@/lib/site-url"

export const metadata: Metadata = {
  title: "Grooming Partners | All About Pawz",
  description:
    "Join All About Pawz as a grooming partner — get grooming leads in the zip codes you serve, or run your salon on Leashed, our software platform.",
  alternates: { canonical: `${SITE_URL}/partners/grooming` },
}

function ApplySection() {
  return (
    <section id="apply" className="mx-auto w-full max-w-[1100px] scroll-mt-24 px-5 pb-12">
      <h2 className="text-3xl font-black text-stone-950 sm:text-4xl">Apply as a grooming partner</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-700">
        Two ways to partner — start the one that fits. Sign in and your application opens at
        step 1; answers save as you go.
      </p>
      <div className="mt-6 grid gap-5 md:grid-cols-2">
        <article className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
          <h3 className="text-lg font-extrabold text-stone-950">Get leads by zip code</h3>
          <p className="mt-1 text-sm leading-relaxed text-stone-700">
            Apply with the zips you serve. Grooming leads are routed to your salon, and you
            stay fully independent.
          </p>
          <Link
            href="/onboarding?type=groomer"
            className="mt-5 inline-flex min-h-11 items-center justify-center rounded-full border border-border bg-white text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 px-7 text-sm font-bold transition-colors"
          >
            Apply for leads
          </Link>
        </article>

        <article className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
          <h3 className="text-lg font-extrabold text-stone-950">Run your salon on Leashed</h3>
          <p className="mt-1 text-sm leading-relaxed text-stone-700">
            Run your salon on Leashed, our software platform — your own admin portal and
            CRM, booking and accounting built in, under your own brand.
          </p>
          <Link
            href="/onboarding?type=franchise"
            className="mt-5 inline-flex min-h-11 items-center justify-center rounded-full border border-border bg-white text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 px-7 text-sm font-bold transition-colors"
          >
            Apply for Leashed
          </Link>
        </article>
      </div>
    </section>
  )
}

export default function GroomingPartnersPage() {
  return (
    <>
      <PartnerLanding
        hero={{
          title: "Grow your grooming business with All About Pawz",
          cta: { label: "Apply as a partner", href: "/onboarding?type=groomer" },
          note: "Two ways to partner — grooming leads by zip code, or your whole business on Leashed.",
          image: "/images/hero_grooming_dog_1791411047518.jpg",
          imageAlt: "A freshly groomed dog",
          card: {
            title: "Partner demand this week",
            rows: [
              { label: "Bath & brush", value: "By zip" },
              { label: "Full grooms", value: "By zip" },
              { label: "De-shed & nails", value: "By zip" },
            ],
          },
        }}
        band="Pet parents book grooming through All About Pawz. Partner salons receive the demand in the zip codes they serve."
        start={{
          badge: "Partner program",
          title: "Two ways to partner",
          body: "Pick the model that fits your business — start with leads, or run on Leashed.",
          link: { label: "How booking works", href: "/book" },
          cards: [
            { icon: MapPin, title: "Get leads by zip code", points: ["Apply with the zips you serve", "Grooming leads routed to your salon", "Stay fully independent"] },
            { icon: Store, title: "Run on Leashed", points: ["Your own admin portal and CRM", "Booking and accounting built in", "Your salon, your brand — on our software"] },
            { icon: Handshake, title: "Grow on your terms", points: ["Set your services and availability", "Start as a lead partner anytime", "Move up to Leashed when ready"] },
          ],
        }}
        why={{
          title: "Why partner with All About Pawz?",
          items: [
            { icon: BadgeCheck, title: "Steady local demand", body: "Pet parents searching for grooming in your zip codes are routed to partner salons first." },
            { icon: Users, title: "Trusted referrals", body: "Pawzsly, our pet care assistant, recommends partner salons by location and service." },
            { icon: CalendarCheck, title: "Bookings that fit", body: "You set your services, prices, and availability — leads only turn into bookings you can actually take." },
          ],
          learn: { label: "Apply as a partner", href: "/onboarding?type=groomer" },
          asides: [
            { kicker: "Lead partners", quote: "Independent groomers get grooming leads for the zip codes they serve — no software commitment.", linkLabel: "Apply for leads", href: "/onboarding?type=groomer" },
            { kicker: "Leashed subscribers", quote: "Run your salon on Leashed, our software platform — admin portal, CRM, and accounting included.", linkLabel: "Ask about Leashed", href: "/onboarding?type=franchise" },
          ],
        }}
        final={{
          title: "Get grooming leads in your zip codes",
          body: "Apply as a lead-only partner today, or talk to our team about running your salon on Leashed.",
          cta: { label: "Apply as a partner", href: "/onboarding?type=groomer" },
          image: "/images/grooming_woman_pet.jpg",
          imageAlt: "A groomer with a dog",
        }}
        footnote="Partner applications are reviewed by our partnerships team. Lead routing is limited to the zip codes you list on your application."
      />
      <ApplySection />
    </>
  )
}
