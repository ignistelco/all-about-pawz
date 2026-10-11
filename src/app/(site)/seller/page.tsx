import type { Metadata } from "next"
import { Boxes, Megaphone, PackageCheck, ShieldCheck, Store } from "lucide-react"
import { PartnerLanding } from "@/components/site/partner-landing"
import { SITE_URL } from "@/lib/site-url"

export const metadata: Metadata = {
  title: "Sell on All About Pawz | Create a Seller Account",
  description: "Bring your pet products to All About Pawz shoppers. Apply, get approved, and run products, orders and payouts from one seller portal.",
  alternates: { canonical: `${SITE_URL}/seller` },
}

const APPLY = "/contact?subject=Seller%20application"

export default function SellerPage() {
  return (
    <PartnerLanding
      hero={{
        title: "Create an All About Pawz selling account",
        cta: { label: "Apply to sell", href: APPLY },
        note: "Already approved? Sign in to finish onboarding.",
        image: "/images/pet_business.jpg",
        imageAlt: "A pet business owner packing orders",
        card: {
          title: "Your seller portal",
          rows: [
            { label: "Products", value: "Listed" },
            { label: "Orders", value: "Tracked" },
            { label: "Payouts", value: "Reported" },
          ],
        },
      }}
      band="Your products sit beside our curated catalog, in the categories pet parents already shop every day."
      start={{
        badge: "Seller onboarding",
        title: "Get started in three steps",
        body: "Apply once. Our team reviews your brand, creates your seller account and walks you through onboarding.",
        link: { label: "Seller sign in", href: "/access-seller" },
        cards: [
          { icon: Store, title: "Apply", points: ["Tell us about your brand", "Share what you sell and where you ship from"] },
          { icon: ShieldCheck, title: "Get approved", points: ["We review every application", "Your seller account is set up for you"] },
          { icon: PackageCheck, title: "Start selling", points: ["Sign in and finish onboarding", "List products, set pricing, go live"] },
        ],
      }}
      why={{
        title: "Why sell on All About Pawz?",
        items: [
          { icon: Store, title: "Sell where pet parents already trust", body: "A local Memphis pet shop and grooming salon, with a catalog organized by animal, department and category." },
          { icon: Boxes, title: "One portal for the whole business", body: "Manage products, inventory, pricing, orders, messages and payments from the seller portal." },
          { icon: Megaphone, title: "Tools to get found", body: "Promotions, advertising and performance reports for every listing." },
        ],
        learn: { label: "Seller sign in", href: "/access-seller" },
        asides: [
          { kicker: "Shipping", quote: "Orders arrive in your portal with everything you need to pack, ship and confirm tracking.", linkLabel: "Open the seller portal", href: "/access-seller" },
          { kicker: "Payments", quote: "Track sales and payouts in one place instead of stitching together spreadsheets.", linkLabel: "Apply to sell", href: APPLY },
        ],
      }}
      final={{
        title: "Start selling with All About Pawz",
        body: "Put your products in front of pet parents who shop with us for food, treats, toys, grooming and everyday care.",
        cta: { label: "Apply to sell", href: APPLY },
        image: "/images/pets_caregiver.jpg",
        imageAlt: "A pet parent opening a delivery with their dog",
      }}
      footnote="Seller accounts are created by our team after approval."
    />
  )
}
