'use client'

// Shared hook + helpers for the Returns section.
// Fetches /api/seller/returns once; missing tables come back as empty
// arrays and each page renders an honest empty state.
import { useEffect, useState } from "react"

export type ReturnsData = {
  requests: any[]
  rules: any[]
  refunds: any[]
  disputes: any[]
  tables: Record<string, boolean>
}

export function useReturnsData() {
  const [data, setData] = useState<ReturnsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch("/api/seller/returns", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error)
        setData({
          requests: d.requests || [],
          rules: d.rules || [],
          refunds: d.refunds || [],
          disputes: d.disputes || [],
          tables: d.tables || {},
        })
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [])

  return { data, loading, error }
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

export function centsToDollars(v: any): string {
  const n = Number(v)
  return isNaN(n) ? "—" : `$${(n / 100).toFixed(2)}`
}
