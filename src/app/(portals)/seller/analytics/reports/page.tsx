'use client'

// Reports — run a report and the platform computes it from your real
// records on the spot (seller_report_definitions + seller_report_runs
// via /api/seller/analytics). A run reads your actual orders,
// inventory, payouts, and returns for the range you pick and closes
// with a summary — or fails honestly when a data source isn't
// connected (traffic, today).

import { useState } from "react"
import { ClipboardList, Download, Loader2, Play } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, StatusPill, field, fmtDateTime, sellerPost, useSellerApi,
} from "@/components/pawz/seller/SellerData"
import type { AnalyticsData } from "../_components/FactsView"

const TYPES = [
  { id: "sales", label: "Sales summary" },
  { id: "orders", label: "Orders summary" },
  { id: "inventory", label: "Inventory snapshot" },
  { id: "payouts", label: "Payouts summary" },
  { id: "returns", label: "Returns summary" },
  { id: "traffic", label: "Traffic summary" },
] as const

const RANGES = [
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
  { id: "90d", label: "Last 90 days" },
  { id: "12m", label: "Last 12 months" },
] as const

export default function ReportsPage() {
  const { data, loading, error, reload } = useSellerApi<AnalyticsData>("/api/seller/analytics")
  const [type, setType] = useState<string>("sales")
  const [range, setRange] = useState<string>("30d")
  const [running, setRunning] = useState(false)
  const [runError, setRunError] = useState<string | null>(null)
  const [lastResult, setLastResult] = useState<{
    status: string
    summary: Record<string, unknown>
    failure: string | null
  } | null>(null)

  const run = async () => {
    setRunning(true)
    setRunError(null)
    try {
      const out = (await sellerPost("/api/seller/analytics", { report_type: type, date_range: range })) as {
        status: string
        summary: Record<string, unknown>
        failure: string | null
      }
      setLastResult(out)
      reload()
    } catch (err) {
      setRunError(err instanceof Error ? err.message : "Report run failed")
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Reports"
        description="Generate a report from your real records — orders, inventory, payouts, and returns."
      />

      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-5">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted-foreground">Report</span>
          <select
            value={type}
            onChange={(e) => setType(e.target.value)}
            className="rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
          >
            {TYPES.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted-foreground">Range</span>
          <select
            value={range}
            onChange={(e) => setRange(e.target.value)}
            className="rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
          >
            {RANGES.map((r) => (
              <option key={r.id} value={r.id}>{r.label}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={run}
          disabled={running}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          Run report
        </button>
        {type !== "traffic" ? (
          <a
            href={`/api/seller/analytics/export?type=${type}&range=${range}`}
            className="inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            <Download className="h-4 w-4" />
            Download CSV
          </a>
        ) : (
          <span className="text-sm text-muted-foreground">
            No CSV for traffic — no storefront traffic source is connected yet.
          </span>
        )}
        {runError && <p className="w-full text-sm text-destructive">{runError}</p>}
        {lastResult && (
          <div className="w-full rounded-lg border bg-background p-3 text-sm">
            <span className="font-medium">Latest run: </span>
            {lastResult.status === "failed"
              ? lastResult.failure || "Failed"
              : Object.entries(lastResult.summary)
                  .map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`)
                  .join(" · ") || "Completed with no rows in range."}
          </div>
        )}
      </div>

      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : data.runs.length === 0 ? (
        <SellerEmptyState
          icon={ClipboardList}
          title="No reports run yet"
          description="Pick a report and a range above, then run it. Each run computes from your live records and keeps its summary here."
        />
      ) : (
        <SellerTable
          columns={[
            {
              key: "definition",
              label: "Report",
              render: (r) => {
                const def = data.definitions.find((d) => String(d.id) === String(r.report_id))
                return def ? field(def, "name") || "Report" : "Report"
              },
            },
            { key: "status", label: "Status", render: (r) => <StatusPill status={field(r, "status")} /> },
            {
              key: "detail",
              label: "Detail",
              render: (r) => {
                if (field(r, "status") === "failed") return field(r, "error_message") || "Failed"
                const def = data.definitions.find((d) => String(d.id) === String(r.report_id))
                const defn = (def?.definition ?? null) as Record<string, unknown> | null
                return defn?.date_range ? `Range: ${String(defn.date_range)}` : "Completed"
              },
            },
            { key: "finished_at", label: "Finished", render: (r) => fmtDateTime(r.finished_at ?? r.started_at) },
          ]}
          rows={data.runs}
          empty="No report runs yet."
        />
      )}
    </div>
  )
}
