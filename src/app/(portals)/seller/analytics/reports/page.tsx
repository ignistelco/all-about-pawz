"use client"

import { useState } from "react"
import { SellerPageHeader, SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { ClipboardList, Play } from "lucide-react"

const REPORT_TYPES = [
  { value: "sales", label: "Sales report" },
  { value: "orders", label: "Orders report" },
  { value: "inventory", label: "Inventory report" },
  { value: "payouts", label: "Payouts report" },
  { value: "traffic", label: "Traffic report" },
  { value: "returns", label: "Returns report" },
]

const DATE_RANGES = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "12m", label: "Last 12 months" },
]

export default function ReportsPage() {
  const [reportType, setReportType] = useState(REPORT_TYPES[0].value)
  const [dateRange, setDateRange] = useState(DATE_RANGES[1].value)
  const [notice, setNotice] = useState<string | null>(null)

  const handleRun = () => {
    setNotice(
      "Report generation isn't available yet — the underlying data sources are still being connected. Your settings are saved for when reports go live."
    )
  }

  return (
    <div>
      <SellerPageHeader
        title="Reports"
        description="Build and download reports on your sales, orders, inventory, and payouts."
      />

      <div className="rounded-xl border bg-card">
        <div className="border-b px-6 py-4">
          <h2 className="font-semibold">Report Builder</h2>
        </div>
        <div className="grid grid-cols-1 gap-4 px-6 py-6 md:grid-cols-3">
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">Report type</span>
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value)}
              className="rounded-md border bg-background px-3 py-2"
            >
              {REPORT_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">Date range</span>
            <select
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value)}
              className="rounded-md border bg-background px-3 py-2"
            >
              {DATE_RANGES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-end">
            <button
              type="button"
              onClick={handleRun}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              <Play className="h-4 w-4" /> Run Report
            </button>
          </div>
        </div>
        {notice && (
          <div className="border-t px-6 py-4">
            <p className="text-sm text-muted-foreground">{notice}</p>
          </div>
        )}
      </div>

      <div className="mt-6 overflow-hidden rounded-xl border bg-card">
        <div className="border-b px-6 py-4">
          <h2 className="font-semibold">Run History</h2>
        </div>
        <SellerEmptyState
          icon={ClipboardList}
          title="No reports generated yet"
          description="Reports you run will be listed here with their type, date range, and download link. Nothing to show yet."
        />
      </div>
    </div>
  )
}
