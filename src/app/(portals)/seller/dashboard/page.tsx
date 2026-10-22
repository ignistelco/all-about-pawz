'use client'

// Seller dashboard — the landing surface of the Seller Center shell.
// Everything on it is read from the seller's own database state: account
// status + onboarding progress (the shell API), live catalog/order/revenue
// counts (the dashboard API), capability grants, and the newest platform
// notifications. An applicant sees their application state and the steps
// remaining — never marketplace numbers they don't have yet.

import Link from "next/link"
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  ClipboardList,
  Package,
  Rocket,
  ShieldAlert,
  ShoppingCart,
  Sparkles,
  Wallet,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  fmtCents,
  fmtDate,
  fmtDollars,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"
import { onboardingProgress, type SellerShellData } from "@/lib/sellers/nav"
import { SelfServePrompts } from "@/components/pawz/seller/SelfServePrompts"
import { ONBOARDING_STEPS } from "@/components/pawz/seller/OnboardingWizard"

interface DashboardData {
  seller: { id: string; display_name?: string | null; status?: string | null }
  stats: {
    productCount: number
    orderCount: number
    revenueCents: number
    revenue: string
    orders30d: number
    revenue30dCents: number
    sellerOrdersTotal: number
    sellerOrdersLate: number
    returnsOpen: number
    lowStockCount: number
    outOfStockCount: number
  }
  wallet: { balance: number; pending_balance: number; currency: string } | null
  nextPayout: { amount: number; status: string; scheduled_at: string | null } | null
  lifetimePaidOut: number
}

interface NotificationsData {
  notifications: Record<string, unknown>[]
  unread: number
}

const STATUS_COPY: Record<string, { label: string; tone: string; body: string }> = {
  applied: {
    label: "Application in review",
    tone: "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200",
    body: "Your seller application is with our team. Marketplace sections unlock when your account is activated — finish any remaining onboarding steps below so nothing holds up review.",
  },
  approved: {
    label: "Account active",
    tone: "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
    body: "Your seller account is active. Your listings, orders, and payouts are managed from the sections in the sidebar.",
  },
  suspended: {
    label: "Account suspended",
    tone: "border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200",
    body: "Selling is paused on this account. Review your governance record — violations and appeal decisions are on the Governance page — and contact support with any questions.",
  },
  closed: {
    label: "Account closed",
    tone: "border-muted bg-muted/50 text-muted-foreground",
    body: "This seller account is closed. Your account record and support history remain available below.",
  },
}

