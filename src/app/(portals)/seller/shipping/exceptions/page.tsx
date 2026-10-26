'use client'

import { useEffect, useState } from "react"
import { Loader2, AlertTriangle } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useShippingData, field, formatDate } from "../_components/useShippingData"

const EXCEPTION_TYPES = [
  { value: "address_issue", label: "Address issue" },
  { value: "delayed", label: "Delayed in transit" },
  { value: "lost", label: "Lost package" },
  { value: "damaged", label: "Damaged in transit" },
  { value: "delivery_failed", label: "Delivery failed" },
  { value: "returned_to_sender", label: "Returned to sender" },
  { value: "other", label: "Other" },
]

export default function ShippingExceptionsPage() {
  const { data, loading, error, reload } = useShippingData()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  // G.6 report form state
  const [orders, setOrders] = useState<{ id: string; fulfillment_status?: string | null; status?: string | null }[]>([])
  const [repOrderId, setRepOrderId] = useState("")
  const [repType, setRepType] = useState("address_issue")
  const [repNotes, setRepNotes] = useState("")
  const [reporting, setReporting] = useState(false)

  useEffect(() => {
    fetch("/api/seller/orders", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setOrders(Array.isArray(d.orders) ? d.orders : []))
      .catch(() => setOrders([]))
  }, [])

  const report = async () => {
    setReporting(true)
    setNotice(null)
    try {
      const r = await fetch("/api/seller/shipping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "exception",
          exception_type: repType,
          order_id: repOrderId || undefined,
          notes: repNotes.trim() || undefined,
        }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "The report didn't go through — please try again.")
      setNotice("Exception reported — it's in the list below as open.")
      setRepOrderId("")
      setRepNotes("")
      setRepType("address_issue")
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "The report didn't go through — please try again.")
    } finally {
      setReporting(false)
    }
  }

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
      {notice && <p className="mb-4 rounded-lg bg-muted px-4 py-2 text-sm">{notice}</p>}

      <div className="mb-6 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Report an exception</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Tell the record about a delivery problem — it lands here as an open exception you (and the
          platform) can track to resolution. Label-purchase failures are also recorded here automatically.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Order (optional)</span>
            <select
              value={repOrderId}
              onChange={(e) => setRepOrderId(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="">No specific order</option>
              {orders.map((o) => (
                <option key={String(o.id)} value={String(o.id)}>
                  #{String(o.id).slice(0, 8)} · {String(o.fulfillment_status || o.status || "pending").replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Problem</span>
            <select
              value={repType}
              onChange={(e) => setRepType(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            >
              {EXCEPTION_TYPES.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="mt-3 block">
          <span className="mb-1 block text-sm font-medium">What happened</span>
          <textarea
            value={repNotes}
            onChange={(e) => setRepNotes(e.target.value)}
            rows={3}
            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            placeholder="e.g. Carrier shows the parcel held at the depot since Tuesday — customer is asking for an update."
          />
        </label>
        <button
          onClick={report}
          disabled={reporting}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {reporting && <Loader2 className="h-4 w-4 animate-spin" />} Report exception
        </button>
      </div>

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
                      <button onClick={() => setStatus(e, "reopen")} disabled={busyId !== null} className="rounded-lg border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50">
                        {busyId === field(e, "id") ? "Working…" : "Reopen"}
                      </button>
                    ) : (
                      <button onClick={() => setStatus(e, "resolve")} disabled={busyId !== null} className="rounded-lg border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50">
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
