'use client'

// Violations — the seller's own record from seller_violations (Trust &
// Safety writes these from the admin side; the seller reads them here,
// data-graph F1). Standing is derived from the actual rows: open
// violations mean the account is NOT in good standing, and the page
// says so — it never prints a good-standing banner over real data.

import Link from "next/link"
import { AlertTriangle, CheckCircle2, Gavel } from "lucide-react"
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

interface GovernanceData {
  violations: Record<string, unknown>[]
  appeals: Record<string, unknown>[]
  investigations: Record<string, unknown>[]
}

const OPEN = (v: Record<string, unknown>) =>
  !["resolved", "closed", "dismissed"].includes(String(v.status || "").toLowerCase())

export default function ViolationsPage() {
  const { data, loading, error } = useSellerApi<GovernanceData>("/api/seller/governance")

  if (loading) return <SellerLoading label="Loading your violations…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const open = data.violations.filter(OPEN)
  const appealedIds = new Set(data.appeals.map((a) => String(a.violation_id)))

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Violations"
        description="Policy violations recorded against your account by Trust & Safety."
      />

      {open.length === 0 ? (
        <div className="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm">
          <CheckCircle2 className="h-5 w-5 text-emerald-600" />
          <span>
            Your account is in <strong>good standing</strong> — no open violations on record.
          </span>
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span>
            You have <strong>{open.length} open violation{open.length === 1 ? "" : "s"}</strong>.
            Review each one below — you can appeal a violation from the Appeals page.
          </span>
        </div>
      )}

      <SellerTable
        rows={data.violations}
        empty={
          <div className="rounded-xl border bg-card p-6">
            <SellerEmptyState
              icon={Gavel}
              title="No violations on record"
              description="No violations have been recorded against your account. If one is ever issued, it will appear here with its severity, status, and the policy it cites."
            />
          </div>
        }
        columns={[
          { header: "Violation", cell: (v) => <span className="font-medium capitalize">{field(v, "violation_type").replace(/_/g, " ")}</span> },
          { header: "Severity", cell: (v) => <StatusPill value={v.severity} /> },
          { header: "Status", cell: (v) => <StatusPill value={v.status} /> },
          { header: "Details", cell: (v) => <span className="text-muted-foreground">{field(v, "description")}</span> },
          { header: "Issued", cell: (v) => fmtDate(v.created_at) },
          {
            header: "Appeal",
            cell: (v) =>
              appealedIds.has(String(v.id)) ? (
                <span className="text-muted-foreground">Appeal on file</span>
              ) : OPEN(v) ? (
                <Link href="/seller/governance/appeals" className="font-medium text-primary hover:underline">
                  File appeal
                </Link>
              ) : (
                <span className="text-muted-foreground">—</span>
              ),
          },
        ]}
      />
    </div>
  )
}
