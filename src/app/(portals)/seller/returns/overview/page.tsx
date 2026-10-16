'use client'

import Link from "next/link"
import { Loader2, RotateCcw, Inbox, ScrollText, Wallet, ShieldAlert, BarChart3 } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useReturnsData, isOpenRequest, isOpenDispute } from "../_components/useReturnsData"

const QUICK_LINKS = [
  { href: "/seller/returns/requests", label: "Return requests", icon: Inbox, desc: "Review and action incoming requests." },
  { href: "/seller/returns/rules", label: "Return rules", icon: ScrollText, desc: "Set Keep It, replacement, and exemption rules." },
  { href: "/seller/returns/refunds", label: "Refunds", icon: Wallet, desc: "See every refund issued." },
  { href: "/seller/returns/disputes", label: "Disputes", icon: ShieldAlert, desc: "Chargebacks and payment disputes." },
  { href: "/seller/returns/insights", label: "Insights", icon: BarChart3, desc: "Why customers return your products." },
]

export default function ReturnsOverviewPage() {
  const { data, loading, error } = useReturnsData()

  if (loading) {
    return (
      <div className="flex min-h-[300px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }
  if (error || !data) {
    return <p className="text-sm text-destructive">Couldn't load returns: {error}</p>
  }

  // Counts are of OPEN work, not all-time totals: a closed request is
  // not an open request, and an inactive rule is not an active rule.
  const stats = [
    { label: "Open requests", value: String(data.requests.filter(isOpenRequest).length) },
    { label: "Refunds recorded", value: String(data.refunds.length) },
    { label: "Open disputes", value: String(data.disputes.filter(isOpenDispute).length) },
    { label: "Active rules", value: String(data.rules.filter((r: any) => r.is_active !== false).length) },
  ]

  return (
    <div>
      <SellerPageHeader
        title="Returns overview"
        description="A snapshot of return activity across your shop."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-xl border bg-card p-5">
            <p className="text-sm text-muted-foreground">{s.label}</p>
            <p className="mt-1 text-3xl font-bold">{s.value}</p>
          </div>
        ))}
      </div>

      {data.requests.length === 0 && data.refunds.length === 0 && data.disputes.length === 0 ? (
        <div className="mt-6">
          <SellerEmptyState
            icon={RotateCcw}
            title="No return activity yet"
            description="Return requests, refunds, and disputes will show up here when customers start returning items. Configure your return rules so customers know what to expect."
            actionLabel="Set up return rules"
            actionHref="/seller/returns/rules"
          />
        </div>
      ) : (
        <div className="mt-8">
          <h2 className="mb-3 text-lg font-semibold">Quick links</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {QUICK_LINKS.map((q) => (
              <Link key={q.href} href={q.href} className="rounded-xl border bg-card p-5 hover:bg-muted/40">
                <q.icon className="h-5 w-5 text-muted-foreground" />
                <p className="mt-2 font-medium">{q.label}</p>
                <p className="mt-1 text-sm text-muted-foreground">{q.desc}</p>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
