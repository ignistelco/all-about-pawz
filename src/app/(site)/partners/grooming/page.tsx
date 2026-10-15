import type { Metadata } from "next"
import { BadgeCheck, CalendarCheck, Handshake, MapPin, Store, Users } from "lucide-react"
import { PartnerLanding } from "@/components/site/partner-landing"
import { PartnerApplyForm } from "@/components/site/partner-apply-form"
import { SITE_URL } from "@/lib/site-url"

export const metadata: Metadata = {
  title: "Grooming Partners | All About Pawz",
  description:
    "Join All About Pawz as a grooming partner — get grooming leads in the zip codes you serve, or open a full All About Pawz franchise.",
  alternates: { canonical: `${SITE_URL}/partners/grooming` },
}

const leadFields = [
  { name: "businessName", label: "Business name", required: true, placeholder: "Pawfect Cuts Salon" },
  { name: "contactName", label: "Contact name", required: true, placeholder: "Jordan Smith" },
  { name: "email", label: "Email", type: "email" as const, required: true, placeholder: "you@salon.com" },
  { name: "phone", label: "Phone", type: "tel" as const, required: true, placeholder: "(901) 555-0123" },
  { name: "address", label: "Address", placeholder: "123 Main St" },
  { name: "city", label: "City", placeholder: "Memphis" },
  { name: "state", label: "State", placeholder: "TN" },
  { name: "zip", label: "ZIP", placeholder: "38103" },
  {
    name: "zipCodesServed",
    label: "Zip codes served",
    required: true,
    placeholder: "38103, 38104, 38111",
  },
  {
    name: "servicesOffered",
    label: "Services offered",
    multiline: true,
    placeholder: "Baths, full grooms, de-shedding, nail trims…",
  },
]

const franchiseFields = [
  { name: "businessName", label: "Business name", required: true, placeholder: "Pawfect Cuts Salon" },
  { name: "contactName", label: "Contact name", required: true, placeholder: "Jordan Smith" },
  { name: "email", label: "Email", type: "email" as const, required: true, placeholder: "you@salon.com" },
  { name: "phone", label: "Phone", type: "tel" as const, required: true, placeholder: "(901) 555-0123" },
  { name: "address", label: "Salon address", placeholder: "123 Main St" },
  { name: "city", label: "City", placeholder: "Memphis" },
  { name: "state", label: "State", placeholder: "TN" },
  { name: "zip", label: "ZIP", placeholder: "38103" },
]

function ApplySection() {
  return (
    <section id="apply" className="mx-auto w-full max-w-[1100px] scroll-mt-24 px-5 pb-12">
      <h2 className="text-3xl font-black text-stone-950 sm:text-4xl">Apply as a grooming partner</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-700">
        Pick the model that fits your business. Lead-only applications go straight to our
        partnerships team; franchise inquiries are answered personally.
      </p>
      <div className="mt-6 grid gap-5 md:grid-cols-2">
        <article className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
          <h3 className="text-lg font-extrabold text-stone-950">Lead-only partner</h3>
          <p className="mt-1 text-sm leading-relaxed text-stone-700">
            Independent groomers get grooming leads for the zip codes they serve. Stay fully
            independent — no franchise commitment.
          </p>
          <div className="mt-5">
            <PartnerApplyForm
              endpoint="/api/partner-applications/grooming"
              fields={leadFields}
              hidden={{ partner_type: "lead_only" }}
              submitLabel="Apply for leads"
              successTitle="Application received"
              successBody="Thanks — our partnerships team reviews lead-only applications and will reach out by email."
            />
          </div>
        </article>

        <article className="rounded-xl border border-stone-200 bg-[#f4f2ea] p-6 shadow-sm sm:p-7">
          <h3 className="text-lg font-extrabold text-stone-950">Franchise partner</h3>
          <p className="mt-1 text-sm leading-relaxed text-stone-700">
            Own a full All About Pawz franchise — your own admin portal, CRM, booking, and
            accounting, with the brand and demand behind you.
          </p>
          <ul className="mt-4 space-y-2">
            {[
              "Own admin portal with bookings, CRM, and accounting",
              "All About Pawz branding and marketing",
              "Demand routed to your salon from day one",
            ].map((p) => (
              <li key={p} className="flex gap-2 text-sm leading-snug text-stone-700">
                <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-green-700" aria-hidden="true" />
                {p}
              </li>
            ))}
          </ul>
          <div className="mt-5">
            <PartnerApplyForm
              endpoint="/api/partner-applications/grooming"
              fields={franchiseFields}
              hidden={{ partner_type: "franchise" }}
              submitLabel="Apply for a franchise"
              successTitle="Application received"
              successBody="Thanks — our partnerships team reviews franchise applications personally and will reach out by email."
            />
          </div>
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
          cta: { label: "Apply as a partner", href: "#apply" },
          note: "Two ways to partner — grooming leads by zip code, or a full franchise.",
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
          body: "Pick the model that fits your business — start with leads, or open a full franchise.",
          link: { label: "How booking works", href: "/book" },
          cards: [
            { icon: MapPin, title: "Get leads by zip code", points: ["Apply with the zips you serve", "Grooming leads routed to your salon", "Stay fully independent"] },
            { icon: Store, title: "Open a franchise", points: ["Your own admin portal and CRM", "Booking and accounting built in", "Full All About Pawz branding"] },
            { icon: Handshake, title: "Grow on your terms", points: ["Set your services and availability", "Start as a lead partner anytime", "Upgrade to a franchise when ready"] },
          ],
        }}
        why={{
          title: "Why partner with All About Pawz?",
          items: [
            { icon: BadgeCheck, title: "Steady local demand", body: "Pet parents searching for grooming in your zip codes are routed to partner salons first." },
            { icon: Users, title: "Trusted referrals", body: "Pawzsly, our pet care assistant, recommends partner salons by location and service." },
            { icon: CalendarCheck, title: "Bookings that fit", body: "You set your services, prices, and availability — leads only turn into bookings you can actually take." },
          ],
          learn: { label: "Apply as a partner", href: "#apply" },
          asides: [
            { kicker: "Lead partners", quote: "Independent groomers get grooming leads for the zip codes they serve — no franchise commitment.", linkLabel: "Apply for leads", href: "#apply" },
            { kicker: "Franchise partners", quote: "Run your salon on the full All About Pawz platform — admin portal, CRM, and accounting included.", linkLabel: "Ask about franchising", href: "#apply" },
          ],
        }}
        final={{
          title: "Get grooming leads in your zip codes",
          body: "Apply as a lead-only partner today, or talk to our team about opening a franchise.",
          cta: { label: "Apply as a partner", href: "#apply" },
          image: "/images/grooming_woman_pet.jpg",
          imageAlt: "A groomer with a dog",
        }}
        footnote="Partner applications are reviewed by our partnerships team. Lead routing is limited to the zip codes you list on your application."
      />
      <ApplySection />
    </>
  )
}
