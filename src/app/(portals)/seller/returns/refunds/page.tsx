'use client'

// Refunds — the money record (seller_refunds + the platform's
// commerce_refunds ledger, merged by the returns API) plus the
// adjustment desk (F.5): a partial money correction on a return that
// is NOT a return refund — it executes through the same Stripe path
// and owner gate as a refund, is recorded as an adjustment, and never
// moves the return request's lifecycle. Full refunds are issued from
// the request itself on the Requests page, where its context lives.

import { useState } from "react"
import Link from "next/link"
import { Loader2, Wallet } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useReturnsData, field, formatDate, refundAmount } from "../_components/useReturnsData"

export default function RefundsPage() {
  const { data, loading, error, reload } = useReturnsData()
  const [requestKey, setRequestKey] = useState("")
  const [orderId, setOrderId] = useState("")
  const [amount, setAmount] = useState("")
  const [method, setMethod] = useState("original_payment")
  const [reason, setReason] = useState("")
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const issueAdjustment = async () => {
    const row = (data?.requests || []).find((r: any) => field(r, "id") === requestKey)
    if (!row && !orderId.trim()) {
      setNotice("Pick the return this adjustment belongs to (or enter its order).")
      return
    }
    if (!(Number(amount) > 0)) {
      setNotice("Enter the adjustment amount.")
      return
    }
    setSaving(true)
    setNotice(null)
    try {
      const r = await fetch("/api/seller/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "adjustment",
          request_id: row ? field(row, "id") : undefined,
          source: row ? row.source || "seller" : undefined,
          order_id: !row ? orderId.trim() : undefined,
          amount: Number(amount),
          refund_type: method,
          reason: reason.trim() || undefined,
        }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "The adjustment didn't go through — please try again.")
      setNotice(
        d.method === "original_payment"
          ? `Adjustment issued through Stripe${d.stripe_refund_id ? ` (${d.stripe_refund_id})` : ""} and recorded.`
          : "Adjustment recorded.",
      )
      setAmount("")
      setReason("")
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "The adjustment didn't go through — please try again.")
    } finally {
      setSaving(false)
    }
  }

  const inputCls = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm"

  return (
    <div>
      <SellerPageHeader
        title="Refunds"
        description="Every refund and adjustment issued against your orders."
      />
      {notice && <p className="mb-4 rounded-md bg-muted px-4 py-2 text-sm">{notice}</p>}

      <div className="mb-6 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Issue an adjustment</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          A partial correction — the customer keeps the item for a credit, or a charge is corrected —
          recorded as an adjustment, not a return refund. The return request itself doesn't change.
          To refund a return in full, open it on the{" "}
          <Link href="/seller/returns/requests" className="font-medium text-primary hover:underline">
            Requests page
          </Link>
          .
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Return request</span>
            <select value={requestKey} onChange={(e) => setRequestKey(e.target.value)} className={inputCls}>
              <option value="">Choose a return…</option>
              {(data?.requests || []).map((r: any, i: number) => (
                <option key={field(r, "id") + i} value={field(r, "id")}>
                  #{field(r, "id").slice(0, 8)} · {field(r, "item_name")} · {String(r.status || "requested").replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">…or order ID (no return)</span>
            <input value={orderId} onChange={(e) => setOrderId(e.target.value)} placeholder="Order ID" className={inputCls} />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Amount ($)</span>
            <input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className={inputCls} />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Method</span>
            <select value={method} onChange={(e) => setMethod(e.target.value)} className={inputCls}>
              <option value="original_payment">Original payment method (via Stripe)</option>
              <option value="manual">Manual — I've already returned the money</option>
              <option value="store_credit">Store credit</option>
            </select>
          </label>
        </div>
        <label className="mt-3 block">
          <span className="mb-1 block text-sm font-medium">Reason (optional)</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} placeholder="e.g. Item arrived scratched — partial credit, customer keeps it" />
        </label>
        <button
          onClick={issueAdjustment}
          disabled={saving}
          className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Issue adjustment
        </button>
      </div>

      {loading ? (
        <div className="flex min-h-[300px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : error || !data ? (
        <p className="text-sm text-destructive">Couldn't load refunds: {error}</p>
      ) : data.refunds.length === 0 ? (
        <SellerEmptyState
          icon={Wallet}
          title="No refunds issued"
          description="You haven't issued any refunds yet."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Refund</th>
                <th className="px-4 py-3 font-medium">Order</th>
                <th className="px-4 py-3 font-medium text-right">Amount</th>
                <th className="px-4 py-3 font-medium">Method</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Date</th>
              </tr>
            </thead>
            <tbody>
              {data.refunds.map((r: any, i: number) => (
                <tr key={field(r, "id") + i} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-3 font-medium">#{field(r, "id").slice(0, 8)}</td>
                  <td className="px-4 py-3">#{field(r, "order_id", "orderId").slice(0, 8)}</td>
                  <td className="px-4 py-3 text-right font-medium">
                    {refundAmount(r)}
                  </td>
                  <td className="px-4 py-3 capitalize">{field(r, "refund_type", "refund_method").replace(/_/g, " ")}</td>
                  <td className="px-4 py-3 capitalize">{field(r, "status").replace(/_/g, " ")}</td>
                  <td className="px-4 py-3 text-muted-foreground">{formatDate(r.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
