'use client'

import { MessagesSquare, Plus } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"

// forum_threads / forum_replies tables do not exist yet — empty state only.
export default function ForumThreadsPage() {
  return (
    <div>
      <SellerPageHeader
        title="Seller Forum"
        description="Ask questions, share tips, and connect with other All About Pawz sellers."
        actionLabel="Start a thread"
        actionHref="/seller/communication/forum/new"
      />
      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={MessagesSquare}
          title="No forum threads yet"
          description="The seller community forum isn't live yet. Threads will appear here once it's enabled."
          actionLabel="Start the first thread"
          actionHref="/seller/communication/forum/new"
        />
      </div>
      <div className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
        <Plus className="h-4 w-4" />
        <span>Be the first to start a conversation.</span>
      </div>
    </div>
  )
}
