"use client"

import { useState } from "react"
import { Info, Users } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"

export default function UsersPage() {
  const [notice, setNotice] = useState<string | null>(null)

  return (
    <div>
      <div className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold">Team Members</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Invite people to help manage your seller account.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setNotice("User invites aren't wired to an API yet.")}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Invite user
        </button>
      </div>
      {notice && (
        <div className="mb-4 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={Users}
          title="No team members yet"
          description="Team management isn't available yet. When it is, you'll be able to invite users with roles like admin, fulfillment, and support."
        />
      </div>
    </div>
  )
}
