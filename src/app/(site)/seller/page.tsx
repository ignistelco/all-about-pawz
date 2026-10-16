import type { Metadata } from "next"
import { Award, Boxes, Factory, Megaphone, Store } from "lucide-react"
import { PartnerLanding } from "@/components/site/partner-landing"
import { SellerApplyFlow } from "@/components/site/seller-apply-flow"
import { SITE_URL } from "@/lib/site-url"

export const metadata: Metadata = {
  title: "Sell on All About Pawz | Sellers, Manufacturers & Brands",
  description:
    "Bring your pet products to All About Pawz shoppers — as a marketplace seller, a manufacturer listing products, or a brand managing your presence.",
  alternates: { canonical: `${SITE_URL}/seller` },
}

function ApplySection() {
  return (
    <section id="apply" className="mx-auto w-full max-w-[1100px] scroll-mt-24 px-5 pb-12">
      <h2 className="text-3xl font-black text-stone-950 sm:text-4xl">Apply as a partner</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-700">
        One application — start by telling us what you are, then create your account and
        finish in the 10-step onboarding wizard. Every completed application is reviewed
        by our team; we approve sellers, manufacturers, and brands personally.
      </p>
      <div className="mt-6">
        <SellerApplyFlow />
      </div>
    </section>
  )
}

export default function SellerPage() {
  return (
    <>
      <PartnerLanding
        hero={{
          title: "Put your pet products in front of pet parents",
          cta: { label: "Pick your path", href: "#apply" },
          note: "Three ways to partner — marketplace seller, manufacturer, or brand partner.",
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
          badge: "Partner program",
          title: "Three ways to partner",
          body: "Sell on the marketplace, manufacture for our shelves, or manage your brand — pick the path that fits.",
          link: { label: "Seller sign in", href: "/access-seller" },
          cards: [
            { icon: Store, title: "Marketplace sellers", points: ["List products and fulfill orders", "Run everything from one seller portal", "Set your own pricing and promotions"] },
            { icon: Factory, title: "Manufacturers", points: ["Produce for All About Pawz shelves", "We handle merchandising and marketing", "Private label and wholesale welcome"] },
            { icon: Award, title: "Brand partners", points: ["Claim your brand portal", "Manage listings and content", "Run advertising across the marketplace"] },
          ],
        }}
        why={{
          title: "Why partner with All About Pawz?",
          items: [
            { icon: Store, title: "Sell where pet parents already trust", body: "A local Memphis pet shop and grooming salon, with a catalog organized by animal, department and category." },
            { icon: Boxes, title: "One portal for the whole business", body: "Manage products, inventory, pricing, orders, messages and payments from the seller portal." },
            { icon: Megaphone, title: "Tools to get found", body: "Promotions, advertising and performance reports for every listing." },
          ],
          learn: { label: "Pick your path", href: "#apply" },
          asides: [
            { kicker: "Sellers", quote: "List your products and fulfill orders yourself — full control over pricing, inventory, and promotions.", linkLabel: "Apply to sell", href: "#apply" },
            { kicker: "Manufacturers", quote: "Focus on making great products. We handle the storefront, merchandising, and customer experience.", linkLabel: "Apply as manufacturer", href: "#apply" },
            { kicker: "Brands", quote: "Protect and grow your brand with a dedicated portal — content control, advertising, and performance insights.", linkLabel: "Apply as a brand", href: "#apply" },
            { kicker: "Getting started", quote: "Apply once. Our team reviews your business, sets up your account, and walks you through onboarding.", linkLabel: "Seller sign in", href: "/access-seller" },
          ],
        }}
        final={{
          title: "Start selling with All About Pawz",
          body: "Put your products in front of pet parents who shop with us for food, treats, toys, grooming and everyday care.",
          cta: { label: "Pick your path", href: "#apply" },
          image: "/images/pets_caregiver.jpg",
          imageAlt: "A pet parent opening a delivery with their dog",
        }}
        footnote="Applying files a lead record; the onboarding wizard completes the application, and accounts are activated by our team after review."
      />
      <ApplySection />
    </>
  )
}
