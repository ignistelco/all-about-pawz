'use client'

// Shared analytics view over the seller's measured facts
// (seller_metric_facts) and generated insights (seller_insights),
// served by /api/seller/analytics. Facts are written by the
// platform's measurement engine (computeSellerMetrics, which derives
// every fact from the seller's real orders / listings / inventory /
// shipments); the "Refresh measurements" control runs that engine for
// THIS seller on demand (POST /api/seller/analytics, action "compute")
// — without it, a seller who never triggered a run would stare at
// empty states forever even with real sales on record. When no fact
// matches a page's topic, the page says so plainly instead of
// charting nothing.

import { useState } from "react"
import { BarChart3, Loader2, RefreshCw } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, StatusPill, field, fmtDate, sellerPost, useSellerApi,
} from "@/components/pawz/seller/SellerData"

/** Runs the measurement engine for the signed-in seller and reports
 *  what it wrote. Shared by the analytics FactsView and the
 *  performance KpiView (same engine writes the KPI snapshots). */
export function RefreshMeasurements({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const run = async () => {
    setBusy(true)
    setErr(null)
    setNote(null)
    try {
      const out = (await sellerPost("/api/seller/analytics", { action: "compute" })) as {
        factsWritten: number
        snapshotsWritten: number
      }
      setNote(
        `Measurements refreshed from your live records — ${out.factsWritten} fact${out.factsWritten === 1 ? "" : "s"} and ${out.snapshotsWritten} KPI snapshot${out.snapshotsWritten === 1 ? "" : "s"} recorded. Rates with no orders behind them are not recorded, by design.`,
      )
      onDone()
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Refresh failed")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={run}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Refresh measurements
        </button>
        <p className="text-sm text-muted-foreground">
          Recomputes these figures from your live orders, listings, inventory, and shipments.
        </p>
      </div>
      {err && <p className="mt-2 text-sm text-destructive">{err}</p>}
      {note && <p className="mt-2 text-sm text-emerald-600">{note}</p>}
    </div>
  )
}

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
  const { data, loading, error, reload } = useSellerApi<AnalyticsData>("/api/seller/analytics")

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
      <RefreshMeasurements onDone={reload} />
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
