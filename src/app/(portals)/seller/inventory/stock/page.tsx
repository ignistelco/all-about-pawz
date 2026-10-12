"use client"

import { useState } from "react"
import { Boxes, Check } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { cn } from "@/lib/utils"

type StockRow = {
  sku: string
  product: string
  quantity: number
}

export default function InventoryStockPage() {
  // Wired to the inventory table when it exists; empty until then.
  const [rows, setRows] = useState<StockRow[]>([])
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [bulkValue, setBulkValue] = useState("")
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [toast, setToast] = useState<string | null>(null)

  const showToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(null), 2500)
  }

  const setDraft = (sku: string, value: string) =>
    setDrafts((d) => ({ ...d, [sku]: value }))

  const commitDraft = (sku: string) => {
    const raw = drafts[sku]
    if (raw === undefined) return
    const qty = Number(raw)
    if (!Number.isInteger(qty) || qty < 0) {
      showToast("Enter a whole number of 0 or more.")
      return
    }
    setRows((r) => r.map((row) => (row.sku === sku ? { ...row, quantity: qty } : row)))
    setDrafts((d) => {
      const next = { ...d }
      delete next[sku]
      return next
    })
    showToast(`Stock updated for ${sku}.`)
  }

  const toggleSelect = (sku: string) =>
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(sku)) next.delete(sku)
      else next.add(sku)
      return next
    })

  const applyBulk = () => {
    const qty = Number(bulkValue)
    if (!Number.isInteger(qty) || qty < 0) {
      showToast("Enter a whole number of 0 or more.")
      return
    }
    if (selected.size === 0) {
      showToast("Select at least one SKU first.")
      return
    }
    setRows((r) =>
      r.map((row) => (selected.has(row.sku) ? { ...row, quantity: qty } : row))
    )
    setSelected(new Set())
    setBulkValue("")
    showToast("Bulk update applied.")
  }

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.sku))

  return (
    <div className="space-y-4">
      <div className="rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="bulk-qty" className="text-xs font-medium text-muted-foreground">
              Bulk set quantity
            </label>
            <input
              id="bulk-qty"
              type="number"
              min={0}
              step={1}
              value={bulkValue}
              onChange={(e) => setBulkValue(e.target.value)}
              placeholder="0"
              className="mt-1 block w-32 rounded-md border bg-background px-3 py-2 text-sm"
              disabled={rows.length === 0}
            />
          </div>
          <button
            type="button"
            onClick={applyBulk}
            disabled={rows.length === 0}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            Apply to selected ({selected.size})
          </button>
          <p className="w-full text-xs text-muted-foreground">
            Select SKUs below, enter a quantity, and apply it to all selected rows at once.
          </p>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50 text-left">
              <th className="w-10 px-4 py-3">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={() =>
                    setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.sku)))
                  }
                  aria-label="Select all SKUs"
                  disabled={rows.length === 0}
                />
              </th>
              <th className="px-4 py-3 font-medium">SKU</th>
              <th className="px-4 py-3 font-medium">Product</th>
              <th className="px-4 py-3 font-medium">Current stock</th>
              <th className="px-4 py-3 font-medium">Edit</th>
              <th className="w-24 px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.sku} className="border-b last:border-0">
                <td className="px-4 py-3">
                  <input
                    type="checkbox"
                    checked={selected.has(row.sku)}
                    onChange={() => toggleSelect(row.sku)}
                    aria-label={`Select ${row.sku}`}
                  />
                </td>
                <td className="px-4 py-3 font-mono text-xs">{row.sku}</td>
                <td className="px-4 py-3">{row.product}</td>
                <td className="px-4 py-3 font-semibold">{row.quantity}</td>
                <td className="px-4 py-3">
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={drafts[row.sku] ?? ""}
                    onChange={(e) => setDraft(row.sku, e.target.value)}
                    placeholder={String(row.quantity)}
                    aria-label={`New quantity for ${row.sku}`}
                    className="w-24 rounded-md border bg-background px-2 py-1.5 text-sm"
                  />
                </td>
                <td className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => commitDraft(row.sku)}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium",
                      drafts[row.sku] !== undefined
                        ? "bg-primary text-primary-foreground hover:bg-primary/90"
                        : "text-muted-foreground"
                    )}
                    disabled={drafts[row.sku] === undefined}
                  >
                    <Check className="h-3.5 w-3.5" />
                    Save
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8">
                  <SellerEmptyState
                    icon={Boxes}
                    title="No SKUs to manage"
                    description="Your stock list will appear here once you add products with inventory."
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
