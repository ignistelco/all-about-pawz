'use client'

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Package, Search, Plus, Loader2, X, FileSpreadsheet, Trash2 } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { SellerLoadError } from "@/components/pawz/seller/SellerData"
import { SellerSocialShare } from "@/components/pawz/seller/SellerSocialShare"

type Listing = {
  id: string
  name: string
  slug: string | null
  price_cents: number
  image: string | null
  sku?: string
  status?: string
  active?: boolean
  stock?: number | null
  health_score?: number | null
}

const STATUS_OPTIONS = ["All statuses", "Active", "Pending review", "Suppressed"]

function statusBadge(status?: string) {
  if (!status) return <span className="text-muted-foreground">—</span>
  const tone =
    status === "active"
      ? "bg-green-100 text-green-800"
      : status === "pending_review"
        ? "bg-amber-100 text-amber-800"
        : status === "suppressed"
          ? "bg-red-100 text-red-800"
          : "bg-muted text-muted-foreground"
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${tone}`}>
      {status.replace(/_/g, " ")}
    </span>
  )
}

export default function CatalogListingsPage() {
  const [listings, setListings] = useState<Listing[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("All statuses")
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkBusy, setBulkBusy] = useState(false)
  const [bulkNotice, setBulkNotice] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = () => {
    setLoadError(null)
    return fetch("/api/seller/products", { cache: "no-store" })
      .then((r) => {
        if (!r.ok) throw new Error(`Listings failed to load (${r.status})`)
        return r.json()
      })
      .then((d) => {
        if (d.error) throw new Error(d.error)
        setListings(Array.isArray(d.products) ? d.products : [])
      })
      .catch((e) => {
        // A failed read is an error state, never the "No listings yet"
        // empty state. (Census fix, 2026-10-23.)
        setLoadError(e instanceof Error ? e.message : "Listings failed to load")
      })
  }

  useEffect(() => {
    load().finally(() => setLoading(false))
  }, [])

  // Bulk delete — each selected listing is deleted through the same
  // ownership-checked DELETE as the listing editor; failures are
  // reported by name, never silently skipped.
  const deleteSelected = async () => {
    const chosen = listings.filter((l) => selected.has(l.id))
    if (chosen.length === 0) return
    if (!window.confirm(`Delete ${chosen.length} listing${chosen.length === 1 ? "" : "s"}? This removes each listing with its prices, media, and stock record. This cannot be undone.`)) return
    setBulkBusy(true)
    setBulkNotice(null)
    const failures: string[] = []
    let ok = 0
    for (const l of chosen) {
      try {
        const res = await fetch(`/api/seller/products/${l.id}`, { method: "DELETE" })
        const d = await res.json().catch(() => ({}))
        if (!res.ok || d.error) throw new Error(d.error || `HTTP ${res.status}`)
        ok++
      } catch (e) {
        failures.push(`${l.name}: ${e instanceof Error ? e.message : "failed"}`)
      }
    }
    setSelected(new Set())
    await load()
    setBulkBusy(false)
    setBulkNotice(
      failures.length === 0
        ? `Deleted ${ok} listing${ok === 1 ? "" : "s"}.`
        : `Deleted ${ok}. Failed: ${failures.join("; ")}`
    )
  }

  const filtered = useMemo(() => {
    return listings.filter((l) => {
      if (search.trim() && !l.name.toLowerCase().includes(search.toLowerCase())) return false
      if (statusFilter === "All statuses") return true
      return (l.status || "") === statusFilter.toLowerCase().replace(" ", "_")
    })
  }, [listings, search, statusFilter])

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAll = () => {
    setSelected((prev) =>
      prev.size === filtered.length ? new Set() : new Set(filtered.map((l) => l.id))
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Listings</h2>
          <p className="text-sm text-muted-foreground">
            {loading ? "Loading…" : `${filtered.length} of ${listings.length} listings`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/seller/catalog/listings/bulk"
            className="inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            <FileSpreadsheet className="h-4 w-4" /> Bulk CSV
          </Link>
          <Link
            href="/seller/catalog/listings/new"
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" /> Add listing
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-md">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name…"
            className="w-full rounded-lg border bg-background py-2 pl-10 pr-4 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border bg-background px-3 py-2 text-sm"
        >
          {STATUS_OPTIONS.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        {selected.size > 0 && (
          <span className="inline-flex items-center gap-2 rounded-lg bg-muted px-3 py-1.5 text-sm">
            {selected.size} selected
            <button
              onClick={deleteSelected}
              disabled={bulkBusy}
              className="inline-flex items-center gap-1 rounded-lg border border-destructive/40 px-2 py-1 text-xs font-medium text-destructive hover:bg-destructive/5 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" /> {bulkBusy ? "Deleting…" : "Delete selected"}
            </button>
            <button
              onClick={() => setSelected(new Set())}
              className="text-muted-foreground hover:text-foreground"
              aria-label="Clear selection"
            >
              <X className="h-4 w-4" />
            </button>
          </span>
        )}
      </div>

      {bulkNotice && (
        <div className="rounded-lg border bg-muted/40 p-3 text-sm">{bulkNotice}</div>
      )}

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : loadError ? (
        <div className="space-y-3">
          <SellerLoadError error={loadError} />
          <div className="text-center">
            <button
              type="button"
              onClick={() => {
                setLoading(true)
                void load().finally(() => setLoading(false))
              }}
              className="text-sm font-medium text-primary hover:underline"
            >
              Try again
            </button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <SellerEmptyState
          icon={Package}
          title="No listings yet"
          description="You haven't added any products to your catalog. Add your first listing to start selling."
          actionLabel="Add Your First Listing"
          actionHref="/seller/catalog/listings/new"
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left">
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={filtered.length > 0 && selected.size === filtered.length}
                    onChange={toggleAll}
                    aria-label="Select all listings"
                  />
                </th>
                <th className="px-4 py-3 font-medium text-muted-foreground">SKU</th>
                <th className="px-4 py-3 font-medium text-muted-foreground">Title</th>
                <th className="px-4 py-3 font-medium text-muted-foreground">Status</th>
                <th className="px-4 py-3 font-medium text-muted-foreground">Price</th>
                <th className="px-4 py-3 font-medium text-muted-foreground">Stock</th>
                <th className="px-4 py-3 font-medium text-muted-foreground">Health</th>
                <th className="px-4 py-3 font-medium text-muted-foreground">Promote</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((l) => (
                <tr key={l.id} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selected.has(l.id)}
                      onChange={() => toggle(l.id)}
                      aria-label={`Select ${l.name}`}
                    />
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{l.sku || "—"}</td>
                  <td className="px-4 py-3">
                    <Link
                      href={`/seller/catalog/listings/${l.id}`}
                      className="flex items-center gap-3 font-medium hover:text-primary"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
                        {l.image ? (
                          <img src={l.image} alt="" className="h-full w-full object-contain" />
                        ) : (
                          <Package className="h-5 w-5 text-muted-foreground/50" />
                        )}
                      </span>
                      <span className="line-clamp-2">{l.name}</span>
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    {statusBadge(l.status)}
                    {l.active === false && (
                      <span className="ml-1.5 inline-block rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                        Retired
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-semibold">
                    ${(l.price_cents / 100).toFixed(2)}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {l.stock != null ? l.stock : "—"}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {l.health_score != null ? (
                      <span className="font-semibold text-foreground">{l.health_score}</span>
                    ) : (
                      <span title="Not scored yet — scores are recorded when the platform reviews the listing">Not scored</span>
                    )}
                  </td>
                  <td className="min-w-56 px-4 py-3 align-top">
                    <SellerSocialShare
                      listingId={l.id}
                      title={l.name}
                      slug={l.slug}
                      imageUrl={l.image}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
