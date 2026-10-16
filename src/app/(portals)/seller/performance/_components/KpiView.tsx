'use client'

// Shared KPI surface for the Performance section. Reads the seller's
// real KPI record — definitions published by the platform
// (seller_kpi_definitions: name, target, threshold, unit) and the
// seller's snapshots (seller_kpi_snapshots) — and renders the latest
// value per KPI plus the snapshot history. When the platform has taken
// no snapshots yet, the page says exactly that; it never prints
// placeholder dashes or a standing the data doesn't support.

import { Gauge } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  fmtDate,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"
import { RefreshMeasurements } from "../../analytics/_components/FactsView"

export interface PerformanceData {
  definitions: Record<string, unknown>[]
  snapshots: Record<string, unknown>[]
}

export function latestByKey(snapshots: Record<string, unknown>[]) {
  const map = new Map<string, Record<string, unknown>>()
  for (const s of snapshots) {
    const key = String(s.kpi_key || "")
    if (!key) continue
    const prev = map.get(key)
    if (!prev || String(s.snapshot_date || "") > String(prev.snapshot_date || "")) {
      map.set(key, s)
    }
  }
  return map
}

export function fmtKpiValue(def: Record<string, unknown> | undefined, snap: Record<string, unknown>) {
  const v = Number(snap.value)
  if (!Number.isFinite(v)) return "—"
  const unit = String(def?.unit || "")
  if (unit === "%" || unit === "percent" || unit === "rate") return `${v.toFixed(2)}%`
  return `${v}${unit ? ` ${unit}` : ""}`
}

export function KpiView({
  title,
  description,
  match,
  emptyTitle,
  emptyDescription,
}: {
  title: string
  description: string
  /** KPI keys this page shows (substring/pattern match on kpi_key). */
  match: (key: string) => boolean
  emptyTitle: string
  emptyDescription: string
}) {
  const { data, loading, error, reload } = useSellerApi<PerformanceData>("/api/seller/performance")

  if (loading) return <SellerLoading label="Loading performance…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const defs = new Map(data.definitions.map((d) => [String(d.key), d]))
  const mine = data.snapshots.filter((s) => match(String(s.kpi_key || "")))
  const latest = latestByKey(mine)
  const keys = [...latest.keys()].sort()

  return (
    <div className="space-y-6">
      <SellerPageHeader title={title} description={description} />
      <RefreshMeasurements onDone={reload} />

      {keys.length === 0 ? (
        <div className="rounded-xl border bg-card p-6">
          <SellerEmptyState icon={Gauge} title={emptyTitle} description={emptyDescription} />
        </div>
      ) : (
        <>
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
                    {def?.target != null ? `Target ${String(def.target)}${def.unit ? ` ${String(def.unit)}` : ""} · ` : ""}
                    as of {fmtDate(snap.snapshot_date)}
                  </p>
                </div>
              )
            })}
          </div>

          <SellerTable
            rows={[...mine].sort((a, b) => String(b.snapshot_date).localeCompare(String(a.snapshot_date)))}
            empty={<></>}
            columns={[
              { header: "Metric", cell: (s) => String(defs.get(String(s.kpi_key))?.name || String(s.kpi_key).replace(/_/g, " ")) },
              { header: "Value", cell: (s) => fmtKpiValue(defs.get(String(s.kpi_key)), s) },
              { header: "Date", cell: (s) => fmtDate(s.snapshot_date) },
            ]}
          />
        </>
      )}
    </div>
  )
}
