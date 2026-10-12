'use client'

import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { Percent } from "lucide-react"

const FEE_CATEGORIES = [
  {
    name: "Referral fees",
    desc: "A percentage of the item price, varying by product category. Charged on each sale at settlement.",
  },
  {
    name: "Closing fees",
    desc: "A fixed fee per item sold, applied on top of the referral fee for most categories.",
  },
  {
    name: "Fulfillment fees",
    desc: "Per-unit fees for packing and shipping when using Fulfilled with Pawz (WFS).",
  },
  {
    name: "Storage fees",
    desc: "Monthly fees for inventory stored in Pawz fulfillment centers.",
  },
  {
    name: "Refund & return fees",
    desc: "Fees associated with processing customer refunds and returns.",
  },
]

export default function FeesPage() {
  return (
    <div>
      <SellerPageHeader
        title="Fees"
        description="The fee types that apply to your account. Exact rates depend on your category mix and fulfillment choices."
      />
      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="flex items-center gap-2 border-b bg-muted/40 px-6 py-4">
          <Percent className="h-4 w-4 text-muted-foreground" />
          <h2 className="font-semibold">Fee Schedule</h2>
        </div>
        <ul className="divide-y">
          {FEE_CATEGORIES.map((fee) => (
            <li key={fee.name} className="flex items-start justify-between gap-6 px-6 py-5">
              <div>
                <p className="font-semibold">{fee.name}</p>
                <p className="mt-1 text-sm text-muted-foreground">{fee.desc}</p>
              </div>
              <span className="shrink-0 rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
                Not published
              </span>
            </li>
          ))}
        </ul>
        <div className="border-t px-6 py-4">
          <p className="text-sm text-muted-foreground">
            Your personalized fee schedule will be published here once the fee schedule tables are
            wired up. Rates are never charged without appearing in your statements first.
          </p>
        </div>
      </div>
    </div>
  )
}
