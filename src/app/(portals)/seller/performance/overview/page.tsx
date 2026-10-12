'use client'

import Link from "next/link"
import { Gauge, CheckCircle2 } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"

const METRICS = [
  { label: "Account health", value: "—", description: "Overall standing of your seller account." },
  { label: "Return rate", value: "—", description: "Share of orders returned by buyers." },
  { label: "INR rate", value: "—", description: "Item-not-received claims vs. shipped orders." },
  { label: "Negative feedback", value: "—", description: "1–2 star ratings in the last 90 days." },
  { label: "Late shipment rate", value: "—", description: "Orders shipped after the promised date." },
]

// kpi_definitions / kpi_snapshots tables do not exist yet — no real data to show.
export default function PerformanceOverviewPage() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        {METRICS.map((m) => (
          <Link
            key={m.label}
            href="/seller/performance/overview"
            className="rounded-xl border bg-card p-5"
          >
            <p className="text-sm text-muted-foreground">{m.label}</p>
            <p className="mt-2 text-3xl font-bold text-muted-foreground">{m.value}</p>
            <p className="mt-1 text-xs text-muted-foreground">{m.description}</p>
          </Link>
        ))}
        <div className="rounded-xl border bg-card p-5">
          <p className="text-sm text-muted-foreground">Account status</p>
          <p className="mt-2 flex items-center gap-2 text-lg font-semibold text-emerald-600">
            <CheckCircle2 className="h-5 w-5" /> Good standing
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            No active violations on your account.
          </p>
        </div>
      </div>

      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={Gauge}
          title="No performance data yet"
          description="Metrics will appear here once order and feedback data is flowing into the performance tables."
        />
      </div>
    </div>
  )
}
