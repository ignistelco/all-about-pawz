import type { Metadata } from "next"
import { BadgeCheck, MessageCircleQuestion, ShieldCheck, Stethoscope, Users } from "lucide-react"
import { PartnerLanding } from "@/components/site/partner-landing"
import { SITE_URL } from "@/lib/site-url"

export const metadata: Metadata = {
  title: "Veterinary Partners | Answer Pet Parents on Pawzsly",
  description: "Veterinarians: join All About Pawz as a partner and answer pet parents' questions on Pawzsly, our pet care assistant.",
  alternates: { canonical: `${SITE_URL}/veterinary-partners` },
}

const JOIN = "/contact?subject=Veterinary%20partner"

export default function VeterinaryPartnersPage() {
  return (
    <PartnerLanding
      hero={{
        title: "Answer pet parents on Pawzsly",
        cta: { label: "Become a partner", href: JOIN },
        note: "Licensed veterinarians. Answer on your own schedule.",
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
      band="Pawzsly handles the first conversation. Partner veterinarians give the answers that need a professional voice."
      start={{
        badge: "Partner program",
        title: "Join in three steps",
        body: "Introduce your practice, verify your license, then pick the topics you want to answer.",
        link: { label: "See Pawzsly U", href: "/pawzsly-u/memphis" },
        cards: [
          { icon: Stethoscope, title: "Introduce your practice", points: ["Tell us about your clinic", "Choose your areas of interest"] },
          { icon: ShieldCheck, title: "Verify your license", points: ["We confirm credentials first", "Nothing is published unverified"] },
          { icon: MessageCircleQuestion, title: "Answer on Pawzsly", points: ["Respond when you have time", "Pick the topics you answer"] },
        ],
      }}
      why={{
        title: "Why partner with All About Pawz?",
        items: [
          { icon: BadgeCheck, title: "Credited expertise", body: "Your answers carry your name and credentials, so pet parents know the guidance comes from a licensed veterinarian." },
          { icon: Users, title: "Reach local pet parents", body: "Connect with Memphis-area families looking for a clinic they can trust." },
          { icon: MessageCircleQuestion, title: "Better-informed visits", body: "Clients who read vetted guidance arrive with better questions and clearer expectations." },
        ],
        learn: { label: "Become a partner", href: JOIN },
        asides: [
          { kicker: "Pawzsly", quote: "Pet parents describe symptoms to Pawzsly and get an urgency read. Cases that need a vet are routed to you.", linkLabel: "Talk to our team", href: JOIN },
          { kicker: "Pawzsly U", quote: "Share your knowledge in our pet care education library, written for the Memphis community.", linkLabel: "Explore Pawzsly U", href: "/pawzsly-u/memphis" },
        ],
      }}
      final={{
        title: "Lend your expertise to pet parents",
        body: "Join the veterinarians answering real questions from real pet owners on Pawzsly.",
        cta: { label: "Become a partner", href: JOIN },
        image: "/images/health_woman_cat.jpg",
        imageAlt: "A pet parent holding her cat",
      }}
      footnote="Pawzsly provides general guidance only and is not a substitute for veterinary care."
    />
  )
}
