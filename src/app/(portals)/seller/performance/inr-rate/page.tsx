'use client'

import { KpiView } from "../_components/KpiView"

export default function InrRatePage() {
  return (
    <KpiView
      title="Item-Not-Received Rate"
      description="How often buyers report an item never arrived — from your recorded KPI snapshots."
      match={(k) => k.includes("inr") || k.includes("not_received") || k.includes("item_not")}
      emptyTitle="No INR snapshots yet"
      emptyDescription="Item-not-received snapshots are recorded as delivery outcomes resolve. None have been recorded for your account yet."
    />
  )
}
