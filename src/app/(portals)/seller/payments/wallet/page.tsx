'use client'

import { SellerPageHeader, SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { Wallet } from "lucide-react"

export default function WalletPage() {
  return (
    <div>
      <SellerPageHeader
        title="Wallet"
        description="Every credit and debit against your seller wallet."
      />
      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="border-b px-6 py-4">
          <h2 className="font-semibold">Transactions</h2>
        </div>
        <SellerEmptyState
          icon={Wallet}
          title="No wallet transactions yet"
          description="Order settlements, refunds, fees, and adjustments will be listed here once the seller wallet tables are wired up and your first transactions occur."
        />
      </div>
    </div>
  )
}
