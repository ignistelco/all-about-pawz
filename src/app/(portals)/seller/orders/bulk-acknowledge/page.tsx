'use client'

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowLeft, CheckCheck, Loader2, PackageSearch } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  OrderRow,
  filterOrders,
  orderTotal,
  orderCustomer,
  formatOrderDate,
} from "../_components/OrdersTable"

export default function BulkAcknowledgePage() {
  const [orders, setOrders] = useState<OrderRow[] | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [working, setWorking] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = () => {
    setOrders(null)
    fetch("/api/seller/orders", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error)
        // Only orders still waiting for acknowledgement belong here —
        // "unshipped" also matches acknowledged orders, which have
        // nothing left to acknowledge (the bulk route now refuses to
        // re-stamp them, so listing them only inflated the count).
        setOrders(
          filterOrders(Array.isArray(d.orders) ? d.orders : [], "unshipped").filter(
            (o) => String(o.fulfillment_status || "").toLowerCase() !== "acknowledged",
          ),
        )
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

  const acknowledge = async () => {
    if (!selected.size) return
    setWorking(true)
    setResult(null)
    setError(null)
    try {
      const r = await fetch("/api/seller/orders/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [...selected], action: "acknowledge" }),
      })
      const d = await r.json()
      if (d.error) throw new Error(d.error)
      setResult(`Acknowledged ${d.updated} order${d.updated === 1 ? "" : "s"}.`)
      setSelected(new Set())
      load()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Bulk acknowledge failed")
    } finally {
      setWorking(false)
    }
  }

  return (
    <div>
      <Link href="/seller/orders/unshipped" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back to unshipped
      </Link>
      <SellerPageHeader
        title="Bulk acknowledge"
        description="Confirm you've received these orders and will start fulfillment."
      />

      {result && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-2 text-sm text-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-300">{result}</p>}
      {error && <p className="mb-4 rounded-lg bg-destructive/10 px-4 py-2 text-sm text-destructive">{error}</p>}

      {orders === null ? (
        <div className="flex min-h-[200px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : orders.length === 0 ? (
        <SellerEmptyState
          icon={PackageSearch}
          title="Nothing to acknowledge"
          description="All orders have already been acknowledged or shipped."
        />
      ) : (
        <>
          <div className="mb-4 flex items-center gap-3">
            <button
              onClick={acknowledge}
              disabled={!selected.size || working}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {working ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCheck className="h-4 w-4" />}
              Acknowledge {selected.size} order{selected.size === 1 ? "" : "s"}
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
  )
}
