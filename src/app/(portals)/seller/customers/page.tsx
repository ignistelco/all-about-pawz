'use client'

// Customers — the seller's OWN customer book (Tree A: /seller/customers).
// One row per buyer who ordered from THIS store, aggregated from the
// seller_orders bridge: orders, lifetime spend, average order value,
// first/last order, last order status, and the seller's private tags.
// Search by name/email, sort by spend / recency / order count / name,
// paginated, CSV-exportable. A store with no orders has no customers
// yet — the empty state says exactly that.

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { ChevronLeft, ChevronRight, Search, Users } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError,
  SellerLoading,
  SellerTable,
  StatusPill,
  fmtDate,
  fmtDollars,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface CustomerRow {
  customer_key: string
  customer_id: string | null
  name: string | null
  email: string | null
  order_count: number
  lifetime_spend: number
  avg_order_value: number
  first_order_at: string | null
  last_order_at: string | null
  last_status: string | null
  tags: string[]
}

interface CustomersResponse {
  customers: CustomerRow[]
  total: number
  page: number
  pageSize: number
}

const PAGE_SIZE = 25

export default function SellerCustomersPage() {
  const [input, setInput] = useState("")
  const [query, setQuery] = useState("")
  const [sort, setSort] = useState("spend")
  const [page, setPage] = useState(1)

  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(input.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(t)
  }, [input])

  const path = useMemo(() => {
    const sp = new URLSearchParams({
      sort,
      page: String(page),
      pageSize: String(PAGE_SIZE),
    })
    if (query) sp.set("q", query)
    return `/api/seller/customers?${sp.toString()}`
  }, [query, sort, page])

  const { data, loading, error } = useSellerApi<CustomersResponse>(path)
  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1

  return (
    <div className="mx-auto max-w-6xl p-6">
      <SellerPageHeader
        title="Customers"
        description="The buyers who ordered from your store — their orders, spend and history with you. Your notes and tags on each customer are private to your store."
        actionLabel="Export CSV"
        actionHref="/api/seller/customers/export"
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Search by name or email"
            className="w-full rounded-md border bg-background py-2 pl-9 pr-3 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          Sort by
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value)
              setPage(1)
            }}
            className="rounded-md border bg-background px-2 py-2 text-sm text-foreground outline-none focus:border-primary"
          >
            <option value="spend">Lifetime spend</option>
            <option value="recency">Most recent order</option>
            <option value="orders">Order count</option>
            <option value="name">Name</option>
          </select>
        </label>
      </div>

      {loading ? (
        <SellerLoading label="Loading your customers…" />
      ) : error ? (
        <SellerLoadError error={error} />
      ) : !data || data.customers.length === 0 ? (
        <SellerEmptyState
          icon={Users}
          title={query ? "No customers match your search" : "No customers yet"}
          description={
            query
              ? "Try a different name or email — only buyers who ordered from your store appear here."
              : "When buyers order from your store, they appear here with their full order history, spend, and your private notes and tags."
          }
        />
      ) : (
        <>
          <SellerTable
            columns={[
              {
                header: "Customer",
                cell: (row) => {
                  const c = row as unknown as CustomerRow
                  return (
                    <div>
                      <Link
                        href={`/seller/customers/${encodeURIComponent(c.customer_key)}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {c.name || c.email || "Customer"}
                      </Link>
                      {c.name && c.email && (
                        <div className="text-xs text-muted-foreground">{c.email}</div>
                      )}
                      {c.tags.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {c.tags.map((t) => (
                            <span
                              key={t}
                              className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                },
              },
              { header: "Orders", cell: (row) => String(row.order_count) },
              { header: "Lifetime spend", cell: (row) => fmtDollars(row.lifetime_spend) },
              { header: "Avg. order", cell: (row) => fmtDollars(row.avg_order_value) },
              { header: "First order", cell: (row) => fmtDate(row.first_order_at) },
              { header: "Last order", cell: (row) => fmtDate(row.last_order_at) },
              { header: "Last status", cell: (row) => <StatusPill value={row.last_status} /> },
            ]}
            rows={data.customers as unknown as Record<string, unknown>[]}
            empty={<></>}
          />
          <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {data.total} customer{data.total === 1 ? "" : "s"} · Page {data.page} of {totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" /> Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 disabled:opacity-40"
              >
                Next <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
