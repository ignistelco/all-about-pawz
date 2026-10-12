"use client"

import { useState } from "react"
import { BadgeDollarSign, Save } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"

type PriceRow = {
  sku: string
  product: string
  price: number
  salePrice?: number
}

export default function BulkEditorPage() {
  // Wired to the listings' pricing data when available; empty until then.
  const [rows, setRows] = useState<PriceRow[]>([])
  const [drafts, setDrafts] = useState<Record<string, { price?: string; salePrice?: string }>>({})
  const [toast, setToast] = useState<string | null>(null)

  const setDraft = (sku: string, field: "price" | "salePrice", value: string) =>
    setDrafts((d) => ({ ...d, [sku]: { ...d[sku], [field]: value } }))

  const hasEdits = Object.values(drafts).some(
    (d) => d.price !== undefined || d.salePrice !== undefined
  )

  const saveAll = () => {
    for (const [sku, d] of Object.entries(drafts)) {
      for (const [field, raw] of Object.entries(d)) {
        if (raw === undefined) continue
        const value = Number(raw)
        if (!Number.isFinite(value) || value < 0) {
          setToast(`Invalid ${field} for ${sku}: enter 0 or more.`)
          return
        }
      }
    }
    // No backend yet — apply locally and confirm.
    setRows((rs) =>
      rs.map((row) => {
        const d = drafts[row.sku]
        if (!d) return row
        return {
          ...row,
          price: d.price !== undefined ? Number(d.price) : row.price,
          salePrice:
            d.salePrice !== undefined && d.salePrice !== ""
              ? Number(d.salePrice)
              : d.salePrice === ""
                ? undefined
                : row.salePrice,
        }
      })
    )
    setDrafts({})
    setToast("Prices saved.")
    window.setTimeout(() => setToast(null), 2500)
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          Edit prices and sale prices, then save everything at once.
        </p>
        <button
          type="button"
          onClick={saveAll}
          disabled={!hasEdits}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          Save changes
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50 text-left">
              <th className="px-4 py-3 font-medium">SKU</th>
              <th className="px-4 py-3 font-medium">Product</th>
              <th className="px-4 py-3 font-medium">Price</th>
              <th className="px-4 py-3 font-medium">Sale price</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.sku} className="border-b last:border-0">
                <td className="px-4 py-3 font-mono text-xs">{row.sku}</td>
                <td className="px-4 py-3">{row.product}</td>
                <td className="px-4 py-3">
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={drafts[row.sku]?.price ?? ""}
                    onChange={(e) => setDraft(row.sku, "price", e.target.value)}
                    placeholder={`$${row.price.toFixed(2)}`}
                    aria-label={`Price for ${row.sku}`}
                    className="w-32 rounded-md border bg-background px-2 py-1.5 text-sm"
                  />
                </td>
                <td className="px-4 py-3">
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={drafts[row.sku]?.salePrice ?? ""}
                    onChange={(e) => setDraft(row.sku, "salePrice", e.target.value)}
                    placeholder={row.salePrice !== undefined ? `$${row.salePrice.toFixed(2)}` : "—"}
                    aria-label={`Sale price for ${row.sku}`}
                    className="w-32 rounded-md border bg-background px-2 py-1.5 text-sm"
                  />
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-8">
                  <SellerEmptyState
                    icon={BadgeDollarSign}
                    title="No listings to price"
                    description="Your listings will appear here for bulk price edits once your catalog is live."
                    actionLabel="Go to Products"
                    actionHref="/seller/products"
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {toast && (
        <div className="fixed bottom-6 right-6 z-50 rounded-lg bg-foreground px-4 py-3 text-sm font-medium text-background shadow-lg">
          {toast}
        </div>
      )}
    </div>
  )
}
