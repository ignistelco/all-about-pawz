'use client'

// Buyer inbox — the seller's real threads from seller_message_threads
// and seller_messages via /api/seller/messages. Pick a thread, read
// the conversation, reply — replies insert as seller messages that
// customers and staff see on the same thread.

import { useCallback, useEffect, useState } from "react"
import { Inbox, Loader2, MailOpen, Send } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { field, fmtDate, fmtDateTime, sellerPost } from "@/components/pawz/seller/SellerData"

type Thread = Record<string, unknown>
type Message = Record<string, unknown>

export default function InboxPage() {
  const [threads, setThreads] = useState<Thread[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[] | null>(null)
  const [reply, setReply] = useState("")
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [templates, setTemplates] = useState<Record<string, unknown>[]>([])

  // Email templates (J.2): the seller's active templates fill the
  // reply box — the same seller_email_templates rows the Templates
  // page manages.
  useEffect(() => {
    fetch("/api/seller/messages/templates", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (Array.isArray(j.templates)) {
          setTemplates(j.templates.filter((t: Record<string, unknown>) => t.is_active === true))
        }
      })
      .catch(() => {})
  }, [])

  const loadThreads = useCallback(async () => {
    try {
      const res = await fetch("/api/seller/messages", { cache: "no-store" })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`)
      setThreads(json.threads as Thread[])
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load conversations")
    }
  }, [])

  useEffect(() => {
    loadThreads()
  }, [loadThreads])

  const openThread = async (id: string) => {
    setOpenId(id)
    setMessages(null)
    setSendError(null)
    try {
      const res = await fetch(`/api/seller/messages?thread=${encodeURIComponent(id)}`, { cache: "no-store" })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`)
      setMessages(json.messages as Message[])
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Failed to load thread")
      setMessages([])
    }
  }

  const send = async () => {
    if (!openId || !reply.trim()) return
    setSending(true)
    setSendError(null)
    try {
      await sellerPost("/api/seller/messages", { thread_id: openId, body: reply.trim() })
      setReply("")
      await openThread(openId)
      await loadThreads()
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Send failed")
    } finally {
      setSending(false)
    }
  }

  const visible = (threads ?? []).filter((t) =>
    (field(t, "subject") || "").toLowerCase().includes(query.toLowerCase())
  )

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      {/* Thread list */}
      <div className="rounded-xl border bg-card">
        <div className="border-b p-4">
          <div className="relative">
            <Inbox className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search conversations"
              className="w-full rounded-md border bg-background py-2 pl-9 pr-3 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
            />
          </div>
        </div>
        {threads === null && !error ? (
          <div className="flex justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : error ? (
          <p className="p-4 text-sm text-destructive">{error}</p>
        ) : visible.length === 0 ? (
          <SellerEmptyState
            icon={Inbox}
            title="No conversations"
            description="Messages from buyers appear here. When a buyer contacts you about an order or a listing, the thread opens in this inbox."
          />
        ) : (
          <ul className="divide-y">
            {visible.map((t) => (
              <li key={String(t.id)}>
                <button
                  type="button"
                  onClick={() => openThread(String(t.id))}
                  className={`block w-full px-4 py-3 text-left text-sm transition-colors hover:bg-muted/50 ${
                    openId === String(t.id) ? "bg-muted/60" : ""
                  }`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-medium">{field(t, "subject") || "Conversation"}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {fmtDate(t.last_message_at ?? t.created_at)}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-xs capitalize text-muted-foreground">
                    {(field(t, "status") || "open").replace(/_/g, " ")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Message pane */}
      <div className="flex min-h-[480px] flex-col rounded-xl border bg-card">
        {!openId ? (
          <SellerEmptyState
            icon={MailOpen}
            title="Select a conversation"
            description="Pick a thread from the list to read and reply to buyer messages."
          />
        ) : messages === null ? (
          <div className="flex flex-1 items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {messages.length === 0 ? (
                <p className="text-sm text-muted-foreground">No messages in this thread yet.</p>
              ) : (
                messages.map((m) => {
                  const mine = field(m, "sender_type") === "seller"
                  return (
                    <div
                      key={String(m.id)}
                      className={`max-w-[80%] rounded-lg px-3 py-2 text-sm ${
                        mine ? "ml-auto bg-primary text-primary-foreground" : "bg-muted"
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{field(m, "body")}</p>
                      <p className={`mt-1 text-[11px] ${mine ? "text-primary-foreground/70" : "text-muted-foreground"}`}>
                        {mine ? "You" : field(m, "sender_type") || "Buyer"} · {fmtDateTime(m.created_at)}
                      </p>
                    </div>
                  )
                })
              )}
            </div>
            <div className="border-t p-3">
              {templates.length > 0 && (
                <div className="mb-2 flex items-center gap-2">
                  <label htmlFor="inbox-template" className="text-xs text-muted-foreground">Insert template</label>
                  <select
                    id="inbox-template"
                    defaultValue=""
                    onChange={(e) => {
                      const t = templates.find((x) => String(x.id) === e.target.value)
                      if (t) setReply(field(t, "body"))
                      e.target.value = ""
                    }}
                    className="rounded-md border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
                  >
                    <option value="" disabled>Choose a template…</option>
                    {templates.map((t) => (
                      <option key={String(t.id)} value={String(t.id)}>{field(t, "name")}</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="flex gap-2">
                <textarea
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  rows={2}
                  placeholder="Write a reply…"
                  className="flex-1 rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                />
                <button
                  type="button"
                  onClick={send}
                  disabled={sending || !reply.trim()}
                  className="inline-flex items-center gap-1.5 self-end rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
                >
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  Send
                </button>
              </div>
              {sendError && <p className="mt-2 text-xs text-destructive">{sendError}</p>}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
