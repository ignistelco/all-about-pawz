'use client'

// Wallet — the seller's wallet record (seller_wallets): available and
// pending balances in the wallet's currency, plus the wallet activity
// ledger (seller_wallet_transactions) behind those balances: every
// settlement credit, payout hold, and hold release recorded against
// the wallet, newest first. Balances and ledger render truthfully,
// including when no wallet has been created yet and when a wallet
// exists with no activity yet.

import { Wallet } from "lucide-react"
import { SellerPageHeader, SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  fmtDateTime,
  fmtDollars,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface PaymentsData {
  wallet: Record<string, unknown> | null
  walletTransactions: Record<string, unknown>[]
}

// transaction_type values the ledger's writers actually write:
// 'earnings' (lib/sellers/accrual — settlement credits), 'hold' and
// 'hold_release' (admin A5 payout hold / release actions). Any other
// stored value renders as its raw name with underscores spaced out.
const TXN_TYPE_LABELS: Record<string, string> = {
  earnings: "Earnings",
  hold: "Payout hold",
  hold_release: "Hold released",
}

function txnTypeLabel(v: unknown): string {
  const raw = String(v ?? "")
  if (!raw) return "—"
  return TXN_TYPE_LABELS[raw] || raw.replace(/_/g, " ")
}

function fmtSignedDollars(v: unknown): string {
  const n = Number(v)
  if (isNaN(n)) return "—"
  if (n > 0) return `+${fmtDollars(n)}`
  if (n < 0) return `-${fmtDollars(Math.abs(n))}`
  return fmtDollars(n)
}

export default function WalletPage() {
  const { data, loading, error } = useSellerApi<PaymentsData>("/api/seller/payments")

  if (loading) return <SellerLoading label="Loading your wallet…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const walletTransactions = data.walletTransactions || []

  return (
    <div>
      <SellerPageHeader
        title="Wallet"
        description="Your seller wallet balances — settled funds and funds pending settlement — and the activity behind them."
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
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold tracking-tight">Wallet activity</h2>
              {walletTransactions.length > 0 && (
                <a href="/api/seller/payments/export?kind=ledger" className="text-sm font-medium text-primary hover:underline">
                  Export CSV
                </a>
              )}
            </div>
            <SellerTable
              rows={walletTransactions}
              empty={
                <div className="rounded-xl border bg-card p-6">
                  <SellerEmptyState
                    icon={Wallet}
                    title="No wallet activity yet"
                    description="No wallet activity yet — settlements, payouts, and fees will appear here as they happen."
                  />
                </div>
              }
              columns={[
                { header: "Date", cell: (t) => fmtDateTime(t.created_at) },
                { header: "Type", cell: (t) => <span className="font-medium capitalize">{txnTypeLabel(t.transaction_type)}</span> },
                {
                  header: "Amount",
                  cell: (t) => <span className="font-medium">{fmtSignedDollars(t.amount)}</span>,
                },
                { header: "Balance after", cell: (t) => fmtDollars(t.balance_after) },
                { header: "Notes", cell: (t) => String(t.notes || "—") },
              ]}
            />
          </div>
        </div>
      )}
    </div>
  )
}