export default function SellerDashboardPage() {
  const shellApi = useSellerApi<SellerShellData>("/api/seller/shell")
  const dashApi = useSellerApi<DashboardData>("/api/seller/dashboard")
  const notifApi = useSellerApi<NotificationsData>("/api/seller/notifications")

  if (shellApi.loading || dashApi.loading) return <SellerLoading label="Loading your seller dashboard…" />
  if (shellApi.error) return <SellerLoadError error={shellApi.error} />

  const shell = shellApi.data
  const seller = shell?.seller
  const status = String(seller?.status || "applied").toLowerCase()
  const statusCopy = STATUS_COPY[status] || STATUS_COPY.applied
  const progress = onboardingProgress(shell, ONBOARDING_STEPS.length)
  const stats = dashApi.data?.stats
  const capabilities = shell?.capabilities
  const notifications = (notifApi.data?.notifications || []).slice(0, 5)

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6 lg:p-8">
      <SellerPageHeader
        title={seller?.display_name ? `${seller.display_name}` : "Seller Dashboard"}
        description="Your marketplace account at a glance — status, sales, and what needs attention."
      />

      {/* Account status — from the sellers row, never a fixture. */}
      <div className={`flex items-start gap-3 rounded-xl border p-4 ${statusCopy.tone}`}>
        {status === "approved" ? (
          <Sparkles className="mt-0.5 h-5 w-5 shrink-0" />
        ) : (
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
        )}
        <div>
          <p className="font-semibold">{statusCopy.label}</p>
          <p className="mt-0.5 text-sm opacity-90">{statusCopy.body}</p>
        </div>
        <Badge variant="outline" className="ml-auto shrink-0 capitalize">
          {status}
        </Badge>
      </div>

      {/* Self-serve standing prompts (payout setup, name match, the
          deferred tax form) — renders only when something is due. */}
      <SelfServePrompts />

      {/* Onboarding progress — shown until activation. */}
      {status !== "approved" && status !== "closed" && (
        <div className="rounded-xl border bg-card p-5">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 font-medium">
              <Rocket className="h-4 w-4" /> Onboarding progress
            </span>
            <span className="text-muted-foreground">
              {progress.completedCount} of {progress.totalSteps} steps complete
            </span>
          </div>
          <Progress value={(progress.completedCount / Math.max(progress.totalSteps, 1)) * 100} />
          <div className="mt-4 flex flex-wrap gap-2">
            {ONBOARDING_STEPS.map((s, i) => {
              const done = progress.completedSteps.has(s.slug)
              return (
                <Link
                  key={s.slug}
                  href={`/seller/onboarding/wizard?step=${i + 1}`}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                    done ? "border-primary/40 bg-primary/5 text-primary" : "text-muted-foreground hover:bg-muted"
                  }`}
                >
                  {s.label}
                  <ArrowRight className="h-3 w-3" />
                </Link>
              )
            })}
          </div>
        </div>
      )}

      {/* Live counts — only for activated sellers. */}
      {status === "approved" && stats && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[
            { label: "Listings", value: String(stats.productCount), icon: Package, href: "/seller/catalog/listings" },
            { label: "Orders", value: String(stats.orderCount), icon: ShoppingCart, href: "/seller/orders/inbox" },
            { label: "Revenue", value: fmtCents(stats.revenueCents), icon: Wallet, href: "/seller/payments/overview" },
            {
              label: "Open violations",
              value: String(shell?.counts?.openViolations ?? 0),
              icon: ShieldAlert,
              href: "/seller/governance/violations",
            },
          ].map((card) => (
            <Link key={card.label} href={card.href} className="rounded-xl border bg-card p-5 transition-colors hover:bg-muted/40">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <card.icon className="h-4 w-4" /> {card.label}
              </div>
              <p className="mt-2 text-3xl font-bold tracking-tight">{card.value}</p>
            </Link>
          ))}
        </div>
      )}

      {/* Money + operations — the same ledger and order stores the
          Payments / Orders / Returns / Inventory sections render. */}
      {status === "approved" && dashApi.data && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Link href="/seller/payments/wallet" className="rounded-xl border bg-card p-5 transition-colors hover:bg-muted/40">
            <p className="text-sm text-muted-foreground">Available balance</p>
            <p className="mt-2 text-2xl font-bold tracking-tight">
              {dashApi.data.wallet ? fmtDollars(dashApi.data.wallet.balance) : "No wallet yet"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {dashApi.data.wallet
                ? `${fmtDollars(dashApi.data.wallet.pending_balance)} pending settlement`
                : "Created when your first sale settles"}
            </p>
          </Link>
          <Link href="/seller/payments/payouts" className="rounded-xl border bg-card p-5 transition-colors hover:bg-muted/40">
            <p className="text-sm text-muted-foreground">Next payout</p>
            <p className="mt-2 text-2xl font-bold tracking-tight">
              {dashApi.data.nextPayout ? fmtDollars(dashApi.data.nextPayout.amount) : "—"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {dashApi.data.nextPayout
                ? dashApi.data.nextPayout.scheduled_at
                  ? `Scheduled ${fmtDate(dashApi.data.nextPayout.scheduled_at)} · ${fmtDollars(dashApi.data.lifetimePaidOut)} paid out to date`
                  : `Schedule date not set · ${fmtDollars(dashApi.data.lifetimePaidOut)} paid out to date`
                : `${fmtDollars(dashApi.data.lifetimePaidOut)} paid out to date`}
            </p>
          </Link>
          <Link href="/seller/orders/inbox" className="rounded-xl border bg-card p-5 transition-colors hover:bg-muted/40">
            <p className="text-sm text-muted-foreground">Last 30 days</p>
            <p className="mt-2 text-2xl font-bold tracking-tight">{fmtCents(dashApi.data.stats.revenue30dCents)}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {dashApi.data.stats.orders30d} orders · {dashApi.data.stats.sellerOrdersLate} late shipment
              {dashApi.data.stats.sellerOrdersLate === 1 ? "" : "s"}
            </p>
          </Link>
          <Link href="/seller/returns/requests" className="rounded-xl border bg-card p-5 transition-colors hover:bg-muted/40">
            <p className="text-sm text-muted-foreground">Needs attention</p>
            <p className="mt-2 text-2xl font-bold tracking-tight">{dashApi.data.stats.returnsOpen} open returns</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {dashApi.data.stats.lowStockCount} low-stock listing{dashApi.data.stats.lowStockCount === 1 ? "" : "s"}
              {dashApi.data.stats.outOfStockCount > 0 ? ` · ${dashApi.data.stats.outOfStockCount} out of stock` : ""}
            </p>
          </Link>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Capability grants — the seller's real toggles from seller_capabilities. */}
        <div className="rounded-xl border bg-card p-5">
          <h2 className="flex items-center gap-2 font-semibold">
            <ClipboardList className="h-4 w-4" /> Your account capabilities
          </h2>
          {capabilities ? (
            <ul className="mt-3 space-y-2 text-sm">
              <li className="flex items-center justify-between">
                <span>Seller Pro</span>
                <Badge variant={capabilities.is_pro ? "default" : "outline"}>
                  {capabilities.is_pro ? `Pro${capabilities.pro_tier ? ` · ${capabilities.pro_tier}` : ""}` : "Not enrolled"}
                </Badge>
              </li>
              <li className="flex items-center justify-between">
                <span>Advertising</span>
                <Badge variant={capabilities.can_advertise ? "default" : "outline"}>
                  {capabilities.can_advertise ? "Enabled" : "Not enabled"}
                </Badge>
              </li>
              <li className="flex items-center justify-between">
                <span>Bulk import</span>
                <Badge variant={capabilities.can_bulk_import ? "default" : "outline"}>
                  {capabilities.can_bulk_import ? "Enabled" : "Not enabled"}
                </Badge>
              </li>
            </ul>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">
              Capability grants (Pro, advertising, bulk import) are assigned when your account is
              activated. None are on file yet.
            </p>
          )}
          <p className="mt-4 text-xs text-muted-foreground">
            Grants are managed by the platform team — contact Seller Support if a grant looks wrong.
          </p>
        </div>

        {/* Newest platform notifications (K3 feed). */}
        <div className="rounded-xl border bg-card p-5">
          <h2 className="flex items-center gap-2 font-semibold">
            <Bell className="h-4 w-4" /> Latest notifications
            {(notifApi.data?.unread || 0) > 0 && (
              <Badge variant="default">{notifApi.data?.unread} unread</Badge>
            )}
          </h2>
          {notifications.length === 0 ? (
            <div className="mt-3">
              <SellerEmptyState
                icon={Bell}
                title="No notifications yet"
                description="Fee changes, policy updates, payout events, and governance outcomes from the platform will appear here."
              />
            </div>
          ) : (
            <ul className="mt-3 divide-y">
              {notifications.map((n, i) => (
                <li key={String(n.id ?? i)} className="py-3">
                  <p className="text-sm font-medium">{String(n.title ?? "Notification")}</p>
                  <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">
                    {String(n.body ?? "")}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{fmtDate(n.created_at)}</p>
                </li>
              ))}
            </ul>
          )}
          <Link
            href="/seller/communication/notifications"
            className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            View all notifications <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </div>
  )
}
