import type { Metadata } from "next"
import Link from "next/link"
import { BadgeCheck, Package, Pill, RefreshCw, ShieldCheck, Users } from "lucide-react"
import { PartnerLanding } from "@/components/site/partner-landing"
import { SITE_URL } from "@/lib/site-url"

export const metadata: Metadata = {
  title: "Pharmacy Partners | All About Pawz",
  description:
    "Join All About Pawz as a pharmacy partner — become the central prescription fulfillment center, or get pharmacy leads by zip code recommended by Pawzsly.",
  alternates: { canonical: `${SITE_URL}/partners/pharmacy` },
}

const CONTACT = "/docs/help/contact/contact-us?subject=Pharmacy%20partnership"

function ApplySection() {
  return (
    <section id="apply" className="mx-auto w-full max-w-[1100px] scroll-mt-24 px-5 pb-12">
      <h2 className="text-3xl font-black text-stone-950 sm:text-4xl">Apply as a pharmacy partner</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-700">
        One application for licensed pharmacies — start from the model that fits. Sign in and
        your application opens at step 1; answers save as you go. Only licensed pharmacies are
        listed or given fulfillment access.
      </p>
      <div className="mt-6 grid gap-5 md:grid-cols-2">
        <article className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
          <h3 className="text-lg font-extrabold text-stone-950">Fulfillment center</h3>
          <p className="mt-1 text-sm leading-relaxed text-stone-700">
            Become the central pharmacy partner that fulfills prescriptions for the whole
            platform — new scripts, refills, and renewals.
          </p>
          <Link
            href="/onboarding?type=pharmacy"
            className="mt-5 inline-flex min-h-11 items-center justify-center rounded-full border border-border bg-white text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 px-7 text-sm font-bold transition-colors"
          >
            Apply as fulfillment center
          </Link>
        </article>

        <article className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
          <h3 className="text-lg font-extrabold text-stone-950">Independent pharmacist</h3>
          <p className="mt-1 text-sm leading-relaxed text-stone-700">
            Get pharmacy leads by zip code — pet parents whose prescriptions Pawzsly routes to a
            trusted local pharmacy.
          </p>
          <Link
            href="/onboarding?type=pharmacy"
            className="mt-5 inline-flex min-h-11 items-center justify-center rounded-full border border-border bg-white text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 px-7 text-sm font-bold transition-colors"
          >
            Apply for leads
          </Link>
        </article>
      </div>
    </section>
  )
}

export default function PharmacyPartnersPage() {
  return (
    <>
      <PartnerLanding
        hero={{
          title: "Prescriptions for pets, fulfilled your way",
          cta: { label: "Apply as a partner", href: "/onboarding?type=pharmacy" },
          note: "Two models — central fulfillment center, or independent pharmacy leads by zip code.",
          image: "/images/aussie_shepherd.jpg",
          imageAlt: "An Australian shepherd",
          card: {
            title: "Prescription demand",
            rows: [
              { label: "New scripts", value: "Central or zip" },
              { label: "Refills", value: "Managed" },
              { label: "Pawzsly referrals", value: "By zip" },
            ],
          },
        }}
        band="Pet prescriptions route to our pharmacy partners — fulfilled centrally or recommended locally by Pawzsly."
        start={{
          badge: "Partner program",
          title: "Two ways to partner",
          body: "Apply as the central fulfillment center for the platform, or as an independent pharmacist receiving leads by zip code.",
          link: { label: "Talk to our team", href: CONTACT },
          cards: [
            { icon: Package, title: "Apply as a fulfillment center", points: ["Fulfill prescriptions platform-wide", "Centralized dispensing workflow", "Direct partnership with our team"] },
            { icon: Pill, title: "Apply as an independent pharmacist", points: ["Get pharmacy leads by zip code", "Recommended by Pawzsly", "Keep your pharmacy independent"] },
            { icon: ShieldCheck, title: "Compliance first", points: ["We verify every license number", "Only licensed pharmacies are listed", "Secure prescription handling"] },
          ],
        }}
        why={{
          title: "Why partner with All About Pawz?",
          items: [
            { icon: BadgeCheck, title: "Real prescription volume", body: "Pet parents buying through All About Pawz send their prescriptions to partner pharmacies — not to a faceless mail-order house." },
            { icon: Users, title: "Pawzsly referrals", body: "Our pet care assistant recommends licensed partner pharmacies by location, so independents get local demand." },
            { icon: RefreshCw, title: "Refills that stick", body: "Reminders and refill management keep your pharmacy the default for every repeat prescription." },
          ],
          learn: { label: "Apply as a partner", href: "/onboarding?type=pharmacy" },
          asides: [
            { kicker: "Fulfillment center", quote: "One trusted pharmacy partner dispenses for the whole platform, with refill and renewal workflows built in.", linkLabel: "Apply as fulfillment center", href: "/onboarding?type=pharmacy" },
            { kicker: "Independent pharmacists", quote: "Stay independent and receive pharmacy leads for the zip codes you serve, recommended by Pawzsly.", linkLabel: "Apply for leads", href: "/onboarding?type=pharmacy" },
          ],
        }}
        final={{
          title: "Fill pet prescriptions with All About Pawz",
          body: "Apply as our fulfillment center or as an independent pharmacy — licensed pharmacists only.",
          cta: { label: "Apply as a partner", href: "/onboarding?type=pharmacy" },
          image: "/images/orange_cat.jpg",
          imageAlt: "An orange cat",
        }}
        footnote="Only licensed pharmacies may apply. License numbers are verified before any listing or fulfillment access goes live."
      />
      <ApplySection />
    </>
  )
}
