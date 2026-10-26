import type { Metadata } from "next"
import Link from "next/link"
import { Award, Boxes, Factory, Megaphone, Store } from "lucide-react"
import { PartnerLanding } from "@/components/site/partner-landing"
import { SITE_URL } from "@/lib/site-url"

export const metadata: Metadata = {
  title: "Sell on All About Pawz | Sellers, Manufacturers & Brands",
  description:
    "Bring your pet products to All About Pawz shoppers — as a marketplace seller, a manufacturer listing products, or a brand managing your presence.",
  alternates: { canonical: `${SITE_URL}/seller` },
}

const SELLER_DOORS: {
  icon: typeof Store
  title: string
  blurb: string
  cta: string
  href: string
}[] = [
  {
    icon: Store,
    title: "Sell as an individual",
    blurb: "Sell on the marketplace as a sole proprietor — list your products and fulfill orders yourself.",
    cta: "Apply as an individual seller",
    href: "/onboarding?type=individual_seller",
  },
  {
    icon: Boxes,
    title: "Sell as a business",
    blurb: "Sell on the marketplace through your registered business — products, orders, and payouts from one seller portal.",
    cta: "Apply as a business seller",
    href: "/onboarding?type=business_seller",
  },
  {
    icon: Factory,
    title: "Manufacture for our shelves",
    blurb: "Make pet products and supply the marketplace. We handle merchandising and marketing; you handle production.",
    cta: "Apply as a manufacturer",
    href: "/onboarding?type=manufacturer",
  },
]

function ApplySection() {
  return (
    <section id="apply" className="mx-auto w-full max-w-[1100px] scroll-mt-24 px-5 pb-12">
      <h2 className="text-3xl font-black text-stone-950 sm:text-4xl">Apply as a partner</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-700">
        Each path has its own application. Start the one that matches how you sell — sign in
        and step 1 opens; answers save as you go.
      </p>
      <div className="mt-6 grid gap-5 md:grid-cols-3">
        {SELLER_DOORS.map((d) => (
          <article key={d.href} className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
            <d.icon className="h-6 w-6 text-stone-950" />
            <h3 className="mt-3 text-lg font-extrabold text-stone-950">{d.title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-stone-700">{d.blurb}</p>
            <Link
              href={d.href}
              className="mt-5 inline-flex min-h-11 items-center justify-center rounded-full border border-border bg-white text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 px-7 text-sm font-bold transition-colors"
            >
              {d.cta}
            </Link>
          </article>
        ))}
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
        footnote="Applications are completed step by step after sign-in, and accounts are activated by our team after review."
      />
      <ApplySection />
    </>
  )
}
