import Link from "next/link"
import { BadgeDollarSign, Sparkles, Trophy, Tag } from "lucide-react"

const STATS = [
  { label: "Listings priced", value: "0", icon: BadgeDollarSign },
  { label: "AutoPrice rules active", value: "0", icon: Sparkles },
  { label: "Buy box win rate", value: "—", icon: Trophy },
  { label: "Active promotions", value: "0", icon: Tag },
]

const LINKS = [
  { label: "Edit prices in bulk", href: "/seller/pricing/bulk-editor", description: "Update many prices at once and save in one go." },
  { label: "Build an AutoPrice rule", href: "/seller/pricing/AutoPrice", description: "Automate repricing with conditions and actions." },
  { label: "Check buy box eligibility", href: "/seller/pricing/buy-box", description: "See which listings can win the buy box." },
  { label: "Create a promotion", href: "/seller/pricing/promotions", description: "Coupons, sales events, and promotional pricing." },
]

export default function PricingOverviewPage() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {STATS.map((s) => (
          <div key={s.label} className="rounded-xl border bg-card p-5">
            <div className="flex items-center gap-2 text-muted-foreground">
              <s.icon className="h-4 w-4" />
              <span className="text-sm">{s.label}</span>
            </div>
            <p className="mt-2 text-3xl font-bold">{s.value}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className="rounded-xl border bg-card p-5 transition-colors hover:bg-muted/50"
          >
            <p className="font-semibold">{l.label}</p>
            <p className="mt-1 text-sm text-muted-foreground">{l.description}</p>
          </Link>
        ))}
      </div>
    </div>
  )
}
