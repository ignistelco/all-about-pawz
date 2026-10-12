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
        title="Review Incentives"
        description="Grow authentic buyer reviews with policy-compliant post-purchase follow-ups. More reviews build trust and lift conversion — never offer incentives for positive reviews."
      />
      <SellerLeafEmpty
        icon={Rocket}
        title="Not launched yet"
        description="Program details and eligibility requirements will be published here once this program launches."
      />
      <div className="mt-6 text-center">
        <span className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground opacity-60" title="Not available yet">
          Learn the review policy <ArrowRight className="h-4 w-4" />
        </span>
      </div>
    </div>
  )
}
