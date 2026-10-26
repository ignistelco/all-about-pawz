'use client'

// Return requests — both filing legs the returns API serves (customer-
// filed requests and the seller leg), each row carrying the actions its
// lifecycle state allows. Every action PATCHes /api/seller/returns and
// persists; refunds POST kind:"refund" and execute through the house
// payments pattern (Stripe when the order was paid through Stripe, an
// honestly-labelled manual/store-credit record otherwise).

import { useState } from "react"
import { Loader2, Inbox } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useReturnsData, field, formatDate, isOpenRequest } from "../_components/useReturnsData"

type ActionMode = "reject" | "refund" | "dispute"

const NEXT_ACTIONS: Record<string, { action: string; label: string }[]> = {
  requested: [{ action: "approve", label: "Approve" }],
  approved: [
    { action: "mark_shipped", label: "Await package" },
    { action: "receive", label: "Mark received" },
  ],
  awaiting_package: [{ action: "receive", label: "Mark received" }],
  in_transit: [{ action: "receive", label: "Mark received" }],
  received: [{ action: "complete", label: "Complete" }],
  inspection: [
    { action: "receive", label: "Mark received" },
    { action: "complete", label: "Complete" },
  ],
  approved_for_refund: [{ action: "complete", label: "Complete" }],
}

const REFUNDABLE = ["approved", "awaiting_package", "in_transit", "received", "inspection", "approved_for_refund"]

