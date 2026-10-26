'use client'

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { ArrowLeft, Printer, Loader2, PackageSearch, CheckCircle2, AlertCircle } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  OrderRow,
  filterOrders,
  orderTotal,
  orderCustomer,
  formatOrderDate,
} from "../_components/OrdersTable"

// Bulk ship: select unshipped orders and ship them through the real
// label path — POST /api/seller/orders/bulk-ship buys a carrier label
// per order (the same machinery as the single-order label flow) and
// marks shipped only the orders a real label was bought for. Results
// are per order: an order that can't ship (no carrier configured, no
// usable address, already labeled) stays unshipped and says why.
// Packing slips print only for orders that actually shipped.
type ShipResult =
  | { id: string; ok: true; carrier: string; trackingNumber: string; service: string; rateCents: number; labelUrl: string }
  | { id: string; ok: false; error: string; message: string }

export default function BulkShipPage() {
  const [orders, setOrders] = useState<OrderRow[] | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [working, setWorking] = useState(false)
  const [results, setResults] = useState<ShipResult[]>([])
  // Snapshot of the orders that really shipped in the last batch — taken
  // before the list reloads (shipped orders leave the unshipped list, so
  // the slips can't read them from `orders` afterwards).
  const [shippedRows, setShippedRows] = useState<OrderRow[]>([])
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

  const resultFor = (id: string) => results.find((r) => r.id === id)

  const shipAndPrint = async () => {
    if (!selected.size || !orders) return
    setWorking(true)
    setError(null)
    try {
      const r = await fetch("/api/seller/orders/bulk-ship", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [...selected] }),
      })
      const d = await r.json()
      if (d.error) throw new Error(d.error)
      const batch: ShipResult[] = Array.isArray(d.results) ? d.results : []
      setResults(batch)
      setShippedRows(
        orders.filter((o) => batch.some((x) => x.ok && x.id === String(o.id))),
      )
      setSelected(new Set())
      load()
      // Print packing slips only when at least one order really shipped.
      if (batch.some((x) => x.ok)) setTimeout(() => window.print(), 100)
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
          description="Buy a carrier label for each selected order and print packing slips for the ones that ship. Orders that can't ship stay here with the reason."
        />
      </div>

      {error && <p className="mb-4 rounded-lg bg-destructive/10 px-4 py-2 text-sm text-destructive print:hidden">{error}</p>}

      <div className="print:hidden">
        {orders === null ? (
          <div className="flex min-h-[200px] items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : orders.length === 0 && results.length === 0 ? (
          <SellerEmptyState
            icon={PackageSearch}
            title="Nothing to ship"
            description="All orders have already been shipped."
          />
        ) : (
          <>
            {orders.length > 0 && (
              <>
                <div className="mb-4 flex items-center gap-3">
                  <button
                    onClick={shipAndPrint}
                    disabled={!selected.size || working}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                  >
                    {working ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
                    Buy labels & ship {selected.size} order{selected.size === 1 ? "" : "s"}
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

            {results.length > 0 && (
              <div className="mt-6 rounded-xl border bg-card">
                <h3 className="border-b px-4 py-3 font-semibold">Shipment results</h3>
                <ul className="divide-y">
                  {results.map((r) => (
                    <li key={r.id} className="flex items-start gap-3 px-4 py-3 text-sm">
                      {r.ok ? (
                        <>
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-600" />
                          <span>
                            <span className="font-medium">Order #{r.id.slice(0, 8)} shipped</span>{" "}
                            <span className="text-muted-foreground">
                              — {r.carrier} {r.service} · tracking {r.trackingNumber}
                              {r.labelUrl ? (
                                <>
                                  {" · "}
                                  <a href={r.labelUrl} target="_blank" rel="noreferrer" className="underline">
                                    Print label
                                  </a>
                                </>
                              ) : null}
                            </span>
                          </span>
                        </>
                      ) : (
                        <>
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                          <span>
                            <span className="font-medium">Order #{r.id.slice(0, 8)} not shipped</span>{" "}
                            <span className="text-muted-foreground">— {r.message}</span>
                          </span>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
                {shippedRows.length > 0 && (
                  <div className="border-t px-4 py-3">
                    <button
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm hover:bg-muted"
                    >
                      <Printer className="h-4 w-4" /> Print {shippedRows.length} packing slip{shippedRows.length === 1 ? "" : "s"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Printable packing slips — only the orders that really shipped. */}
      {shippedRows.length > 0 && (
        <div ref={printRef} className="hidden print:block">
          {shippedRows.map((o) => {
            const r = resultFor(String(o.id))
            return (
              <div key={String(o.id)} className="mb-8 break-inside-avoid border p-6">
                <h2 className="text-lg font-bold">Packing slip — Order #{String(o.id).slice(0, 8)}</h2>
                <p className="mt-1 text-sm">Date: {formatOrderDate(o.created_at)}</p>
                <p className="text-sm">Customer: {orderCustomer(o)}</p>
                <p className="text-sm font-medium">Total: ${orderTotal(o).toFixed(2)}</p>
                {r && r.ok && (
                  <p className="text-sm">
                    {r.carrier} {r.service} · Tracking: {r.trackingNumber}
                  </p>
                )}
                <div className="mt-4 border-t pt-4 text-sm text-neutral-600">
                  Pull items from the order detail page before packing.
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
