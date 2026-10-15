'use client'

// Seller forum — the tenant's shared seller forum
// (seller_forum_threads / seller_forum_replies) via /api/seller/forum.
// Threads are shared across the tenant's sellers by design; every
// post is stamped with the seller who wrote it. Start a thread,
// expand one to read replies, and reply in place.

import { useState } from "react"
import Link from "next/link"
import { ChevronDown, ChevronRight, MessageSquare, Plus } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, field, fmtDateTime, sellerPost, useSellerApi,
} from "@/components/pawz/seller/SellerData"

type ForumData = {
  threads: (Record<string, unknown> & { reply_count: number })[]
  replies: Record<string, unknown>[]
}

export default function ForumPage() {
  const { data, loading, error, reload } = useSellerApi<ForumData>("/api/seller/forum")
  const [openId, setOpenId] = useState<string | null>(null)
  const [reply, setReply] = useState("")
  const [busy, setBusy] = useState(false)
  const [replyError, setReplyError] = useState<string | null>(null)

  const sendReply = async (threadId: string) => {
    if (!reply.trim()) return
    setBusy(true)
    setReplyError(null)
    try {
      await sellerPost("/api/seller/forum", { thread_id: threadId, body: reply.trim() })
      setReply("")
      reload()
    } catch (err) {
      setReplyError(err instanceof Error ? err.message : "Reply failed")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Seller forum</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Discuss selling on All About Pawz with other sellers in your marketplace.
          </p>
        </div>
        <Link
          href="/seller/communication/forum/new"
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          <Plus className="h-4 w-4" /> Start a thread
        </Link>
      </div>

      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : data.threads.length === 0 ? (
        <SellerEmptyState
          icon={MessageSquare}
          title="No threads yet"
          description="The forum is quiet. Start the first thread — questions about listings, shipping, and growing your store are all fair game."
          actionLabel="Start a thread"
          actionHref="/seller/communication/forum/new"
        />
      ) : (
        <div className="divide-y rounded-xl border bg-card">
          {data.threads.map((t) => {
            const id = String(t.id)
            const open = openId === id
            const replies = data.replies.filter((r) => String(r.thread_id) === id)
            return (
              <div key={id} className="px-5 py-4">
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : id)}
                  className="flex w-full items-start gap-2 text-left"
                >
                  {open ? (
                    <ChevronDown className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{field(t, "title") || "Untitled thread"}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {t.reply_count} repl{t.reply_count === 1 ? "y" : "ies"} · started {fmtDateTime(t.created_at)} ·{" "}
                      {(field(t, "status") || "open").replace(/_/g, " ")}
                    </span>
                    {open && field(t, "body") && (
                      <span className="mt-2 block whitespace-pre-wrap text-sm text-muted-foreground">{field(t, "body")}</span>
                    )}
                  </span>
                </button>

                {open && (
                  <div className="ml-6 mt-3 space-y-3 border-l pl-4">
                    {replies.map((r) => (
                      <div key={String(r.id)} className="text-sm">
                        <p className="whitespace-pre-wrap">{field(r, "body")}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{fmtDateTime(r.created_at)}</p>
                      </div>
                    ))}
                    <div className="flex gap-2 pt-1">
                      <input
                        value={reply}
                        onChange={(e) => setReply(e.target.value)}
                        placeholder="Write a reply…"
                        className="flex-1 rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                      />
                      <button
                        type="button"
                        disabled={busy || !reply.trim()}
                        onClick={() => sendReply(id)}
                        className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
                      >
                        Reply
                      </button>
                    </div>
                    {replyError && <p className="text-xs text-destructive">{replyError}</p>}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