export default function ReturnRequestsPage() {
  const { data, loading, error, reload } = useReturnsData()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [panel, setPanel] = useState<{ row: any; mode: ActionMode } | null>(null)
  const [response, setResponse] = useState("")
  const [amount, setAmount] = useState("")
  const [method, setMethod] = useState("original_payment")
  const [reason, setReason] = useState("")

  const runTransition = async (row: any, action: string, resp?: string) => {
    const id = field(row, "id")
    setBusyId(id + action)
    setNotice(null)
    try {
      const r = await fetch("/api/seller/returns", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "request", id, source: row.source || "seller", action, response: resp || undefined }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "That update didn't go through — please try again.")
      setNotice(`Request #${id.slice(0, 8)} is now ${String(d.status || "").replace(/_/g, " ")}.`)
      setPanel(null)
      setResponse("")
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "That update didn't go through — please try again.")
    } finally {
      setBusyId(null)
    }
  }

  const runRefund = async () => {
    if (!panel) return
    const row = panel.row
    const id = field(row, "id")
    setBusyId(id + "refund")
    setNotice(null)
    try {
      const r = await fetch("/api/seller/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "refund",
          request_id: id,
          source: row.source || "seller",
          amount: amount.trim() === "" ? undefined : Number(amount),
          refund_type: method,
          reason: reason.trim() || undefined,
        }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "The refund didn't go through — please try again.")
      setNotice(
        d.method === "original_payment"
          ? `Refund issued through Stripe${d.stripe_refund_id ? ` (${d.stripe_refund_id})` : ""} and recorded.`
          : "Refund recorded. The request is now marked refunded.",
      )
      setPanel(null)
      setAmount("")
      setReason("")
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "The refund didn't go through — please try again.")
    } finally {
      setBusyId(null)
    }
  }

  const runDispute = async () => {
    if (!panel) return
    const row = panel.row
    const id = field(row, "id")
    if (!response.trim()) {
      setNotice("Say what you're disputing — the grounds open the case.")
      return
    }
    setBusyId(id + "dispute")
    setNotice(null)
    try {
      const r = await fetch("/api/seller/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "dispute_open",
          request_id: id,
          source: row.source || "seller",
          notes: response.trim(),
        }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "The dispute didn't open — please try again.")
      setNotice("Dispute opened — it's on the Disputes page, where you can add evidence to the case.")
      setPanel(null)
      setResponse("")
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "The dispute didn't open — please try again.")
    } finally {
      setBusyId(null)
    }
  }

  const btn = "rounded-lg border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50"
  const inputCls = "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"

  return (
    <div>
      <SellerPageHeader
        title="Return requests"
        description="Requests from customers to send items back — approve, track, receive, and refund them here."
      />
      {notice && <p className="mb-4 rounded-lg bg-muted px-4 py-2 text-sm">{notice}</p>}
      {loading ? (
        <div className="flex min-h-[300px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : error || !data ? (
        <p className="text-sm text-destructive">Couldn't load requests: {error}</p>
      ) : data.requests.length === 0 ? (
        <SellerEmptyState
          icon={Inbox}
          title="No return requests"
          description="You're all caught up — there are no pending return requests."
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Request</th>
                  <th className="px-4 py-3 font-medium">Order</th>
                  <th className="px-4 py-3 font-medium">Item</th>
                  <th className="px-4 py-3 font-medium">Reason</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.requests.map((r: any, i: number) => {
                  const id = field(r, "id")
                  const status = String(r.status || "requested").toLowerCase()
                  const transitions = NEXT_ACTIONS[status] || []
                  return (
                    <tr key={id + i} className="border-b last:border-0 hover:bg-muted/30">
                      <td className="px-4 py-3 font-medium">#{id.slice(0, 8)}</td>
                      <td className="px-4 py-3">
                        {r.order_number ? String(r.order_number) : `#${field(r, "order_id", "orderId").slice(0, 8)}`}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{field(r, "item_name")}</td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {field(r, "reason", "return_reason", "reason_code")}
                        {r.reason_category ? <span className="block text-xs capitalize">{String(r.reason_category).replace(/_/g, " ")}</span> : null}
                        {r.details ? <span className="block text-xs">{String(r.details)}</span> : null}
                        {r.seller_response ? <span className="block text-xs italic">Your response: {String(r.seller_response)}</span> : null}
                      </td>
                      <td className="px-4 py-3 capitalize">{status.replace(/_/g, " ")}</td>
                      <td className="px-4 py-3 text-muted-foreground">{formatDate(r.created_at)}</td>
                      <td className="px-4 py-3">
                        {isOpenRequest(r) ? (
                          <div className="flex flex-wrap gap-1.5">
                            {transitions.map((t) => (
                              <button
                                key={t.action}
                                className={btn}
                                disabled={busyId !== null}
                                onClick={() => runTransition(r, t.action)}
                              >
                                {busyId === id + t.action ? "Working…" : t.label}
                              </button>
                            ))}
                            {REFUNDABLE.includes(status) && (
                              <button
                                className={btn}
                                disabled={busyId !== null}
                                onClick={() => { setPanel({ row: r, mode: "refund" }); setAmount(""); setMethod("original_payment") }}
                              >
                                Issue refund
                              </button>
                            )}
                            <button
                              className={`${btn} border-destructive/40 text-destructive`}
                              disabled={busyId !== null}
                              onClick={() => { setPanel({ row: r, mode: "reject" }); setResponse("") }}
                            >
                              Reject
                            </button>
                            <button
                              className={btn}
                              disabled={busyId !== null}
                              onClick={() => { setPanel({ row: r, mode: "dispute" }); setResponse("") }}
                            >
                              Dispute
                            </button>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                            Closed
                            <button
                              className={btn}
                              disabled={busyId !== null}
                              onClick={() => { setPanel({ row: r, mode: "dispute" }); setResponse("") }}
                            >
                              Dispute
                            </button>
                          </span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {panel && (
            <div className="mt-4 rounded-xl border bg-card p-5">
              {panel.mode === "dispute" ? (
                <>
                  <h3 className="font-semibold">Dispute request #{field(panel.row, "id").slice(0, 8)}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Opens a case on the Disputes page — for an item that came back damaged, switched, or
                    never arrived, or an outcome you contest. Add evidence to the case there.
                  </p>
                  <label className="mt-3 block">
                    <span className="mb-1 block text-sm font-medium">Grounds for the dispute</span>
                    <textarea value={response} onChange={(e) => setResponse(e.target.value)} rows={3} className={inputCls} placeholder="What happened, and what outcome are you asking for…" />
                  </label>
                  <div className="mt-4 flex gap-2">
                    <button
                      className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
                      disabled={busyId !== null || !response.trim()}
                      onClick={runDispute}
                    >
                      {busyId ? "Working…" : "Open dispute"}
                    </button>
                    <button className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted" onClick={() => setPanel(null)}>Cancel</button>
                  </div>
                </>
              ) : panel.mode === "reject" ? (
                <>
                  <h3 className="font-semibold">Reject request #{field(panel.row, "id").slice(0, 8)}</h3>
                  <label className="mt-3 block">
                    <span className="mb-1 block text-sm font-medium">Message to the customer (optional)</span>
                    <textarea value={response} onChange={(e) => setResponse(e.target.value)} rows={3} className={inputCls} placeholder="Why this return can't be accepted…" />
                  </label>
                  <div className="mt-4 flex gap-2">
                    <button
                      className="rounded-lg bg-destructive px-4 py-2 text-sm font-medium text-destructive-foreground disabled:opacity-50"
                      disabled={busyId !== null}
                      onClick={() => runTransition(panel.row, "reject", response)}
                    >
                      {busyId ? "Working…" : "Confirm rejection"}
                    </button>
                    <button className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted" onClick={() => setPanel(null)}>Cancel</button>
                  </div>
                </>
              ) : (
                <>
                  <h3 className="font-semibold">Issue refund for request #{field(panel.row, "id").slice(0, 8)}</h3>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-1 block text-sm font-medium">Amount ($)</span>
                      <input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Full order total" className={inputCls} />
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
                    <input value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} placeholder="e.g. Item arrived damaged" />
                  </label>
                  <p className="mt-2 text-xs text-muted-foreground">
                    “Original payment method” executes a real Stripe refund against the order's payment and records it.
                    Manual and store-credit refunds are recorded as exactly that — use them only when the money (or credit) has actually been given.
                  </p>
                  <div className="mt-4 flex gap-2">
                    <button
                      className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
                      disabled={busyId !== null}
                      onClick={runRefund}
                    >
                      {busyId ? "Working…" : "Issue refund"}
                    </button>
                    <button className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted" onClick={() => setPanel(null)}>Cancel</button>
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
