'use client'

import { KpiView } from "../_components/KpiView"

export default function NegativeFeedbackPage() {
  return (
    <KpiView
      title="Negative Feedback"
      description="Buyer feedback outcomes on your orders — from your recorded KPI snapshots."
      match={(k) => k.includes("feedback") || k.includes("negative") || k.includes("rating")}
      emptyTitle="No feedback snapshots yet"
      emptyDescription="Feedback snapshots are recorded as buyers rate their orders. None have been recorded for your account yet."
    />
  )
}
