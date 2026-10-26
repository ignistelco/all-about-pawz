import type { Metadata } from "next"
import { BadgeCheck, MessageCircleQuestion, ShieldCheck, Stethoscope, Users } from "lucide-react"
import { PartnerLanding } from "@/components/site/partner-landing"
import Link from "next/link"
import { SITE_URL } from "@/lib/site-url"

export const metadata: Metadata = {
  title: "Veterinary Partners | Answer Pet Parents on Pawzsly",
  description:
    "Veterinarians: join All About Pawz — get vet leads by zip code, or join the vet portal to answer pet parents on Pawzsly and run telemedicine sessions.",
  alternates: { canonical: `${SITE_URL}/veterinary-partners` },
}

const JOIN = "/docs/help/contact/contact-us?subject=Veterinary%20partner"


function ApplySection() {
  return (
    <section id="apply" className="mx-auto w-full max-w-[1100px] scroll-mt-24 px-5 pb-12">
      <h2 className="text-3xl font-black text-stone-950 sm:text-4xl">Pick your path</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-700">
        Two ways to partner as a veterinarian. Apply to one path — or both. Licensed
        veterinarians only; credentials are verified before anything goes live.
      </p>
      <div className="mt-6 rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
          <h3 className="text-lg font-extrabold text-stone-950">The 10-step partner application</h3>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-stone-700">
            One application covers both paths — you choose lead-only or telemedicine in step 1.
            The wizard walks through your practice and entity, contact and service area, identity
            and tax packet, license and credentials, professional documents, services, payout
            setup (Stripe Connect), and policy acceptance. The final step is state placement:
            you confirm your states of licensure and, for telemedicine, attest per state whether
            virtual care may establish a VCPR there. Progress saves as a draft you can resume.
            If no attested state permits virtual care, you are not rejected — you join as a
            referral partner and go on the telemedicine waitlist for your states.
          </p>
          <Link href="/onboarding?type=veterinarian" className="mt-5 inline-flex rounded-md border border-border bg-white px-5 py-2.5 text-sm font-semibold text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5">
            Start the application
          </Link>
          <p className="mt-3 text-xs text-stone-500">Licensed veterinarians only; credentials are verified before anything goes live.</p>
        </div>
    </section>
  )
}

export default function VeterinaryPartnersPage() {
  return (
    <>
      <PartnerLanding
        hero={{
          title: "Answer pet parents on Pawzsly",
          cta: { label: "Pick your path", href: "/onboarding?type=veterinarian" },
          note: "Lead-only partners get vet leads by zip code · telemedicine partners join the vet portal.",
          image: "/images/vet_cat_checkup.jpg",
          imageAlt: "A veterinarian examining a cat",
          card: {
            title: "Pawzsly question queue",
            rows: [
              { label: "Health", value: "Review" },
              { label: "Behavior", value: "Review" },
              { label: "Everyday care", value: "Review" },
            ],
          },
        }}
        band="Pawzsly handles the first conversation. Partner veterinarians answer the questions that need a professional voice — or take vet leads in their zip codes directly."
        start={{
          badge: "Partner program",
          title: "Join in three steps",
          body: "Introduce your practice, verify your license, then choose leads, telemedicine, or both.",
          link: { label: "See Pawzsly U", href: "/learn" },
          cards: [
            { icon: Stethoscope, title: "Introduce your practice", points: ["Tell us about your clinic", "Choose your path — leads, telemedicine, or both"] },
            { icon: ShieldCheck, title: "Verify your license", points: ["We confirm credentials first", "Nothing is published unverified"] },
            { icon: MessageCircleQuestion, title: "Answer on Pawzsly", points: ["Respond when you have time", "Pick the topics you answer"] },
          ],
        }}
        why={{
          title: "Why partner with All About Pawz?",
          items: [
            { icon: BadgeCheck, title: "Credited expertise", body: "Your answers carry your name and credentials, so pet parents know the guidance comes from a licensed veterinarian." },
            { icon: Users, title: "Reach local pet parents", body: "Connect with Memphis-area families looking for a clinic they can trust — as leads in your zip codes or as telemedicine visits." },
            { icon: MessageCircleQuestion, title: "Better-informed visits", body: "Clients who read vetted guidance arrive with better questions and clearer expectations." },
          ],
          learn: { label: "Pick your path", href: "/onboarding?type=veterinarian" },
          asides: [
            { kicker: "Lead-only", quote: "Receive vet leads for the zip codes you serve — pet parents looking for a local clinic.", linkLabel: "Apply for leads", href: "/onboarding?type=veterinarian" },
            { kicker: "Telemedicine", quote: "Review leads, write case notes, answer Pawzsly questions, and start telemedicine sessions in the vet portal.", linkLabel: "Talk to our team", href: JOIN },
            { kicker: "Pawzsly", quote: "Pet parents describe symptoms to Pawzsly and get an urgency read. Cases that need a vet are routed to you.", linkLabel: "Talk to our team", href: JOIN },
            { kicker: "Pawzsly U", quote: "Share your knowledge in our pet care education library, written for the Memphis community.", linkLabel: "Explore Pet Education", href: "/pet-education" },
          ],
        }}
        final={{
          title: "Lend your expertise to pet parents",
          body: "Get vet leads in your zip codes, join the telemedicine portal, or do both.",
          cta: { label: "Pick your path", href: "/onboarding?type=veterinarian" },
          image: "/images/health_woman_cat.jpg",
          imageAlt: "A pet parent holding her cat",
        }}
        footnote="Pawzsly provides general guidance only and is not a substitute for veterinary care."
      />
      <ApplySection />
    </>
  )
}
