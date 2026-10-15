'use client'

// Audit Log — the seller's own slice of seller_audit_log: governance
// actions taken on their account (approvals, suspensions, violation and
// appeal outcomes) and their own recorded actions (appeals filed,
// policies accepted, onboarding steps saved). The platform writes this
// log for every seller governance mutation; this page reads the rows
// that concern this seller.

import { History } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  fmtDateTime,
  field,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface GovernanceData {
  audit: Record<string, unknown>[]
}

export default function AuditLogPage() {
  const { data, loading, error } = useSellerApi<GovernanceData>("/api/seller/governance")

  if (loading) return <SellerLoading label="Loading your audit log…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Audit Log"
        description="A record of governance actions and account activity on your seller account."
      />
      <SellerTable
        rows={data.audit}
        empty={
          <div className="rounded-xl border bg-card p-6">
            <SellerEmptyState
              icon={History}
              title="No activity recorded yet"
              description="Governance actions on your account — approvals, policy acceptances, appeals, and decisions — are recorded here as they happen."
            />
          </div>
        }
        columns={[
          { header: "When", cell: (r) => fmtDateTime(r.created_at) },
          { header: "Action", cell: (r) => <span className="font-medium">{field(r, "action")}</span> },
          { header: "Actor", cell: (r) => <span className="capitalize text-muted-foreground">{field(r, "actor_type")}</span> },
          { header: "Subject", cell: (r) => <span className="text-muted-foreground">{field(r, "entity_type")}</span> },
        ]}
      />
    </div>
  )
}
