"use client"

// Stock editor — WIRED. Rows are the seller's real seller_inventory
// records (titles/SKUs joined from seller_listings); saving a quantity
// POSTs the adjustment to /api/seller/inventory, which updates the
// inventory row AND appends the movement-ledger entry. Bulk apply
// saves each selected row the same way.

import { useEffect, useState } from "react"
import { Boxes, Check } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { SellerLoading, sellerPost } from "@/components/pawz/seller/SellerData"
import { cn } from "@/lib/utils"

type StockRow = {
  id: string
  listingId: string
  sku: string
  product: string
  quantity: number
  reserved: number
  bin: string
}

type UnstockedListing = {
  id: string
  sku: string
  title: string
}

export default function InventoryStockPage() {
  const [rows, setRows] = useState<StockRow[] | null>(null)
  const [unstocked, setUnstocked] = useState<UnstockedListing[]>([])
  const [initQty, setInitQty] = useState<Record<string, string>>({})
  const [reloadKey, setReloadKey] = useState(0)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [bulkValue, setBulkValue] = useState("")
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [toast, setToast] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const showToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(null), 3000)
  }

  useEffect(() => {
    let cancelled = false
    Promise.all([
      fetch("/api/seller/inventory", { cache: "no-store" }).then((r) => r.json()),
      fetch("/api/seller/catalog", { cache: "no-store" }).then((r) => r.json()),
    ])
      .then(([inv, cat]) => {
        if (cancelled) return
        if (inv.error) throw new Error(inv.error)
        const listings = new Map<string, { title?: string; sku?: string }>(
          (Array.isArray(cat.listings) ? cat.listings : []).map((l: Record<string, unknown>) => [
            String(l.id),
            { title: l.title as string, sku: l.sku as string },
          ]),
        )
        const mapped: StockRow[] = (Array.isArray(inv.inventory) ? inv.inventory : []).map(
          (r: Record<string, unknown>) => {
            const listing = listings.get(String(r.listing_id))
            return {
              id: String(r.id),
              listingId: String(r.listing_id ?? ""),
              sku: listing?.sku || "—",
              product: listing?.title || "Listing",
              quantity: Number(r.available ?? 0),
              reserved: Number(r.reserved ?? 0),
              bin: String(r.bin_location ?? ""),
            }
          },
        )
        setRows(mapped)
        // Listings with no inventory row yet — the initialize-stock
        // panel below creates their row (POST { listing_id, available }).
        const stockedListingIds = new Set(mapped.map((r) => r.listingId))
        setUnstocked(
          (Array.isArray(cat.listings) ? cat.listings : [])
            .filter((l: Record<string, unknown>) => !stockedListingIds.has(String(l.id)))
            .map((l: Record<string, unknown>) => ({
              id: String(l.id),
              sku: String(l.sku || "—"),
              title: String(l.title || "Listing"),
            })),
        )
      })
      .catch((e) => {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : "Failed to load stock")
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const initializeStock = async (listing: UnstockedListing) => {
    const qty = Number(initQty[listing.id] ?? "")
    if (!Number.isInteger(qty) || qty < 0) {
      showToast("Enter a whole number of 0 or more.")
      return
    }
    setSaving(true)
    try {
      await sellerPost("/api/seller/inventory", { listing_id: listing.id, available: qty })
      showToast(`Stock initialized for ${listing.sku}.`)
      setReloadKey((k) => k + 1)
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Initialize failed")
    } finally {
      setSaving(false)
    }
  }

  const setDraft = (id: string, value: string) => setDrafts((d) => ({ ...d, [id]: value }))

  const saveRow = async (row: StockRow, qty: number): Promise<boolean> => {
    try {
      await sellerPost("/api/seller/inventory", { inventory_id: row.id, available: qty })
      setRows((r) => (r || []).map((x) => (x.id === row.id ? { ...x, quantity: qty } : x)))
      return true
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Save failed")
      return false
    }
  }

  const commitDraft = async (row: StockRow) => {
    const raw = drafts[row.id]
    if (raw === undefined) return
    const qty = Number(raw)
    if (!Number.isInteger(qty) || qty < 0) {
      showToast("Enter a whole number of 0 or more.")
      return
    }
    setSaving(true)
    if (await saveRow(row, qty)) {
      setDrafts((d) => {
        const next = { ...d }
        delete next[row.id]
        return next
      })
      showToast(`Stock updated for ${row.sku}.`)
    }
    setSaving(false)
  }

  const toggleSelect = (id: string) =>
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const applyBulk = async () => {
    const qty = Number(bulkValue)
    if (!Number.isInteger(qty) || qty < 0) {
      showToast("Enter a whole number of 0 or more.")
      return
    }
    if (selected.size === 0) {
      showToast("Select at least one SKU first.")
      return
    }
    setSaving(true)
    let ok = 0
    for (const row of (rows || []).filter((r) => selected.has(r.id))) {
      if (await saveRow(row, qty)) ok++
    }
    setSelected(new Set())
    setBulkValue("")
    setSaving(false)
    showToast(`Bulk update applied to ${ok} SKU${ok === 1 ? "" : "s"}.`)
  }

  if (rows === null && !loadError) return <SellerLoading label="Loading your stock…" />
  if (loadError) {
    return <p className="text-sm text-destructive">Couldn't load stock: {loadError}</p>
  }
  const list = rows || []
  const allSelected = list.length > 0 && list.every((r) => selected.has(r.id))

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <a
          href="/api/seller/inventory/export"
          className="inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted"
        >
          Export inventory CSV
        </a>
      </div>
      {unstocked.length > 0 && (
        <div className="rounded-xl border bg-card p-4">
          <h2 className="font-semibold">Listings without a stock record</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            These listings have no inventory row yet. Set an initial quantity to create one —
            the opening quantity is recorded in your movement ledger.
          </p>
          <div className="mt-3 space-y-2">
            {unstocked.map((l) => (
              <div key={l.id} className="flex flex-wrap items-center gap-3 text-sm">
                <span className="font-mono text-xs">{l.sku}</span>
                <span className="min-w-40 flex-1">{l.title}</span>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={initQty[l.id] ?? ""}
                  onChange={(e) => setInitQty((q) => ({ ...q, [l.id]: e.target.value }))}
                  placeholder="0"
                  aria-label={`Initial quantity for ${l.sku}`}
                  className="w-24 rounded-lg border bg-background px-2 py-1.5 text-sm"
                />
                <button
                  type="button"
                  onClick={() => initializeStock(l)}
                  disabled={saving}
                  className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  Initialize stock
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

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
              className="mt-1 block w-32 rounded-lg border bg-background px-3 py-2 text-sm"
              disabled={list.length === 0}
            />
          </div>
          <button
            type="button"
            onClick={applyBulk}
            disabled={list.length === 0 || saving}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            Apply to selected ({selected.size})
          </button>
          <p className="w-full text-xs text-muted-foreground">
            Select SKUs below, enter a quantity, and apply it to all selected rows at once. Every
            change is recorded in your movement ledger.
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
                    setSelected(allSelected ? new Set() : new Set(list.map((r) => r.id)))
                  }
                  aria-label="Select all SKUs"
                  disabled={list.length === 0}
                />
              </th>
              <th className="px-4 py-3 font-medium">SKU</th>
              <th className="px-4 py-3 font-medium">Product</th>
              <th className="px-4 py-3 font-medium">Available</th>
              <th className="px-4 py-3 font-medium">Reserved</th>
              <th className="px-4 py-3 font-medium">Bin</th>
              <th className="px-4 py-3 font-medium">Edit</th>
              <th className="w-24 px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {list.map((row) => (
              <tr key={row.id} className="border-b last:border-0">
                <td className="px-4 py-3">
                  <input
                    type="checkbox"
                    checked={selected.has(row.id)}
                    onChange={() => toggleSelect(row.id)}
                    aria-label={`Select ${row.sku}`}
                  />
                </td>
                <td className="px-4 py-3 font-mono text-xs">{row.sku}</td>
                <td className="px-4 py-3">{row.product}</td>
                <td className="px-4 py-3 font-semibold">{row.quantity}</td>
                <td className="px-4 py-3 text-muted-foreground">{row.reserved}</td>
                <td className="px-4 py-3 text-muted-foreground">{row.bin || "—"}</td>
                <td className="px-4 py-3">
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={drafts[row.id] ?? ""}
                    onChange={(e) => setDraft(row.id, e.target.value)}
                    placeholder={String(row.quantity)}
                    aria-label={`New quantity for ${row.sku}`}
                    className="w-24 rounded-lg border bg-background px-2 py-1.5 text-sm"
                  />
                </td>
                <td className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => commitDraft(row)}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium",
                      drafts[row.id] !== undefined
                        ? "bg-primary text-primary-foreground hover:bg-primary/90"
                        : "text-muted-foreground"
                    )}
                    disabled={drafts[row.id] === undefined || saving}
                  >
                    <Check className="h-3.5 w-3.5" />
                    Save
                  </button>
                </td>
              </tr>
            ))}
            {list.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-8">
                  <SellerEmptyState
                    icon={Boxes}
                    title="No SKUs to manage"
                    description="Your stock list will appear here once inventory records exist for your listings."
                    actionLabel="Go to listings"
                    actionHref="/seller/catalog/listings"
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
