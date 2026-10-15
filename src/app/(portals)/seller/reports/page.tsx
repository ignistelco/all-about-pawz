'use client'

// Reports index (Tree A: /seller/reports) — the six report types and
// the seller's full run history across them.

import Link from "next/link"
import { ClipboardList } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, StatusPill, field, fmtDateTime, useSellerApi,
} from "@/components/pawz/seller/SellerData"

type AnalyticsData = {
  definitions: Record<string, unknown>[]
  runs: Record<string, unknown>[]
}

const TYPES = [
  { id: "catalog", label: "Catalog", desc: "Listings by state and brands carried." },
  { id: "pricing", label: "Pricing", desc: "Priced listings, AutoPrice rules, live promotions." },
  { id: "sales", label: "Sales", desc: "Orders and revenue by range." },
  { id: "assortment", label: "Assortment", desc: "Brands, categories, and authorizations." },
  { id: "fulfillment", label: "Fulfillment", desc: "Shipped, delivered, and late orders." },
  { id: "orders", label: "Orders", desc: "Order volume and revenue by range." },
]

export default function ReportsIndexPage() {
  const { data, loading, error } = useSellerApi<AnalyticsData>("/api/seller/analytics")

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Reports"
        description="Pick a report type to run it, or review every run below."
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {TYPES.map((t) => (
          <Link key={t.id} href={`/seller/reports/${t.id}`} className="rounded-xl border bg-card p-5 transition-colors hover:bg-muted/40">
            <span className="font-semibold">{t.label}</span>
            <span className="mt-1 block text-sm text-muted-foreground">{t.desc}</span>
          </Link>
        ))}
      </div>

      <h3 className="font-semibold">Run history</h3>
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : data.runs.length === 0 ? (
        <SellerEmptyState
          icon={ClipboardList}
          title="No reports run yet"
          description="Run any report type above and it will be recorded here — status, range, and outcome."
        />
      ) : (
        <SellerTable
          columns={[
            {
              key: "report",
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
              render: (r) => (field(r, "status") === "failed" ? field(r, "error_message") || "Failed" : "Completed"),
            },
            { key: "finished_at", label: "Finished", render: (r) => fmtDateTime(r.finished_at ?? r.started_at) },
          ]}
          rows={data.runs}
          empty="No runs yet."
        />
      )}
    </div>
  )
}
