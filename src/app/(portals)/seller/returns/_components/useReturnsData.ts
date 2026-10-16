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
  exemption_requests: any[]
  tables: Record<string, boolean>
}

export function useReturnsData() {
  const [data, setData] = useState<ReturnsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = () => {
    setLoading(true)
    fetch("/api/seller/returns", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error)
        setData({
          requests: d.requests || [],
          rules: d.rules || [],
          refunds: d.refunds || [],
          disputes: d.disputes || [],
          exemption_requests: d.exemption_requests || [],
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

export function centsToDollars(v: any): string {
  const n = Number(v)
  return isNaN(n) ? "—" : `$${(n / 100).toFixed(2)}`
}

/**
 * A refund row's amount in DOLLARS. seller_refunds.amount and
 * commerce_refunds.amount are dollar numerics in the live schema (the
 * admin refunds face reads them as dollars); only a row that carries an
 * explicit amount_cents is in cents. Treating the dollar amount as
 * cents understated every refund by 100×.
 */
export function refundDollars(row: any): number {
  if (row?.amount_cents !== undefined && row?.amount_cents !== null) {
    const n = Number(row.amount_cents)
    return isNaN(n) ? 0 : n / 100
  }
  const n = Number(row?.amount)
  return isNaN(n) ? 0 : n
}

export function refundAmount(row: any): string {
  if (!row || (row.amount_cents == null && row.amount == null)) return "—"
  return `$${refundDollars(row).toFixed(2)}`
}

/** Statuses after which a return request can no longer be actioned. */
export const REQUEST_TERMINAL = ["rejected", "refunded", "exchanged", "completed", "cancelled"]

export function isOpenRequest(row: any): boolean {
  return !REQUEST_TERMINAL.includes(String(row?.status || "requested").toLowerCase())
}

/** A dispute is open until the money is released/refunded/reversed or the case closes. */
export function isOpenDispute(row: any): boolean {
  return !["released", "refunded", "reversed", "closed", "won", "lost"].includes(
    String(row?.status || "open").toLowerCase(),
  )
}
