"use client"

import { useState } from "react"
import { Award, Factory, Store } from "lucide-react"
import { PartnerApplyForm } from "@/components/site/partner-apply-form"

// One card, one flow (Sunny ruling 2026-10-15): the applicant first picks
// what they are — marketplace seller, manufacturer, or brand partner —
// and a single form adapts. Replaces the three static side-by-side forms.
//
// WIZARD ENTRY (Sunny, 2026-10-16): this form is the LEAD step of the
// seller onboarding wizard, not the whole application. It files the
// seller_partner_applications lead record (POST
// /api/partner-applications/seller — the record the wizard's Step 4
// filing matches by email); the applicant then creates their account /
// signs in and completes the sequential 10-step wizard in the seller
// portal (/seller/onboarding/wizard).

type PartnerType = "seller" | "manufacturer" | "brand"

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

const TYPES: {
  id: PartnerType
  icon: typeof Store
  title: string
  blurb: string
  submitLabel: string
  successBody: string
  extraFields: typeof baseFields
}[] = [
  {
    id: "seller",
    icon: Store,
    title: "Marketplace seller",
    blurb: "List your products on All About Pawz and fulfill orders yourself. Run products, orders, and payouts from one seller portal.",
    submitLabel: "Apply to sell",
    successBody: "Lead record filed. Next: create your seller account or sign in, and the 10-step onboarding wizard picks up from this application — business verification, bank info, tax identity, and your first listing, in order. Our team reviews the completed application before activation.",
    extraFields: [],
  },
  {
    id: "manufacturer",
    icon: Factory,
    title: "Manufacturer",
    blurb: "Make pet products and want them on our shelves? We handle merchandising, you handle production.",
    submitLabel: "Apply as manufacturer",
    successBody: "Lead record filed. Next: create your seller account or sign in, and the 10-step onboarding wizard picks up from this application. Our merchandising team reviews the completed application before activation.",
    extraFields: [
      {
        name: "productionCapacity",
        label: "Production capacity",
        multiline: true,
        placeholder: "Units per month, lead times, private label availability…",
      },
    ],
  },
  {
    id: "brand",
    icon: Award,
    title: "Brand partner",
    blurb: "Own a pet brand? Claim your brand portal — manage listings, content, and advertising across the marketplace.",
    submitLabel: "Apply as a brand",
    successBody: "Lead record filed. Next: create your seller account or sign in, and the 10-step onboarding wizard picks up from this application. Our brand team reviews the completed application before activation.",
    extraFields: [
      {
        name: "brandNames",
        label: "Brand names",
        required: true,
        placeholder: "Brand names you own or represent",
      },
    ],
  },
]

export function SellerApplyFlow() {
  const [type, setType] = useState<PartnerType>("seller")
  const active = TYPES.find((t) => t.id === type)!

  return (
    <div className="mx-auto w-full max-w-[760px] rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
      <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="What best describes you?">
        {TYPES.map((t) => {
          const selected = t.id === type
          return (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setType(t.id)}
              className={`rounded-lg border p-4 text-left transition-colors ${
                selected
                  ? "border-brand-teal bg-brand-teal/10 text-brand-teal"
                  : "border-stone-300 bg-white text-stone-900 hover:border-stone-500"
              }`}
            >
              <t.icon className="h-5 w-5" />
              <span className="mt-2 block text-sm font-extrabold leading-tight">{t.title}</span>
            </button>
          )
        })}
      </div>

      <p className="mt-4 text-sm leading-relaxed text-stone-700">{active.blurb}</p>

      <ol className="mt-5 grid gap-2 text-sm text-stone-700 sm:grid-cols-3">
        <li className="rounded-lg bg-stone-50 p-3"><span className="font-extrabold text-stone-950">1. Apply</span> — this short lead form.</li>
        <li className="rounded-lg bg-stone-50 p-3"><span className="font-extrabold text-stone-950">2. Account</span> — create your seller account or sign in.</li>
        <li className="rounded-lg bg-stone-50 p-3"><span className="font-extrabold text-stone-950">3. Wizard</span> — the 10-step onboarding wizard, in order.</li>
      </ol>

      <div className="mt-5">
        <PartnerApplyForm
          key={type}
          endpoint="/api/partner-applications/seller"
          fields={[...baseFields, ...active.extraFields]}
          hidden={{ partner_type: type }}
          submitLabel={active.submitLabel}
          successTitle="Application received"
          successBody={active.successBody}
        />
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-stone-200 pt-5 text-sm">
        <span className="text-stone-700">Already applied, or have a seller account?</span>
        <a href="/access-seller" className="font-bold text-stone-950 underline">Seller sign in</a>
        <a href="/seller/onboarding/wizard" className="font-bold text-stone-950 underline">
          Resume the onboarding wizard
        </a>
      </div>
    </div>
  )
}
