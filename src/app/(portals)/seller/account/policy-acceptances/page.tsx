'use client'

// Policy Acceptances — the seller's recorded acceptances
// (seller_policy_acceptances joined to the policies they accepted).
// This is the receipt for the Governance → Policies page and the
// onboarding acceptance step: same rows, read-only here.

import { FileCheck2 } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  fmtDate,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface PoliciesData {
  policies: Record<string, unknown>[]
  acceptances: Record<string, unknown>[]
}

export default function PolicyAcceptancesPage() {
  const { data, loading, error } = useSellerApi<PoliciesData>("/api/seller/policies")

  if (loading) return <SellerLoading label="Loading your policy acceptances…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const titleFor = (id: unknown) => {
    const p = data.policies.find((x) => String(x.id) === String(id))
    return p ? String(p.title) : "Policy"
  }

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Policy Acceptances"
        description="Every marketplace policy you have accepted, with the version you accepted and when."
      />
      <SellerTable
        rows={data.acceptances}
        empty={
          <div className="rounded-xl border bg-card p-6">
            <SellerEmptyState
              icon={FileCheck2}
              title="No acceptances recorded"
              description="When you accept a published marketplace policy — during onboarding or from Governance → Policies — the acceptance is recorded here with its version and date."
            />
          </div>
        }
        columns={[
          { header: "Policy", cell: (a) => <span className="font-medium">{titleFor(a.policy_id)}</span> },
          { header: "Version accepted", cell: (a) => `v${String(a.policy_version ?? 1)}` },
          { header: "Accepted", cell: (a) => fmtDate(a.accepted_at) },
        ]}
      />
    </div>
  )
}
