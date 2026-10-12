"use client"

import { useState } from "react"
import { Inbox, Search, MailOpen } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"

// message_threads / messages tables do not exist yet — empty state only.
export default function InboxPage() {
  const [query, setQuery] = useState("")

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      {/* Thread list */}
      <div className="rounded-xl border bg-card">
        <div className="border-b p-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search conversations"
              className="w-full rounded-md border bg-background py-2 pl-9 pr-3 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
            />
          </div>
        </div>
        <SellerEmptyState
          icon={Inbox}
          title="No conversations"
          description="Messages from buyers will appear here once the messaging tables are wired up."
        />
      </div>

      {/* Message pane */}
      <div className="min-h-[480px] rounded-xl border bg-card">
        <SellerEmptyState
          icon={MailOpen}
          title="Select a conversation"
          description="Pick a thread from the list to read and reply to buyer messages."
        />
      </div>
    </div>
  )
}
