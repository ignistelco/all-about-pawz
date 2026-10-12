'use client'

import { HeartPulse } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"

export default function HealthCompliancePage() {
  return (
    <div className="mx-auto max-w-2xl">
      <SellerPageHeader
        title="Health Compliance"
        description="Certifications and checks required to sell pet health products."
      />
      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={HeartPulse}
          title="No compliance items yet"
          description="Health compliance checks (licenses, certifications, product registrations) will appear here once they're assigned to your account."
        />
      </div>
    </div>
  )
}
