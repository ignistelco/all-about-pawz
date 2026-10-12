'use client'

import Link from "next/link"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"
import { Rocket, ArrowLeft, ArrowRight } from "lucide-react"

export default function Page() {
  return (
    <div>
      <Link
        href="/seller/analytics/success-hub"
        className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to Success Hub
      </Link>
      <SellerPageHeader
        title="Match Buy Box"
        description="Win the buy box by combining competitive pricing, fast shipping, and strong seller performance metrics. The buy box drives the majority of sales on shared listings."
      />
      <SellerLeafEmpty
        icon={Rocket}
        title="Not launched yet"
        description="Program details and eligibility requirements will be published here once this program launches."
      />
      <div className="mt-6 text-center">
        <span className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground opacity-60" title="Not available yet">
          Check buy-box eligibility <ArrowRight className="h-4 w-4" />
        </span>
      </div>
    </div>
  )
}
