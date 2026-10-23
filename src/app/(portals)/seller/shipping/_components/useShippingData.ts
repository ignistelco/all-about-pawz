'use client'

// Shared hook + helpers for the Shipping section.
import { useEffect, useState } from "react"

export type ShippingData = {
  templates: any[]
  carriers: any[]
  labels: any[]
  exceptions: any[]
  promises: any[]
  /** Region ids the seller selected at onboarding (Step 7) — delivery
   *  promises are scoped to these markets. */
  markets: string[]
  tables: Record<string, boolean>
}

export function useShippingData() {
  const [data, setData] = useState<ShippingData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = () => {
    setLoading(true)
    fetch("/api/seller/shipping", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error)
        setData({
          templates: d.templates || [],
          carriers: d.carriers || [],
          labels: d.labels || [],
          exceptions: d.exceptions || [],
          promises: d.promises || [],
          markets: d.markets || [],
          tables: d.tables || {},
        })
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }

  useEffect(reload, [])

  return { data, loading, error, reload }
}

export function field(row: any, ...keys: string[]): string {
  for (const k of keys) {
    const v = row?.[k]
    if (v !== undefined && v !== null && String(v) !== "") return String(v)
  }
  return "—"
}

export function formatDate(iso?: string | null): string {
  if (!iso) return "—"
  const d = new Date(iso)
  return isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
}
