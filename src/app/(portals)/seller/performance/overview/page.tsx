'use client'

// Performance overview — the seller's account-health record at a
// glance: the latest value of every KPI the platform tracks for them
// (seller_kpi_snapshots against seller_kpi_definitions), and their
// standing, which is DERIVED — from their real violation record —
// never a hardcoded "Good standing" label. The original page printed
// fake "—" metrics beside a hardcoded standing banner; both are gone.

import Link from "next/link"
import { AlertTriangle, ArrowRight, CheckCircle2, Gauge } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"
import { fmtKpiValue, latestByKey, type PerformanceData } from "../_components/KpiView"
import { RefreshMeasurements } from "../../analytics/_components/FactsView"

interface GovernanceData {
  violations: Record<string, unknown>[]
}

const LINKS = [
  { href: "/seller/performance/late-shipment", label: "Late shipment rate" },
  { href: "/seller/performance/return-rate", label: "Return rate" },
  { href: "/seller/performance/inr-rate", label: "Item-not-received rate" },
  { href: "/seller/performance/negative-feedback", label: "Negative feedback" },
  { href: "/seller/performance/carrier", label: "Carrier performance" },
  { href: "/seller/performance/regional", label: "Regional performance" },
]

export default function PerformanceOverviewPage() {
  const perf = useSellerApi<PerformanceData>("/api/seller/performance")
  const gov = useSellerApi<GovernanceData>("/api/seller/governance")

  if (perf.loading || gov.loading) return <SellerLoading label="Loading your performance…" />
  if (perf.error || !perf.data) return <SellerLoadError error={perf.error || "Failed to load"} />

  const openViolations = (gov.data?.violations || []).filter(
    (v) => !["resolved", "closed", "dismissed"].includes(String(v.status || "").toLowerCase()),
  ).length

  const defs = new Map(perf.data.definitions.map((d) => [String(d.key), d]))
  const latest = latestByKey(perf.data.snapshots)
  const keys = [...latest.keys()].sort()

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Performance Overview"
        description="Your account health — KPI snapshots recorded by the platform and your governance standing."
      />

      <RefreshMeasurements onDone={() => perf.reload()} />

      {openViolations === 0 ? (
        <div className="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
          <span>
            <strong>Good standing</strong> — no open violations on your record.{" "}
            <Link href="/seller/governance/violations" className="font-medium text-primary hover:underline">
              View governance record
            </Link>
          </span>
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span>
            <strong>Action needed</strong> — {openViolations} open violation{openViolations === 1 ? "" : "s"} on
            your record.{" "}
            <Link href="/seller/governance/violations" className="font-medium underline">
              Review and appeal
            </Link>
          </span>
        </div>
      )}

      {keys.length === 0 ? (
        <div className="rounded-xl border bg-card p-6">
          <SellerEmptyState
            icon={Gauge}
            title="No KPI snapshots yet"
            description="The platform records KPI snapshots (late shipment, return rate, item-not-received, feedback) as your orders flow. None have been recorded for your account yet."
          />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {keys.map((key) => {
            const def = defs.get(key)
            const snap = latest.get(key)!
            return (
              <div key={key} className="rounded-xl border bg-card p-5">
                <p className="text-sm text-muted-foreground">
                  {String(def?.name || key.replace(/_/g, " "))}
                </p>
                <p className="mt-2 text-3xl font-bold">{fmtKpiValue(def, snap)}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {def?.target != null
                    ? `Target ${String(def.target)}${def.unit ? ` ${String(def.unit)}` : ""}`
                    : "No published target"}
                </p>
              </div>
            )
          })}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className="flex items-center justify-between rounded-xl border bg-card p-4 transition-colors hover:bg-muted/40"
          >
            <span className="font-medium">{l.label}</span>
            <ArrowRight className="h-4 w-4 text-muted-foreground" />
          </Link>
        ))}
      </div>
    </div>
  )
}
