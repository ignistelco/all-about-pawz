'use client'

import Link from "next/link"
import { SellerPageHeader, SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { Wallet, ArrowRight, ReceiptText, Banknote, Percent } from "lucide-react"

const CARDS = [
  {
    label: "Available balance",
    hint: "Ready to withdraw to your payout method.",
    href: "/seller/payments/methods",
  },
  {
    label: "Pending balance",
    hint: "Held for processing and order settlement.",
    href: "/seller/payments/wallet",
  },
  {
    label: "Lifetime earnings",
    hint: "Total earnings since you started selling.",
    href: "/seller/payments/statements",
  },
]

const QUICK_LINKS = [
  { icon: Wallet, label: "Wallet", desc: "View wallet transactions", href: "/seller/payments/wallet" },
  { icon: ReceiptText, label: "Statements", desc: "Download monthly statements", href: "/seller/payments/statements" },
  { icon: Banknote, label: "Payouts", desc: "Review payout history", href: "/seller/payments/payouts" },
  { icon: Percent, label: "Fees", desc: "See your fee schedule", href: "/seller/payments/fees" },
]

export default function PaymentsOverviewPage() {
  return (
    <div>
      <SellerPageHeader
        title="Payments Overview"
        description="Your earnings at a glance. Balances update as orders settle."
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {CARDS.map((card) => (
          <Link
            key={card.label}
            href={card.href}
            className="group rounded-xl border bg-card p-6 transition hover:shadow-md"
          >
            <p className="text-sm font-medium text-muted-foreground">{card.label}</p>
            <p className="mt-2 text-3xl font-bold tracking-tight">—</p>
            <p className="mt-2 text-sm text-muted-foreground">{card.hint}</p>
            <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary group-hover:underline">
              View details <ArrowRight className="h-4 w-4" />
            </span>
          </Link>
        ))}
      </div>

      <div className="mt-10">
        <SellerEmptyState
          icon={Wallet}
          title="No wallet data yet"
          description="Your balances will appear here once the seller wallet is provisioned and your first orders settle. Payouts go out on the schedule configured for your account."
          actionLabel="Add a payout method"
          actionHref="/seller/payments/methods"
        />
      </div>

      <h2 className="mb-4 mt-10 text-lg font-bold">Quick Links</h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {QUICK_LINKS.map((q) => (
          <Link
            key={q.label}
            href={q.href}
            className="group rounded-xl border bg-card p-5 transition hover:shadow-md"
          >
            <div className="flex items-center gap-3">
              <q.icon className="h-5 w-5 text-muted-foreground group-hover:text-foreground" />
              <span className="font-semibold">{q.label}</span>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">{q.desc}</p>
          </Link>
        ))}
      </div>
    </div>
  )
}
