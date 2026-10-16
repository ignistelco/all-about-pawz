'use client'

// Regional Performance — metric facts broken out by dimension
// (seller_metric_facts carries a dimension column — region is where
// regional performance lives). computeSellerMetrics writes regional
// facts with dimension {region: STATE}, the state parsed from each
// attributed order's shipping address; orders without a parseable
// state produce no regional fact, and the page stays honestly empty
// until a compute run records some.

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

  // dimension is jsonb: regional facts carry { region: "ST" } (written by
  // computeSellerMetrics from the state in each order's shipping
  // address). Only facts with a real region dimension belong here —
  // period/pricing/inventory facts carry other dimensions and don't.
  const regionOf = (f: Record<string, unknown>): string => {
    const dim = f.dimension
    if (dim && typeof dim === "object") return String((dim as Record<string, unknown>).region || "")
    if (typeof dim === "string" && dim.trim().startsWith("{")) {
      try {
        return String((JSON.parse(dim) as Record<string, unknown>).region || "")
      } catch {
        return ""
      }
    }
    return ""
  }
  const regional = data.facts.filter(
    (f) => regionOf(f) !== "" || String(f.metric_key || "").includes("region"),
  )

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
          { header: "Region", cell: (f) => regionOf(f) || field(f, "dimension") },
          { header: "Value", cell: (f) => field(f, "value") },
          { header: "Measured", cell: (f) => fmtDate(f.measured_at) },
        ]}
      />
    </div>
  )
}
