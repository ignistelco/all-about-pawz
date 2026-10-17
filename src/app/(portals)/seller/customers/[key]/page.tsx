'use client'

// Customer detail — one of the seller's customers: profile summary,
// full order history with THIS store (linking into the seller order
// view), the items they bought, the seller's private notes + tags,
// and messaging: send by email (recorded on the customer's timeline
// and on the seller's message thread), with the sent history below.

import { useState } from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { ArrowLeft, Mail, Package, Receipt, Send, X } from "lucide-react"
import { SellerLoadError, SellerLoading } from "@/components/pawz/seller/SellerData"
import {
  StatusPill,
  fmtDate,
  fmtDateTime,
  fmtDollars,
  sellerPost,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface CustomerDetail {
  customer: {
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
    notes: string
    tags: string[]
  }
  orders: Record<string, unknown>[]
  items: Record<string, unknown>[]
  messages: Record<string, unknown>[]
}

export default function SellerCustomerDetailPage() {
  const params = useParams()
  const key = String(params?.key || "")
  const path = `/api/seller/customers/${encodeURIComponent(key)}`
  const { data, loading, error, reload } = useSellerApi<CustomerDetail>(path)

  const [notes, setNotes] = useState<string | null>(null)
  const [tags, setTags] = useState<string[] | null>(null)
  const [tagInput, setTagInput] = useState("")
  const [savingNotes, setSavingNotes] = useState(false)
  const [notesSaved, setNotesSaved] = useState(false)
  const [notesError, setNotesError] = useState<string | null>(null)

  const [subject, setSubject] = useState("")
  const [messageBody, setMessageBody] = useState("")
  const [sending, setSending] = useState(false)
  const [sendResult, setSendResult] = useState<string | null>(null)
  const [sendError, setSendError] = useState<string | null>(null)

  if (loading) return <div className="p-6"><SellerLoading label="Loading customer…" /></div>
  if (error || !data) return <div className="p-6"><SellerLoadError error={error} /></div>

  const c = data.customer
  const notesValue = notes ?? c.notes ?? ""
  const tagsValue = tags ?? c.tags ?? []
  const hasThread = data.messages.some((m) => m.thread_id)

  const saveNotes = async () => {
    setSavingNotes(true)
    setNotesError(null)
    setNotesSaved(false)
    try {
      await sellerPost(path + "/notes", { notes: notesValue, tags: tagsValue })
      setNotesSaved(true)
      reload()
    } catch (e) {
      setNotesError(e instanceof Error ? e.message : "Failed to save")
    } finally {
      setSavingNotes(false)
    }
  }

  const addTag = () => {
    const t = tagInput.trim().slice(0, 40)
    if (!t) return
    if (!tagsValue.includes(t) && tagsValue.length < 12) setTags([...tagsValue, t])
    setTagInput("")
  }

  const sendMessage = async () => {
    if (!messageBody.trim()) return
    setSending(true)
    setSendError(null)
    setSendResult(null)
    try {
      await sellerPost(path + "/message", {
        subject: subject.trim() || undefined,
        body: messageBody.trim(),
      })
      setSendResult("Message sent by email and saved to this customer's conversation.")
      setMessageBody("")
      setSubject("")
      reload()
    } catch (e) {
      setSendError(e instanceof Error ? e.message : "Failed to send message")
    } finally {
      setSending(false)
    }
  }

  const stats: { label: string; value: string }[] = [
    { label: "Orders", value: String(c.order_count) },
    { label: "Lifetime spend", value: fmtDollars(c.lifetime_spend) },
    { label: "Average order", value: fmtDollars(c.avg_order_value) },
    { label: "First order", value: fmtDate(c.first_order_at) },
    { label: "Last order", value: fmtDate(c.last_order_at) },
  ]

  return (
    <div className="mx-auto max-w-6xl p-6">
      <Link href="/seller/customers" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> All customers
      </Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{c.name || c.email || "Customer"}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {c.email || "No email on file"}
            {c.customer_id ? " · Registered customer" : " · Guest checkout"}
            {" · Last order status: "}
            <StatusPill value={c.last_status} />
          </p>
        </div>
        {hasThread && (
          <Link
            href="/seller/messages/inbox"
            className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            Open in Messages
          </Link>
        )}
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-5">
        {stats.map((s) => (
          <div key={s.label} className="rounded-xl border bg-card p-4">
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{s.label}</div>
            <div className="mt-1 text-lg font-semibold">{s.value}</div>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {/* Private notes + tags */}
        <section className="rounded-xl border bg-card p-5">
          <h2 className="text-base font-semibold">Your private notes</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Only your store sees these — never the customer, never other sellers.
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {tagsValue.map((t) => (
              <span key={t} className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
                {t}
                <button type="button" aria-label={`Remove tag ${t}`} onClick={() => setTags(tagsValue.filter((x) => x !== t))}>
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <input
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  addTag()
                }
              }}
              placeholder="Add a tag (e.g. VIP, wholesale)"
              className="flex-1 rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
            />
            <button type="button" onClick={addTag} className="rounded-md border px-3 py-2 text-sm font-medium hover:bg-muted">
              Add tag
            </button>
          </div>
          <textarea
            value={notesValue}
            onChange={(e) => setNotes(e.target.value)}
            rows={5}
            placeholder="Preferences, pet names, follow-ups — anything your team should know about this customer."
            className="mt-3 w-full rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
          />
          {notesError && <p className="mt-2 text-sm text-destructive">{notesError}</p>}
          {notesSaved && !notesError && <p className="mt-2 text-sm text-muted-foreground">Saved.</p>}
          <button
            type="button"
            disabled={savingNotes}
            onClick={saveNotes}
            className="mt-3 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {savingNotes ? "Saving…" : "Save notes & tags"}
          </button>
        </section>

        {/* Message the customer */}
        <section className="rounded-xl border bg-card p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Mail className="h-4 w-4" /> Message this customer
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Sent by email{c.email ? ` to ${c.email}` : ""} and kept on this customer&apos;s conversation in your Messages inbox.
          </p>
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject (optional)"
            className="mt-3 w-full rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
          />
          <textarea
            value={messageBody}
            onChange={(e) => setMessageBody(e.target.value)}
            rows={4}
            placeholder="Write your message…"
            className="mt-2 w-full rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
          />
          {sendError && <p className="mt-2 text-sm text-destructive">{sendError}</p>}
          {sendResult && <p className="mt-2 text-sm text-muted-foreground">{sendResult}</p>}
          <button
            type="button"
            disabled={sending || !messageBody.trim() || !c.email}
            onClick={sendMessage}
            className="mt-3 inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            <Send className="h-4 w-4" /> {sending ? "Sending…" : "Send message"}
          </button>
          {!c.email && (
            <p className="mt-2 text-xs text-muted-foreground">This customer has no email address on file, so messages can&apos;t be sent.</p>
          )}
          {data.messages.length > 0 && (
            <div className="mt-5 border-t pt-4">
              <h3 className="text-sm font-medium">Sent history</h3>
              <ul className="mt-2 space-y-3">
                {data.messages.map((m) => (
                  <li key={String(m.id)} className="text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{String(m.subject || "Message")}</span>
                      <StatusPill value={m.status} />
                      <span className="text-xs text-muted-foreground">{fmtDateTime(m.created_at)}</span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-muted-foreground">{String(m.body || "")}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      {/* Order history */}
      <section className="mt-6 rounded-xl border bg-card">
        <h2 className="flex items-center gap-2 border-b px-5 py-4 text-base font-semibold">
          <Receipt className="h-4 w-4" /> Order history with your store
        </h2>
        {data.orders.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted-foreground">No orders.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50 text-left">
                  <th className="px-5 py-3 font-medium text-muted-foreground">Order</th>
                  <th className="px-5 py-3 font-medium text-muted-foreground">Date</th>
                  <th className="px-5 py-3 font-medium text-muted-foreground">Status</th>
                  <th className="px-5 py-3 font-medium text-muted-foreground">Total</th>
                </tr>
              </thead>
              <tbody>
                {data.orders.map((o) => (
                  <tr key={String(o.id)} className="border-b last:border-0">
                    <td className="px-5 py-3">
                      <Link href={`/seller/orders/${String(o.order_id)}`} className="font-medium text-primary hover:underline">
                        {String(o.order_number || o.order_id)}
                      </Link>
                    </td>
                    <td className="px-5 py-3">{fmtDate(o.created_at)}</td>
                    <td className="px-5 py-3"><StatusPill value={o.status} /></td>
                    <td className="px-5 py-3">{fmtDollars(o.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Items bought */}
      <section className="mt-6 rounded-xl border bg-card">
        <h2 className="flex items-center gap-2 border-b px-5 py-4 text-base font-semibold">
          <Package className="h-4 w-4" /> Items bought
        </h2>
        {data.items.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted-foreground">
            No item detail is recorded for this customer&apos;s orders.
          </p>
        ) : (
          <ul className="divide-y">
            {data.items.map((i, idx) => (
              <li key={`${String(i.product_id)}-${idx}`} className="flex items-center justify-between px-5 py-3 text-sm">
                <span className="font-medium">{String(i.name || "Item")}</span>
                <span className="text-muted-foreground">
                  ×{String(i.quantity)} · {String(i.orders_count)} order{Number(i.orders_count) === 1 ? "" : "s"} · last {fmtDate(i.last_bought_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
