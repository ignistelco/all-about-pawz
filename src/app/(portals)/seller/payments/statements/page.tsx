'use client'

import { SellerPageHeader, SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { FileText, Download } from "lucide-react"

export default function StatementsPage() {
  return (
    <div>
      <SellerPageHeader
        title="Statements"
        description="Monthly statements summarizing your sales, fees, and payouts."
      />
      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="flex items-center justify-between border-b px-6 py-4">
          <h2 className="font-semibold">Monthly Statements</h2>
          <span
            className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium text-muted-foreground opacity-60"
            title="No statements available yet"
          >
            <Download className="h-4 w-4" /> Download
          </span>
        </div>
        <SellerEmptyState
          icon={FileText}
          title="No statements yet"
          description="Statements are generated at the end of each month once your seller wallet and transaction tables are active. You'll be able to download each statement as a PDF here."
        />
      </div>
    </div>
  )
}
