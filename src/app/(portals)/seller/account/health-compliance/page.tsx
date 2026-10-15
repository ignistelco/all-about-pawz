'use client'

// Health Compliance — the seller's verification & compliance record:
// their verification tasks (verification_tasks — business / tax /
// document checks and their review status) and the category
// permissions that gate regulated categories. Both are the platform's
// real records for this seller — compliance items appear here when
// they're assigned or submitted, never as placeholders.

import { HeartPulse } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  StatusPill,
  fmtDate,
  field,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface OnboardingData {
  verificationTasks: Record<string, unknown>[]
}

interface CatalogData {
  categoryPermissions: Record<string, unknown>[]
}

export default function HealthCompliancePage() {
  const onb = useSellerApi<OnboardingData>("/api/seller/onboarding")
  const cat = useSellerApi<CatalogData>("/api/seller/catalog")

  if (onb.loading || cat.loading) return <SellerLoading label="Loading your compliance record…" />
  if (onb.error) return <SellerLoadError error={onb.error} />

  const verifications = onb.data?.verificationTasks || []
  const gated = (cat.data?.categoryPermissions || []).filter(
    (cp) => cp.requires_pro || !cp.is_allowed,
  )

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <SellerPageHeader
        title="Health Compliance"
        description="Certifications and checks required to sell pet health products."
      />

      <div>
        <h2 className="mb-3 font-semibold">Verification record</h2>
        <SellerTable
          rows={verifications}
          empty={
            <div className="rounded-xl border bg-card p-6">
              <SellerEmptyState
                icon={HeartPulse}
                title="No compliance items yet"
                description="Health compliance checks (licenses, certifications, product registrations) will appear here once they're assigned to your account. Your business and tax verifications from onboarding will show here too."
              />
            </div>
          }
          columns={[
            { header: "Check", cell: (v) => <span className="font-medium capitalize">{field(v, "task_type").replace(/_/g, " ")}</span> },
            { header: "Status", cell: (v) => <StatusPill value={v.status} /> },
            { header: "Submitted", cell: (v) => fmtDate(v.created_at) },
            { header: "Notes", cell: (v) => <span className="text-muted-foreground">{field(v, "notes")}</span> },
          ]}
        />
      </div>

      {gated.length > 0 && (
        <div>
          <h2 className="mb-3 font-semibold">Gated categories</h2>
          <ul className="divide-y rounded-xl border bg-card">
            {gated.map((cp, i) => (
              <li key={String(cp.id ?? i)} className="flex items-center justify-between px-5 py-3 text-sm">
                <span className="font-medium">{String(cp.category_key || "").replace(/_/g, " ")}</span>
                <span className="text-muted-foreground">
                  {cp.is_allowed ? "Allowed" : "Not allowed"}
                  {cp.requires_pro ? " · Requires Seller Pro" : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
