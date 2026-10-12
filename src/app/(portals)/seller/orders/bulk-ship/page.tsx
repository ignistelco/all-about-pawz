'use client'

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { ArrowLeft, Printer, Loader2, PackageSearch } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  OrderRow,
  filterOrders,
  orderTotal,
  orderCustomer,
  formatOrderDate,
} from "../_components/OrdersTable"

// Bulk ship: select unshipped orders, mark them shipped via the bulk API,
// then print a packing-slip summary generated only from the real order data.
export default function BulkShipPage() {
  const [orders, setOrders] = useState<OrderRow[] | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [working, setWorking] = useState(false)
  const [shipped, setShipped] = useState<OrderRow[]>([])
  const [error, setError] = useState<string | null>(null)
  const printRef = useRef<HTMLDivElement>(null)

  const load = () => {
    setOrders(null)
    fetch("/api/seller/orders", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error)
        setOrders(filterOrders(Array.isArray(d.orders) ? d.orders : [], "unshipped"))
      })
      .catch((e) => setError(e.message))
  }

  useEffect(load, [])

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const shipAndPrint = async () => {
    if (!selected.size || !orders) return
    setWorking(true)
    setError(null)
    try {
      const r = await fetch("/api/seller/orders/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [...selected], action: "ship" }),
      })
      const d = await r.json()
      if (d.error) throw new Error(d.error)
      const justShipped = orders.filter((o) => selected.has(String(o.id)))
      setShipped(justShipped)
      setSelected(new Set())
      load()
      // Let the printable section render, then print.
      setTimeout(() => window.print(), 100)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Bulk ship failed")
    } finally {
      setWorking(false)
    }
  }

  return (
    <div>
      <Link href="/seller/orders/unshipped" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground print:hidden">
        <ArrowLeft className="h-4 w-4" /> Back to unshipped
      </Link>
      <div className="print:hidden">
        <SellerPageHeader
          title="Bulk ship"
          description="Mark orders shipped and print packing slips for the batch."
        />
      </div>

      {error && <p className="mb-4 rounded-md bg-destructive/10 px-4 py-2 text-sm text-destructive print:hidden">{error}</p>}

      <div className="print:hidden">
        {orders === null ? (
          <div className="flex min-h-[200px] items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : orders.length === 0 ? (
          <SellerEmptyState
            icon={PackageSearch}
            title="Nothing to ship"
            description="All orders have already been shipped."
          />
        ) : (
          <>
            <div className="mb-4 flex items-center gap-3">
              <button
                onClick={shipAndPrint}
                disabled={!selected.size || working}
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {working ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
                Mark shipped & print {selected.size} packing slip{selected.size === 1 ? "" : "s"}
              </button>
              <button
                onClick={() => setSelected(new Set(orders.map((o) => String(o.id))))}
                className="text-sm text-muted-foreground hover:text-foreground"
              >
                Select all
              </button>
            </div>
            <div className="overflow-x-auto rounded-xl border bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-4 py-3"><span className="sr-only">Select</span></th>
                    <th className="px-4 py-3 font-medium">Order</th>
                    <th className="px-4 py-3 font-medium">Date</th>
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => {
                    const id = String(o.id)
                    return (
                      <tr key={id} className="border-b last:border-0 hover:bg-muted/30">
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            checked={selected.has(id)}
                            onChange={() => toggle(id)}
                            className="h-4 w-4 rounded border-input"
                            aria-label={`Select order ${id.slice(0, 8)}`}
                          />
                        </td>
                        <td className="px-4 py-3 font-medium">#{id.slice(0, 8)}</td>
                        <td className="px-4 py-3 text-muted-foreground">{formatOrderDate(o.created_at)}</td>
                        <td className="px-4 py-3 text-muted-foreground">{orderCustomer(o)}</td>
                        <td className="px-4 py-3 text-right font-medium">${orderTotal(o).toFixed(2)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Printable packing slips — only the orders just shipped. */}
      {shipped.length > 0 && (
        <div ref={printRef} className="hidden print:block">
          {shipped.map((o) => (
            <div key={String(o.id)} className="mb-8 break-inside-avoid border p-6">
              <h2 className="text-lg font-bold">Packing slip — Order #{String(o.id).slice(0, 8)}</h2>
              <p className="mt-1 text-sm">Date: {formatOrderDate(o.created_at)}</p>
              <p className="text-sm">Customer: {orderCustomer(o)}</p>
              <p className="text-sm font-medium">Total: ${orderTotal(o).toFixed(2)}</p>
              <div className="mt-4 border-t pt-4 text-sm text-neutral-600">
                Pull items from the order detail page before packing.
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
