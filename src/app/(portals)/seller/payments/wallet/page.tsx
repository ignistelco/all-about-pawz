'use client'

// Wallet — the seller's wallet record (seller_wallets): available and
// pending balances in the wallet's currency. The transaction detail
// behind the balances lives in payouts and statements; this page shows
// the balance record itself, truthfully, including when no wallet has
// been created yet.

import { Wallet } from "lucide-react"
import { SellerPageHeader, SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  fmtDateTime,
  fmtDollars,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface PaymentsData {
  wallet: Record<string, unknown> | null
}

export default function WalletPage() {
  const { data, loading, error } = useSellerApi<PaymentsData>("/api/seller/payments")

  if (loading) return <SellerLoading label="Loading your wallet…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  return (
    <div>
      <SellerPageHeader
        title="Wallet"
        description="Your seller wallet balances — settled funds and funds pending settlement."
      />
      {!data.wallet ? (
        <div className="rounded-xl border bg-card p-6">
          <SellerEmptyState
            icon={Wallet}
            title="No wallet yet"
            description="Your seller wallet is created when your account is activated and your first sale settles. Order settlements, refunds, and fees will move through it."
          />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border bg-card p-6">
              <p className="text-sm font-medium text-muted-foreground">Available balance</p>
              <p className="mt-2 text-3xl font-bold tracking-tight">{fmtDollars(data.wallet.balance)}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Ready to pay out · {String(data.wallet.currency || "USD")}
              </p>
            </div>
            <div className="rounded-xl border bg-card p-6">
              <p className="text-sm font-medium text-muted-foreground">Pending balance</p>
              <p className="mt-2 text-3xl font-bold tracking-tight">{fmtDollars(data.wallet.pending_balance)}</p>
              <p className="mt-1 text-sm text-muted-foreground">Settling from recent orders</p>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            Wallet last updated {fmtDateTime(data.wallet.updated_at)}. See Payouts for money already
            sent and Statements for period summaries.
          </p>
        </div>
      )}
    </div>
  )
}
