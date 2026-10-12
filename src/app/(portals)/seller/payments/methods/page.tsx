'use client'

import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { CreditCard, Landmark, Wallet as WalletIcon, Plus } from "lucide-react"

const SECTIONS = [
  {
    id: "credit-card",
    icon: CreditCard,
    name: "Credit Card",
    desc: "Receive payouts to a debit or credit card on file. Useful for quick access to funds and as a backup payout method.",
  },
  {
    id: "ach",
    icon: Landmark,
    name: "ACH / Bank Account",
    desc: "Direct bank transfers are the standard payout method. Funds typically arrive 1–3 business days after a payout is issued.",
  },
  {
    id: "paypal",
    icon: WalletIcon,
    name: "PayPal",
    desc: "Receive payouts to your linked PayPal account for fast, flexible access to your earnings.",
  },
]

export default function MethodsPage() {
  return (
    <div>
      <SellerPageHeader
        title="Payment Methods"
        description="How you receive payouts and pay fees. At least one payout method is required."
      />
      <div className="space-y-6">
        {SECTIONS.map((section) => (
          <section key={section.id} id={section.id} className="rounded-xl border bg-card">
            <div className="flex items-center justify-between border-b px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted">
                  <section.icon className="h-5 w-5 text-muted-foreground" />
                </div>
                <div>
                  <h2 className="font-semibold">{section.name}</h2>
                </div>
              </div>
              <span
                className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground opacity-60"
                title="Payment method setup is not yet available"
              >
                <Plus className="h-4 w-4" /> Add {section.name}
              </span>
            </div>
            <div className="px-6 py-8 text-center">
              <p className="text-sm text-muted-foreground">
                No {section.name.toLowerCase()} methods on file.
              </p>
              <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">{section.desc}</p>
            </div>
          </section>
        ))}
      </div>
      <p className="mt-6 text-sm text-muted-foreground">
        Adding payout methods will be enabled once the payment-methods storage is wired up.
      </p>
    </div>
  )
}
