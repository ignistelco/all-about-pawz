'use client'

import { SellerPageHeader, SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { Banknote } from "lucide-react"

export default function PayoutsPage() {
  return (
    <div>
      <SellerPageHeader
        title="Payouts"
        description="Money sent from your seller wallet to your payout method."
        actionLabel="Manage payout methods"
        actionHref="/seller/payments/methods"
      />
      <div className="overflow-hidden rounded-xl border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted/40">
            <tr>
              <th className="px-6 py-3 font-medium text-muted-foreground">Date</th>
              <th className="px-6 py-3 font-medium text-muted-foreground">Amount</th>
              <th className="px-6 py-3 font-medium text-muted-foreground">Status</th>
              <th className="px-6 py-3 font-medium text-muted-foreground">Method</th>
            </tr>
          </thead>
        </table>
        <SellerEmptyState
          icon={Banknote}
          title="No payouts yet"
          description="When your wallet reaches the payout threshold, scheduled payouts will appear here with their date, amount, status, and destination method."
        />
      </div>
    </div>
  )
}
