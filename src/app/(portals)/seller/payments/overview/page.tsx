'use client'

// Payments overview — the seller's real wallet position (seller_wallets),
// lifetime payout total (seller_payouts), and the fee schedules that
// apply to them. All figures come from /api/seller/payments; when no
// wallet exists yet the page says so instead of printing $0.00 fiction.

import Link from "next/link"
import { SellerPageHeader, SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { Wallet, ArrowRight, ReceiptText, Banknote, Percent } from "lucide-react"
import {
  SellerLoading,
  SellerLoadError,
  fmtDate,
  fmtDollars,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface PaymentsData {
  wallet: Record<string, unknown> | null
  payouts: Record<string, unknown>[]
  fees: Record<string, unknown>[]
  methods: Record<string, unknown>[]
}

const QUICK_LINKS = [
  { label: "Fee schedule", href: "/seller/payments/fees", icon: Percent, desc: "Rates that apply to your sales." },
  { label: "Payouts", href: "/seller/payments/payouts", icon: Banknote, desc: "Money sent to your payout method." },
  { label: "Statements", href: "/seller/payments/statements", icon: ReceiptText, desc: "Periodic sales and fee summaries." },
  { label: "Payout methods", href: "/seller/payments/methods", icon: Wallet, desc: "Where your payouts are sent." },
]

export default function PaymentsOverviewPage() {
  const { data, loading, error } = useSellerApi<PaymentsData>("/api/seller/payments")

  if (loading) return <SellerLoading label="Loading your payments…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const lifetimePaid = data.payouts
    .filter((p) => String(p.status) === "paid")
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0)

  // Next payout — the earliest still-outstanding payout row in the same
  // ledger the Payouts page renders (pending/scheduled/approved), with
  // the method it will go to. No outstanding row → no strip is shown.
  const nextPayout = data.payouts
    .filter((p) => ["pending", "scheduled", "approved"].includes(String(p.status || "").toLowerCase()))
    .sort((a, b) =>
      String(a.scheduled_at ?? a.created_at ?? "9999").localeCompare(
        String(b.scheduled_at ?? b.created_at ?? "9999"),
      ),
    )[0]
  const nextMethod = nextPayout
    ? data.methods.find((m) => String(m.id) === String(nextPayout.payout_method_id))
    : undefined

  const cards = [
    {
      label: "Available balance",
      hint: "Ready to withdraw to your payout method.",
      href: "/seller/payments/methods",
      value: data.wallet ? fmtDollars(data.wallet.balance) : null,
    },
    {
      label: "Pending balance",
      hint: "Held for processing and order settlement.",
      href: "/seller/payments/wallet",
      value: data.wallet ? fmtDollars(data.wallet.pending_balance) : null,
    },
    {
      label: "Lifetime payouts",
      hint: "Total paid out to you since you started selling.",
      href: "/seller/payments/statements",
      value: fmtDollars(lifetimePaid),
    },
  ]

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Payments overview"
        description="Your wallet, payouts, and the fees that apply to your sales."
      />

      {!data.wallet && (
        <div className="rounded-xl border bg-card p-6">
          <SellerEmptyState
            icon={Wallet}
            title="No wallet yet"
            description="Your seller wallet is created when your account is activated and your first sale settles. Balances, payouts, and statements will appear here."
          />
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        {cards.map((c) => (
          <Link key={c.label} href={c.href} className="rounded-xl border bg-card p-6 transition-colors hover:bg-muted/40">
            <p className="text-sm font-medium text-muted-foreground">{c.label}</p>
            <p className="mt-2 text-3xl font-bold tracking-tight">{c.value ?? "—"}</p>
            <p className="mt-2 text-sm text-muted-foreground">{c.hint}</p>
          </Link>
        ))}
      </div>

      {nextPayout && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border bg-card p-4 text-sm">
          <Banknote className="h-5 w-5 shrink-0 text-muted-foreground" />
          <span>
            <strong>Next payout:</strong> {fmtDollars(nextPayout.amount)}
            {nextPayout.scheduled_at ? <> scheduled for {fmtDate(nextPayout.scheduled_at)}</> : <> — schedule date not set yet</>}
            {nextMethod
              ? <> to {String(nextMethod.method_type || nextMethod.type || "method").replace(/_/g, " ")}{nextMethod.last4 ? ` ····${String(nextMethod.last4)}` : ""}</>
              : null}
            {" · "}
            <Link href="/seller/payments/payouts" className="font-medium text-primary hover:underline">
              View payouts
            </Link>
          </span>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {QUICK_LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className="flex items-center gap-3 rounded-xl border bg-card p-4 transition-colors hover:bg-muted/40"
          >
            <l.icon className="h-5 w-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">{l.label}</p>
              <p className="text-sm text-muted-foreground">{l.desc}</p>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          </Link>
        ))}
      </div>

      <p className="text-sm text-muted-foreground">
        {data.fees.length} fee schedule{data.fees.length === 1 ? "" : "s"} currently published for
        your tenant — see the Fee schedule page for the rates that apply to each category.
      </p>
    </div>
  )
}
