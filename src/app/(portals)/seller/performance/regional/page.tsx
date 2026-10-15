'use client'

// Regional Performance — metric facts broken out by dimension
// (seller_metric_facts carries a dimension column — region is where
// regional performance lives). The platform's metric writer isn't
// producing facts yet, so this page renders whatever facts exist and
// an honest empty state until they do.

import { MapPin } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  fmtDate,
  field,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface AnalyticsData {
  facts: Record<string, unknown>[]
}

export default function RegionalPage() {
  const { data, loading, error } = useSellerApi<AnalyticsData>("/api/seller/analytics")

  if (loading) return <SellerLoading label="Loading regional performance…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const regional = data.facts.filter((f) => {
    const dim = f.dimension
    const hasDim = dim !== null && dim !== undefined && String(dim).trim() !== ""
    return hasDim || String(f.metric_key || "").includes("region")
  })

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Regional Performance"
        description="How your orders perform by buyer region, from your recorded metric facts."
      />
      <SellerTable
        rows={regional}
        empty={
          <div className="rounded-xl border bg-card p-6">
            <SellerEmptyState
              icon={MapPin}
              title="No regional data yet"
              description="Regional breakdowns are recorded as metric facts with a region dimension. None have been recorded for your account yet."
            />
          </div>
        }
        columns={[
          { header: "Metric", cell: (f) => <span className="font-medium">{field(f, "metric_key")}</span> },
          { header: "Region", cell: (f) => field(f, "dimension") },
          { header: "Value", cell: (f) => field(f, "value") },
          { header: "Measured", cell: (f) => fmtDate(f.measured_at) },
        ]}
      />
    </div>
  )
}
