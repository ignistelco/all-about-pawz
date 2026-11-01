'use client'

// One report type's page: run control + the run history for that
// type, over /api/seller/analytics (definitions carry report_type;
// runs hang off definitions). A run computes from the seller's real
// records and its summary is shown from the run response; history
// keeps status + range (summaries aren't stored on the run row —
// the schema has no summary column, and the page doesn't pretend).
// "Download CSV" pulls the range's real rows from
// /api/seller/analytics/export — the rows behind the summary.

import { useState } from "react"
import { ClipboardList, Download, Loader2, Play } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, StatusPill, field, fmtDateTime, sellerPost, useSellerApi,
} from "@/components/pawz/seller/SellerData"

type AnalyticsData = {
  definitions: Record<string, unknown>[]
  runs: Record<string, unknown>[]
}

const RANGES = [
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
  { id: "90d", label: "Last 90 days" },
  { id: "12m", label: "Last 12 months" },
] as const

export default function ReportTypePage({
  reportType,
  title,
  description,
}: {
  reportType: string
  title: string
  description: string
}) {
  const { data, loading, error, reload } = useSellerApi<AnalyticsData>("/api/seller/analytics")
  const [range, setRange] = useState("30d")
  const [running, setRunning] = useState(false)
  const [runError, setRunError] = useState<string | null>(null)
  const [lastSummary, setLastSummary] = useState<string | null>(null)

  const defIds = new Set(
    (data?.definitions ?? []).filter((d) => field(d, "report_type") === reportType).map((d) => String(d.id))
  )
  const runs = (data?.runs ?? []).filter((r) => defIds.has(String(r.report_id)))

  const run = async () => {
    setRunning(true)
    setRunError(null)
    try {
      const out = (await sellerPost("/api/seller/analytics", {
        report_type: reportType,
        date_range: range,
      })) as { status: string; summary: Record<string, unknown>; failure: string | null }
      setLastSummary(
        out.status === "failed"
          ? out.failure || "The run failed."
          : Object.entries(out.summary).map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`).join(" · ") ||
              "Completed — no rows in range."
      )
      reload()
    } catch (err) {
      setRunError(err instanceof Error ? err.message : "Report run failed")
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="space-y-6">
      <SellerPageHeader title={title} description={description} />
      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-5">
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
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          Run report
        </button>
        <a
          href={`/api/seller/analytics/export?type=${reportType}&range=${range}`}
          className="inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted"
        >
          <Download className="h-4 w-4" />
          Download CSV
        </a>
        {runError && <p className="w-full text-sm text-destructive">{runError}</p>}
        {lastSummary && (
          <p className="w-full rounded-lg border bg-background p-3 text-sm">
            <span className="font-medium">Latest run: </span>
            {lastSummary}
          </p>
        )}
      </div>

      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : runs.length === 0 ? (
        <SellerEmptyState
          icon={ClipboardList}
          title="No runs yet"
          description="Run this report and its history will be kept here — every run, its range, and its outcome."
        />
      ) : (
        <SellerTable
          columns={[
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
          rows={runs}
          empty="No runs yet."
        />
      )}
    </div>
  )
}
