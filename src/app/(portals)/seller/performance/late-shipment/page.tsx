'use client'

import { KpiView } from "../_components/KpiView"

export default function LateShipmentPage() {
  return (
    <KpiView
      title="Late Shipment Rate"
      description="How often your shipments miss their delivery promise — from your recorded KPI snapshots."
      match={(k) => k.includes("late") || k.includes("shipment") || k.includes("on_time")}
      emptyTitle="No shipment snapshots yet"
      emptyDescription="Late-shipment and on-time snapshots are recorded as your orders ship. None have been recorded for your account yet."
    />
  )
}
