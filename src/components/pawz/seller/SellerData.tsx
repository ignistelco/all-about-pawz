'use client'

// ---------------------------------------------------------------------------
// SellerData — the shared client kit for seller-center surfaces.
//
// Every seller surface reads through useSellerApi (session-scoped seller
// APIs under /api/seller/*) and renders one of three truthful states:
// loading, the real rows, or an honest empty state. Formatters match the
// money units of the layer they serve: commerce totals are cents,
// seller_* money columns are dollars.
// ---------------------------------------------------------------------------

import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"

export function useSellerApi<T>(path: string) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true)
    fetch(path, { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`)
        return d as T
      })
      .then((d) => {
        if (!cancelled) {
          setData(d)
          setError(null)
        }
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load")
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [path, reloadKey])

  return { data, loading, error, reload: () => setReloadKey((k) => k + 1) }
}

export async function sellerPost(path: string, body: Record<string, unknown>) {
  const r = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`)
  return d
}

export function SellerLoading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex min-h-[240px] items-center justify-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="h-6 w-6 animate-spin" /> {label}
    </div>
  )
}

export function SellerLoadError({ error }: { error: string }) {
  return (
    <div className="rounded-xl border bg-card p-8 text-center">
      <p className="text-sm font-medium text-destructive">Couldn&apos;t load this page</p>
      <p className="mt-1 text-sm text-muted-foreground">{error}</p>
    </div>
  )
}

/** First present value among keys — seller rows are schemaless JSON here. */
export function field(row: Record<string, unknown> | null | undefined, ...keys: string[]): string {
  if (!row) return "—"
  for (const k of keys) {
    const v = row[k]
    if (v !== null && v !== undefined && v !== "") return String(v)
  }
  return "—"
}

export function fmtDate(iso?: unknown): string {
  if (!iso) return "—"
  const d = new Date(String(iso))
  return isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
}

export function fmtDateTime(iso?: unknown): string {
  if (!iso) return "—"
  const d = new Date(String(iso))
  return isNaN(d.getTime())
    ? "—"
    : d.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
}

/** seller_* money columns are dollars. */
export function fmtDollars(v?: unknown): string {
  const n = Number(v)
  return isNaN(n) ? "—" : `$${n.toFixed(2)}`
}

/** commerce_* totals are cents. */
export function fmtCents(v?: unknown): string {
  const n = Number(v)
  return isNaN(n) ? "—" : `$${(n / 100).toFixed(2)}`
}

export function StatusPill({ value }: { value?: unknown }) {
  const label = String(value ?? "—").replace(/_/g, " ")
  return (
    <span className="inline-flex rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium capitalize text-muted-foreground">
      {label}
    </span>
  )
}

export interface SellerColumn {
  header: string
  cell: (row: Record<string, unknown>) => React.ReactNode
  className?: string
}

export function SellerTable({
  columns,
  rows,
  empty,
}: {
  columns: SellerColumn[]
  rows: Record<string, unknown>[]
  empty: React.ReactNode
}) {
  if (rows.length === 0) return <>{empty}</>
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b bg-muted/50 text-left">
            {columns.map((c) => (
              <th key={c.header} className="px-4 py-3 font-medium text-muted-foreground">
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={String(row.id ?? i)} className="border-b last:border-0 hover:bg-muted/30">
              {columns.map((c) => (
                <td key={c.header} className={`px-4 py-3 ${c.className || ""}`}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
