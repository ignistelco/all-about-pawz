import type { Metadata } from "next"
import { Award, Boxes, Factory, Megaphone, Store } from "lucide-react"
import { PartnerLanding } from "@/components/site/partner-landing"
import { PartnerApplyForm } from "@/components/site/partner-apply-form"
import { SITE_URL } from "@/lib/site-url"

export const metadata: Metadata = {
  title: "Sell on All About Pawz | Sellers, Manufacturers & Brands",
  description:
    "Bring your pet products to All About Pawz shoppers — as a marketplace seller, a manufacturer listing products, or a brand managing your presence.",
  alternates: { canonical: `${SITE_URL}/seller` },
}

const baseFields = [
  { name: "businessName", label: "Business name", required: true, placeholder: "Acme Pet Co." },
  { name: "contactName", label: "Contact name", required: true, placeholder: "Jordan Smith" },
  { name: "email", label: "Email", type: "email" as const, required: true, placeholder: "you@company.com" },
  { name: "phone", label: "Phone", type: "tel" as const, required: true, placeholder: "(901) 555-0123" },
  { name: "website", label: "Website", placeholder: "https://yourbrand.com" },
  {
    name: "productCategories",
    label: "Product categories",
    multiline: true,
    placeholder: "Treats, toys, grooming supplies…",
  },
]

function ApplySection() {
  return (
    <section id="apply" className="mx-auto w-full max-w-[1100px] scroll-mt-24 px-5 pb-12">
      <h2 className="text-3xl font-black text-stone-950 sm:text-4xl">Apply as a partner</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-700">
        Pick the path that fits your business. Every application is reviewed by our team —
        we approve sellers, manufacturers, and brands personally.
      </p>
      <div className="mt-6 grid gap-5 md:grid-cols-3">
        <article className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
          <h3 className="text-lg font-extrabold text-stone-950">Marketplace seller</h3>
          <p className="mt-1 text-sm leading-relaxed text-stone-700">
            List your products on All About Pawz and fulfill orders yourself. Run products,
            orders, and payouts from one seller portal.
          </p>
          <div className="mt-5">
            <PartnerApplyForm
              endpoint="/api/partner-applications/seller"
              fields={baseFields}
              hidden={{ partner_type: "seller" }}
              submitLabel="Apply to sell"
              successTitle="Application received"
              successBody="Thanks — our team reviews every seller application and will reach out by email."
            />
          </div>
        </article>

        <article className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
          <h3 className="text-lg font-extrabold text-stone-950">Manufacturer</h3>
          <p className="mt-1 text-sm leading-relaxed text-stone-700">
            Make pet products and want them on our shelves? Apply as a manufacturer — we
            handle merchandising, you handle production.
          </p>
          <div className="mt-5">
            <PartnerApplyForm
              endpoint="/api/partner-applications/seller"
              fields={[
                ...baseFields,
                {
                  name: "productionCapacity",
                  label: "Production capacity",
                  multiline: true,
                  placeholder: "Units per month, lead times, private label availability…",
                },
              ]}
              hidden={{ partner_type: "manufacturer" }}
              submitLabel="Apply as manufacturer"
              successTitle="Application received"
              successBody="Thanks — our merchandising team reviews manufacturer applications and will reach out by email."
            />
          </div>
        </article>

        <article className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
          <h3 className="text-lg font-extrabold text-stone-950">Brand partner</h3>
          <p className="mt-1 text-sm leading-relaxed text-stone-700">
            Own a pet brand? Claim your brand portal — manage listings, content, and
            advertising across the marketplace.
          </p>
          <div className="mt-5">
            <PartnerApplyForm
              endpoint="/api/partner-applications/seller"
              fields={[
                ...baseFields,
                {
                  name: "brandNames",
                  label: "Brand names",
                  required: true,
                  placeholder: "Brand names you own or represent",
                },
              ]}
              hidden={{ partner_type: "brand" }}
              submitLabel="Apply as a brand"
              successTitle="Application received"
              successBody="Thanks — our brand team reviews every application and will reach out by email."
            />
          </div>
        </article>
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
        footnote="Seller, manufacturer, and brand accounts are created by our team after approval."
      />
      <ApplySection />
    </>
  )
}
