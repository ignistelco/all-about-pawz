'use client'

import { KpiView } from "../_components/KpiView"

export default function CarrierPage() {
  return (
    <KpiView
      title="Carrier Performance"
      description="Delivery performance across the carriers you ship with — from your recorded KPI snapshots."
      match={(k) => k.includes("carrier") || k.includes("delivery") || k.includes("on_time")}
      emptyTitle="No carrier snapshots yet"
      emptyDescription="Carrier snapshots are recorded as your shipments are delivered. None have been recorded for your account yet."
    />
  )
}
