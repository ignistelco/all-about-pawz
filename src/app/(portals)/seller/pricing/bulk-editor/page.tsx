'use client'

// Bulk price editor — every listing with its current price, edited
// in place. Saving writes a new price row per changed listing via
// PATCH /api/seller/products/[id] (the same write the product editor
// uses), so the storefront and the buy box see the new price at once.

import { useEffect, useState } from "react"
import { BadgeDollarSign, Loader2, Save } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoadError, SellerLoading, fmtCents } from "@/components/pawz/seller/SellerData"

type Product = Record<string, unknown> & { id: string; name?: string; price_cents?: number }

export default function BulkEditorPage() {
  const [products, setProducts] = useState<Product[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const load = async () => {
    try {
      const res = await fetch("/api/seller/products", { cache: "no-store" })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`)
      setProducts(json.products as Product[])
      setEdits({})
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load listings")
    }
  }

  useEffect(() => {
    load()
  }, [])

  const changed = (products ?? []).filter((p) => {
    const v = edits[String(p.id)]
    return v !== undefined && v !== "" && Math.round(Number(v) * 100) !== (Number(p.price_cents) || 0)
  })

  const save = async () => {
    setSaving(true)
    setNotice(null)
    let ok = 0
    const failures: string[] = []
    for (const p of changed) {
      const cents = Math.round(Number(edits[String(p.id)]) * 100)
      try {
        const res = await fetch(`/api/seller/products/${p.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ price_cents: cents }),
        })
        if (!res.ok) {
          const json = await res.json().catch(() => ({}))
          throw new Error(json.error || `HTTP ${res.status}`)
        }
        ok += 1
      } catch (err) {
        failures.push(`${p.name || p.id}: ${err instanceof Error ? err.message : "failed"}`)
      }
    }
    setSaving(false)
    setNotice(
      failures.length === 0
        ? `Saved new prices for ${ok} listing${ok === 1 ? "" : "s"}.`
        : `Saved ${ok}. Failed: ${failures.join("; ")}`
    )
    await load()
  }

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Bulk Editor"
        description="Adjust prices across many listings at once. Each saved price posts immediately."
      />
      {notice && (
        <div className="rounded-md border bg-muted/40 p-3 text-sm">{notice}</div>
      )}
      {products === null && !error ? (
        <SellerLoading />
      ) : error ? (
        <SellerLoadError message={error} />
      ) : (products?.length ?? 0) === 0 ? (
        <SellerEmptyState
          icon={BadgeDollarSign}
          title="No listings to price"
          description="Create a listing first — once it exists, its price can be edited here in bulk with the rest of your catalog."
          actionLabel="Create a listing"
          actionHref="/seller/catalog/listings/new/single"
        />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/40 text-left">
                <th className="px-4 py-3 font-medium">Listing</th>
                <th className="px-4 py-3 font-medium">Current price</th>
                <th className="px-4 py-3 font-medium">New price</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {(products ?? []).map((p) => (
                <tr key={String(p.id)}>
                  <td className="px-4 py-3 font-medium">{String(p.name ?? "Untitled listing")}</td>
                  <td className="px-4 py-3 text-muted-foreground">{fmtCents(p.price_cents)}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1">
                      <span className="text-muted-foreground">$</span>
                      <input
                        value={edits[String(p.id)] ?? ((Number(p.price_cents) || 0) / 100).toFixed(2)}
                        onChange={(e) => setEdits((prev) => ({ ...prev, [String(p.id)]: e.target.value }))}
                        type="number"
                        min="0"
                        step="0.01"
                        className="w-28 rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus:border-primary"
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex items-center justify-between border-t px-4 py-3">
            <span className="text-sm text-muted-foreground">
              {changed.length} unsaved change{changed.length === 1 ? "" : "s"}
            </span>
            <button
              type="button"
              onClick={save}
              disabled={saving || changed.length === 0}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save prices
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
