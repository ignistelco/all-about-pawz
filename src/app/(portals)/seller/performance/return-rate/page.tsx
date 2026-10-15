'use client'

import { KpiView } from "../_components/KpiView"

export default function ReturnRatePage() {
  return (
    <KpiView
      title="Return Rate"
      description="The share of your orders that come back — from your recorded KPI snapshots."
      match={(k) => k.includes("return")}
      emptyTitle="No return snapshots yet"
      emptyDescription="Return-rate snapshots are recorded as your orders complete and returns close. None have been recorded for your account yet."
    />
  )
}
