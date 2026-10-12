"use client"

import { useState } from "react"
import { Info, Scale } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"

// appeals table does not exist yet — empty state + form that stays honest.
export default function AppealsPage() {
  const [violation, setViolation] = useState("")
  const [reason, setReason] = useState("")
  const [notice, setNotice] = useState<string | null>(null)

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setNotice("Appeals submission isn't wired to an API yet. Your draft is kept here for now.")
  }

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Appeals"
        description="Contest a violation decision. Appeals are reviewed by the trust & safety team."
      />

      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={Scale}
          title="No appeals filed"
          description="Your appeals and their review status will appear here once appeal tracking is wired up."
        />
      </div>

      <div className="mx-auto max-w-2xl">
        <h2 className="mb-4 text-lg font-semibold">File a new appeal</h2>
        {notice && (
          <div className="mb-4 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
        <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border bg-card p-6">
          <div>
            <label htmlFor="appeal-violation" className="mb-1 block text-sm font-medium">
              Violation being appealed
            </label>
            <input
              id="appeal-violation"
              value={violation}
              onChange={(e) => setViolation(e.target.value)}
              required
              placeholder="e.g. Listing removal — policy reference"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
            />
          </div>
          <div>
            <label htmlFor="appeal-reason" className="mb-1 block text-sm font-medium">
              Reason for appeal
            </label>
            <textarea
              id="appeal-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              rows={5}
              placeholder="Explain why you believe the decision should be reconsidered…"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              Submit appeal
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
