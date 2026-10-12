"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Info } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"

export default function NewForumThreadPage() {
  const router = useRouter()
  const [title, setTitle] = useState("")
  const [category, setCategory] = useState("general")
  const [body, setBody] = useState("")
  const [notice, setNotice] = useState<string | null>(null)

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    // forum_threads table does not exist yet — no API to post to.
    setNotice(
      "The forum is not live yet, so this thread can't be posted. Your draft is kept here for now."
    )
  }

  return (
    <div className="mx-auto max-w-2xl">
      <SellerPageHeader
        title="Start a thread"
        description="Post a question or tip for the seller community."
      />
      {notice && (
        <div className="mb-4 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{notice}</span>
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
          <label htmlFor="thread-category" className="mb-1 block text-sm font-medium">
            Category
          </label>
          <select
            id="thread-category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
          >
            <option value="general">General</option>
            <option value="selling-tips">Selling tips</option>
            <option value="shipping">Shipping & fulfillment</option>
            <option value="policies">Policies</option>
          </select>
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
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Post thread
          </button>
        </div>
      </form>
    </div>
  )
}
