'use client'

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Package, Search, Plus, Loader2, X, FileSpreadsheet } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { SellerSocialShare } from "@/components/pawz/seller/SellerSocialShare"

type Listing = {
  id: string
  name: string
  slug: string | null
  price_cents: number
  image: string | null
  sku?: string
  status?: string
  stock?: number | null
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

  useEffect(() => {
    fetch("/api/seller/products", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!d.error) setListings(Array.isArray(d.products) ? d.products : [])
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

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
            className="inline-flex items-center gap-1.5 rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            <FileSpreadsheet className="h-4 w-4" /> Bulk CSV
          </Link>
          <Link
            href="/seller/catalog/listings/new"
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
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
            className="w-full rounded-md border bg-background py-2 pl-10 pr-4 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border bg-background px-3 py-2 text-sm"
        >
          {STATUS_OPTIONS.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        {selected.size > 0 && (
          <span className="inline-flex items-center gap-2 rounded-md bg-muted px-3 py-1.5 text-sm">
            {selected.size} selected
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

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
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
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted">
                        {l.image ? (
                          <img src={l.image} alt="" className="h-full w-full object-contain" />
                        ) : (
                          <Package className="h-5 w-5 text-muted-foreground/50" />
                        )}
                      </span>
                      <span className="line-clamp-2">{l.name}</span>
                    </Link>
                  </td>
                  <td className="px-4 py-3">{statusBadge(l.status)}</td>
                  <td className="px-4 py-3 font-semibold">
                    ${(l.price_cents / 100).toFixed(2)}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {l.stock != null ? l.stock : "—"}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">—</td>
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
