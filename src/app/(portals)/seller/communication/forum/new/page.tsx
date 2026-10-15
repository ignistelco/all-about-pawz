'use client'

// Start a forum thread — posts to seller_forum_threads via
// /api/seller/forum and lands back on the forum index, where the new
// thread is live for every seller in the marketplace.

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Loader2 } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { sellerPost } from "@/components/pawz/seller/SellerData"

export default function NewForumThreadPage() {
  const router = useRouter()
  const [title, setTitle] = useState("")
  const [body, setBody] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [posting, setPosting] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setPosting(true)
    setError(null)
    try {
      await sellerPost("/api/seller/forum", { title: title.trim(), body: body.trim() })
      router.push("/seller/communication/forum")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't post the thread")
      setPosting(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <SellerPageHeader
        title="Start a thread"
        description="Post a question or tip for the seller community."
      />
      {error && (
        <div className="mb-4 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          {error}
        </div>
      )}
      <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border bg-card p-6">
        <div>
          <label htmlFor="thread-title" className="mb-1 block text-sm font-medium">
            Title
          </label>
          <input
            id="thread-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            placeholder="e.g. Tips for shipping frozen treats"
            className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
          />
        </div>
        <div>
          <label htmlFor="thread-body" className="mb-1 block text-sm font-medium">
            Message
          </label>
          <textarea
            id="thread-body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            required
            rows={6}
            placeholder="Write your post…"
            className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
          />
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => router.back()}
            className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={posting}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {posting && <Loader2 className="h-4 w-4 animate-spin" />}
            Post thread
          </button>
        </div>
      </form>
    </div>
  )
}
