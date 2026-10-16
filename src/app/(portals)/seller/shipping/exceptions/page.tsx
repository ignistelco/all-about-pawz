'use client'

import { useState } from "react"
import { Loader2, AlertTriangle } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useShippingData, field, formatDate } from "../_components/useShippingData"

export default function ShippingExceptionsPage() {
  const { data, loading, error, reload } = useShippingData()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const setStatus = async (row: any, action: "resolve" | "reopen") => {
    const id = field(row, "id")
    setBusyId(id)
    setNotice(null)
    try {
      const r = await fetch("/api/seller/shipping", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "exception", id, action }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "That update didn't go through — please try again.")
      setNotice(action === "resolve" ? "Exception marked resolved." : "Exception reopened.")
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "That update didn't go through — please try again.")
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div>
      <SellerPageHeader
        title="Shipping exceptions"
        description="Deliveries that hit a problem — address issues, delays, lost packages."
      />
      {notice && <p className="mb-4 rounded-md bg-muted px-4 py-2 text-sm">{notice}</p>}
      {loading ? (
        <div className="flex min-h-[300px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : error || !data ? (
        <p className="text-sm text-destructive">Couldn't load exceptions: {error}</p>
      ) : data.exceptions.length === 0 ? (
        <SellerEmptyState
          icon={AlertTriangle}
          title="No shipping exceptions"
          description="All of your shipments are moving normally — nothing needs attention."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Exception</th>
                <th className="px-4 py-3 font-medium">Order</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">Notes</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Actions</th>
                <th className="px-4 py-3 font-medium">Date</th>
              </tr>
            </thead>
            <tbody>
              {data.exceptions.map((e: any, i: number) => (
                <tr key={field(e, "id") + i} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-3 font-medium">#{field(e, "id").slice(0, 8)}</td>
                  <td className="px-4 py-3">#{field(e, "order_id", "orderId").slice(0, 8)}</td>
                  <td className="px-4 py-3 capitalize">{field(e, "exception_type", "type").replace(/_/g, " ")}</td>
                  <td className="px-4 py-3 text-muted-foreground">{field(e, "notes")}</td>
                  <td className="px-4 py-3 capitalize">{field(e, "status").replace(/_/g, " ")}</td>
                  <td className="px-4 py-3">
                    {String(e.status || "open").toLowerCase() === "resolved" ? (
                      <button onClick={() => setStatus(e, "reopen")} disabled={busyId !== null} className="rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50">
                        {busyId === field(e, "id") ? "Working…" : "Reopen"}
                      </button>
                    ) : (
                      <button onClick={() => setStatus(e, "resolve")} disabled={busyId !== null} className="rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50">
                        {busyId === field(e, "id") ? "Working…" : "Mark resolved"}
                      </button>
                    )}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{formatDate(e.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
