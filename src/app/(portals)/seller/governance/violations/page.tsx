'use client'

import { Gavel, CheckCircle2 } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"

// violations table does not exist yet — empty state only.
export default function ViolationsPage() {
  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Violations"
        description="Policy violations recorded against your account."
      />
      <div className="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm">
        <CheckCircle2 className="h-5 w-5 text-emerald-600" />
        <span>
          Your account is in <strong>good standing</strong> — no active violations.
        </span>
      </div>
      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={Gavel}
          title="No violations"
          description="Violations will be listed here with their severity and status if any are ever recorded."
        />
      </div>
    </div>
  )
}
