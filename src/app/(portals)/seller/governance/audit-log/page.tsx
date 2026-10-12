'use client'

import { History } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"

// audit_log table does not exist yet — empty state only.
export default function AuditLogPage() {
  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Audit Log"
        description="A record of sign-ins, settings changes, and other activity on your account."
      />
      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={History}
          title="No activity recorded yet"
          description="Account activity will be logged here once audit tracking is wired up."
        />
      </div>
    </div>
  )
}
