'use client'

// Shared analytics view over the seller's measured facts
// (seller_metric_facts) and generated insights (seller_insights),
// served by /api/seller/analytics. Facts are written by the
// platform's measurement jobs; when no fact matches a page's topic,
// the page says so plainly instead of charting nothing.

import { BarChart3 } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, StatusPill, field, fmtDate, useSellerApi,
} from "@/components/pawz/seller/SellerData"

export type AnalyticsData = {
  facts: Record<string, unknown>[]
  insights: Record<string, unknown>[]
  definitions: Record<string, unknown>[]
  runs: Record<string, unknown>[]
}

export function matchesAny(fact: Record<string, unknown>, needles: string[]): boolean {
  const key = (field(fact, "metric_key") || "").toLowerCase()
  const dim = (field(fact, "dimension") || "").toLowerCase()
  return needles.some((n) => key.includes(n) || dim.includes(n))
}

export function FactsView({
  title,
  description,
  needles,
  emptyTitle,
  emptyDescription,
  children,
}: {
  title: string
  description: string
  needles: string[]
  emptyTitle: string
  emptyDescription: string
  children?: React.ReactNode
}) {
  const { data, loading, error } = useSellerApi<AnalyticsData>("/api/seller/analytics")

  if (loading) {
    return (
      <div>
        <SellerPageHeader title={title} description={description} />
        <SellerLoading />
      </div>
    )
  }
  if (error || !data) {
    return (
      <div>
        <SellerPageHeader title={title} description={description} />
        <SellerLoadError message={error} />
      </div>
    )
  }

  const facts = data.facts.filter((f) => matchesAny(f, needles))
  const insights = data.insights.filter(
    (i) =>
      needles.some((n) =>
        `${field(i, "title")} ${field(i, "insight_type")} ${field(i, "body")}`.toLowerCase().includes(n)
      )
  )

  // Latest value per metric key.
  const latest = new Map<string, Record<string, unknown>>()
  for (const f of facts) {
    const key = field(f, "metric_key") || "metric"
    const prev = latest.get(key)
    if (!prev || String(f.measured_at ?? "") > String(prev.measured_at ?? "")) latest.set(key, f)
  }

  return (
    <div className="space-y-6">
      <SellerPageHeader title={title} description={description} />
      {children}
      {facts.length === 0 && insights.length === 0 ? (
        <SellerEmptyState icon={BarChart3} title={emptyTitle} description={emptyDescription} />
      ) : (
        <>
          {latest.size > 0 && (
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              {[...latest.entries()].slice(0, 8).map(([key, f]) => (
                <div key={key} className="rounded-xl border bg-card p-5">
                  <p className="text-sm capitalize text-muted-foreground">{key.replace(/_/g, " ")}</p>
                  <p className="mt-2 text-3xl font-bold tracking-tight">{Number(f.value).toLocaleString()}</p>
                  <p className="mt-1 text-xs text-muted-foreground">Measured {fmtDate(f.measured_at)}</p>
                </div>
              ))}
            </div>
          )}
          {insights.length > 0 && (
            <div className="rounded-xl border bg-card p-5">
              <h3 className="font-semibold">Insights</h3>
              <ul className="mt-3 space-y-3">
                {insights.map((i) => (
                  <li key={String(i.id)} className="text-sm">
                    <span className="font-medium">{field(i, "title") || "Insight"}</span>
                    {field(i, "body") && <span className="block text-muted-foreground">{field(i, "body")}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {facts.length > 0 && (
            <SellerTable
              columns={[
                { key: "metric_key", label: "Metric", render: (r) => field(r, "metric_key") },
                { key: "value", label: "Value", render: (r) => Number(r.value).toLocaleString() },
                { key: "dimension", label: "Dimension", render: (r) => field(r, "dimension") || "—" },
                { key: "measured_at", label: "Measured", render: (r) => fmtDate(r.measured_at) },
              ]}
              rows={facts.slice(0, 50)}
              empty="No measurements recorded."
            />
          )}
        </>
      )}
    </div>
  )
}

export function RunStatus({ status }: { status: string }) {
  return <StatusPill status={status} />
}
